import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  LanguageRuntime,
  NodeCategory,
  NodeTelemetryMetrics,
  PerformanceReport,
} from '../types/architecture';

export type TelemetryHeatmapMetricMode = 'combined' | 'cpu' | 'memory';

export type TelemetryHeatmapBand = 'cool' | 'moderate' | 'warm' | 'hot';

export interface NodeResourceHeatmapEntry {
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  region: string;
  category: NodeCategory;
  runtime: LanguageRuntime;
  tier: 0 | 1 | 2 | 3;
  replicas: number;
  cpuCoresPerReplica: number;
  memoryGbPerReplica: number;
  totalCpuCores: number;
  totalMemoryGb: number;
  incomingRps: number;
  capacityRps: number;
  queueUtilizationPct: number;
  cpuUtilizationPct: number;
  memoryUtilizationPct: number;
  activeMetricPct: number;
  dominantResource: 'CPU' | 'Memory' | 'Balanced';
  p99Ms: number;
  errorRate: number;
  band: TelemetryHeatmapBand;
  bandLabel: 'Cool' | 'Moderate' | 'Elevated' | 'Hot';
  accentHex: string;
  cpuBarHex: string;
  memoryBarHex: string;
}

export interface TelemetryResourceHeatmapReport {
  mode: TelemetryHeatmapMetricMode;
  entries: NodeResourceHeatmapEntry[];
  averageCpuPct: number;
  averageMemoryPct: number;
  peakCpuPct: number;
  peakMemoryPct: number;
  peakCpuNodeName: string | null;
  peakMemoryNodeName: string | null;
  hotCount: number;
  warmCount: number;
  moderateCount: number;
  coolCount: number;
  totalProvisionedCpuCores: number;
  totalProvisionedMemoryGb: number;
}

const RUNTIME_CPU_EFFICIENCY_FACTOR: Record<LanguageRuntime, number> = {
  rust: 0.78,
  cpp: 0.76,
  go: 0.84,
  lean4: 0.92,
  java: 0.94,
  kotlin: 0.94,
  csharp: 0.9,
  typescript: 0.96,
  javascript: 0.98,
  python: 1.08,
  ruby: 1.1,
  php: 1.04,
  html: 0.62,
  css: 0.58,
  sql: 0.88,
  managed: 0.85,
};

const RUNTIME_MEMORY_BASE_OVERHEAD_GB: Record<LanguageRuntime, number> = {
  rust: 0.35,
  cpp: 0.32,
  go: 0.55,
  lean4: 1.4,
  java: 2.2,
  kotlin: 2.1,
  csharp: 1.45,
  typescript: 0.95,
  javascript: 0.9,
  python: 1.15,
  ruby: 1.2,
  php: 0.85,
  html: 0.25,
  css: 0.2,
  sql: 2.6,
  managed: 1.1,
};

const CATEGORY_CPU_SLOPE: Record<NodeCategory, number> = {
  ingress: 0.88,
  compute: 1.04,
  security: 0.96,
  messaging: 0.82,
  database: 0.79,
  storage: 0.64,
  observability: 0.76,
};

const CATEGORY_RESIDENT_MEMORY_RATIO: Record<NodeCategory, number> = {
  database: 0.56,
  messaging: 0.44,
  observability: 0.42,
  storage: 0.38,
  compute: 0.28,
  security: 0.31,
  ingress: 0.24,
};

function clampPct(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Number(Math.max(2, Math.min(99.5, value)).toFixed(1));
}

export function classifyHeatmapBand(pct: number): {
  band: TelemetryHeatmapBand;
  bandLabel: 'Cool' | 'Moderate' | 'Elevated' | 'Hot';
  accentHex: string;
} {
  if (pct >= 85) {
    return {
      band: 'hot',
      bandLabel: 'Hot',
      accentHex: '#ef4444',
    };
  }
  if (pct >= 68) {
    return {
      band: 'warm',
      bandLabel: 'Elevated',
      accentHex: '#f59e0b',
    };
  }
  if (pct >= 42) {
    return {
      band: 'moderate',
      bandLabel: 'Moderate',
      accentHex: '#0ea5e9',
    };
  }
  return {
    band: 'cool',
    bandLabel: 'Cool',
    accentHex: '#10b981',
  };
}

export function computeNodeCpuAndMemoryUtilization(
  node: ArchNode,
  metric?: NodeTelemetryMetrics,
): {
  cpuUtilizationPct: number;
  memoryUtilizationPct: number;
  queueUtilizationPct: number;
} {
  const safeReplicas = Math.max(1, node.replicas);
  const safeCores = Math.max(1, node.cpuCores);
  const safeMemoryGb = Math.max(1, node.memoryGb);

  const incomingRps = metric?.incomingRps ?? 0;
  const capacityRps = metric?.capacityRps ?? Math.max(100, safeReplicas * node.maxRpsPerReplica);
  const rawUtil = metric ? metric.utilization : incomingRps / capacityRps;
  const queueUtilizationPct = clampPct(rawUtil * 100);

  // CPU model: baseline OS/daemon overhead + request processing load scaled by runtime efficiency,
  // per-pod vCPU density, and M/M/c context-switch / retry pressure when approaching saturation.
  const runtimeCpuFactor = RUNTIME_CPU_EFFICIENCY_FACTOR[node.runtime] ?? 0.9;
  const categoryCpuSlope = CATEGORY_CPU_SLOPE[node.category] ?? 0.9;
  const coreHeadroomFactor = Math.max(0.72, Math.min(1.22, 4 / Math.sqrt(safeCores * 4)));
  const retryCpuPenalty = metric && metric.errorRate > 0.2 ? Math.min(14, metric.errorRate * 1.15) : 0;
  const saturationBurst = rawUtil > 0.75 ? Math.pow(rawUtil - 0.75, 1.35) * 34 : 0;

  const idleCpuPct = node.category === 'database' ? 11 : node.category === 'ingress' ? 8 : 6.5;
  const computedCpu =
    idleCpuPct +
    rawUtil * 76 * runtimeCpuFactor * categoryCpuSlope * coreHeadroomFactor +
    saturationBurst +
    retryCpuPenalty;
  const cpuUtilizationPct = clampPct(computedCpu);

  // Memory model: resident runtime/buffer-pool footprint + per-request in-flight working set
  // + queueing backlog buffer growth under tail latency stress.
  const baseResidentRatio = CATEGORY_RESIDENT_MEMORY_RATIO[node.category] ?? 0.3;
  const runtimeHeapRatio = Math.min(
    0.34,
    (RUNTIME_MEMORY_BASE_OVERHEAD_GB[node.runtime] ?? 0.9) / safeMemoryGb,
  );
  const rpsPerReplica = incomingRps / safeReplicas;
  const workingSetGbPerReplica =
    (rpsPerReplica * (node.category === 'database' ? 0.0024 : 0.0015)) *
    (1 + (metric ? Math.min(2.2, metric.p99Ms / 120) : 0.2));
  const dynamicMemRatio = workingSetGbPerReplica / safeMemoryGb;
  const queueBufferPenaltyPct = rawUtil > 0.8 ? Math.min(18, (rawUtil - 0.8) * 42) : 0;

  const computedMemory =
    (baseResidentRatio + runtimeHeapRatio * 0.65 + dynamicMemRatio) * 100 + queueBufferPenaltyPct;
  const memoryUtilizationPct = clampPct(computedMemory);

  return {
    cpuUtilizationPct,
    memoryUtilizationPct,
    queueUtilizationPct,
  };
}

export function evaluateTelemetryResourceHeatmap(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  mode: TelemetryHeatmapMetricMode = 'combined',
  sortBy: 'load-desc' | 'tier-asc' = 'load-desc',
): TelemetryResourceHeatmapReport {
  const metricByNodeId = new Map<string, NodeTelemetryMetrics>(
    perfReport.nodeMetrics.map((m) => [m.nodeId, m]),
  );

  const entries: NodeResourceHeatmapEntry[] = blueprint.nodes.map((node) => {
    const metric = metricByNodeId.get(node.id);
    const { cpuUtilizationPct, memoryUtilizationPct, queueUtilizationPct } =
      computeNodeCpuAndMemoryUtilization(node, metric);

    const activeMetricPct =
      mode === 'cpu'
        ? cpuUtilizationPct
        : mode === 'memory'
          ? memoryUtilizationPct
          : Math.max(cpuUtilizationPct, memoryUtilizationPct);

    const dominantResource: 'CPU' | 'Memory' | 'Balanced' =
      Math.abs(cpuUtilizationPct - memoryUtilizationPct) <= 4
        ? 'Balanced'
        : cpuUtilizationPct > memoryUtilizationPct
          ? 'CPU'
          : 'Memory';

    const overallBand = classifyHeatmapBand(activeMetricPct);
    const cpuBand = classifyHeatmapBand(cpuUtilizationPct);
    const memBand = classifyHeatmapBand(memoryUtilizationPct);

    const safeReplicas = Math.max(1, node.replicas);

    return {
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      region: node.region,
      category: node.category,
      runtime: node.runtime,
      tier: node.tier,
      replicas: safeReplicas,
      cpuCoresPerReplica: node.cpuCores,
      memoryGbPerReplica: node.memoryGb,
      totalCpuCores: safeReplicas * node.cpuCores,
      totalMemoryGb: safeReplicas * node.memoryGb,
      incomingRps: metric?.incomingRps ?? 0,
      capacityRps: metric?.capacityRps ?? safeReplicas * node.maxRpsPerReplica,
      queueUtilizationPct,
      cpuUtilizationPct,
      memoryUtilizationPct,
      activeMetricPct,
      dominantResource,
      p99Ms: metric?.p99Ms ?? node.baseLatencyMs,
      errorRate: metric?.errorRate ?? 0,
      band: overallBand.band,
      bandLabel: overallBand.bandLabel,
      accentHex: overallBand.accentHex,
      cpuBarHex: cpuBand.accentHex,
      memoryBarHex: memBand.accentHex,
    };
  });

  const sortedEntries = [...entries].sort((a, b) => {
    if (sortBy === 'tier-asc') {
      if (a.tier !== b.tier) return a.tier - b.tier;
      return b.activeMetricPct - a.activeMetricPct;
    }
    if (b.activeMetricPct !== a.activeMetricPct) {
      return b.activeMetricPct - a.activeMetricPct;
    }
    return a.nodeName.localeCompare(b.nodeName);
  });

  let peakCpuPct = 0;
  let peakMemoryPct = 0;
  let peakCpuNodeName: string | null = null;
  let peakMemoryNodeName: string | null = null;
  let sumCpu = 0;
  let sumMem = 0;
  let hotCount = 0;
  let warmCount = 0;
  let moderateCount = 0;
  let coolCount = 0;
  let totalProvisionedCpuCores = 0;
  let totalProvisionedMemoryGb = 0;

  for (const e of entries) {
    sumCpu += e.cpuUtilizationPct;
    sumMem += e.memoryUtilizationPct;
    totalProvisionedCpuCores += e.totalCpuCores;
    totalProvisionedMemoryGb += e.totalMemoryGb;

    if (e.cpuUtilizationPct > peakCpuPct) {
      peakCpuPct = e.cpuUtilizationPct;
      peakCpuNodeName = e.nodeName;
    }
    if (e.memoryUtilizationPct > peakMemoryPct) {
      peakMemoryPct = e.memoryUtilizationPct;
      peakMemoryNodeName = e.nodeName;
    }

    if (e.band === 'hot') hotCount += 1;
    else if (e.band === 'warm') warmCount += 1;
    else if (e.band === 'moderate') moderateCount += 1;
    else coolCount += 1;
  }

  const count = entries.length || 1;

  return {
    mode,
    entries: sortedEntries,
    averageCpuPct: entries.length > 0 ? Number((sumCpu / count).toFixed(1)) : 0,
    averageMemoryPct: entries.length > 0 ? Number((sumMem / count).toFixed(1)) : 0,
    peakCpuPct,
    peakMemoryPct,
    peakCpuNodeName,
    peakMemoryNodeName,
    hotCount,
    warmCount,
    moderateCount,
    coolCount,
    totalProvisionedCpuCores,
    totalProvisionedMemoryGb,
  };
}
