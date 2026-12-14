import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  DeploymentStrategy,
  EdgeProtocol,
  LanguageRuntime,
  NodeCategory,
  SoftwareParadigm,
} from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';
import { evaluateCompliance } from './complianceEngine';
import { calculateBlueprintCostSummary } from './costCalculator';
import { evaluatePerformance } from './performanceModel';

export type SpecComplianceLevel = 'standard' | 'soc2' | 'pci-dss' | 'hipaa-sovereign';
export type SpecAvailabilityTarget = '99.9%' | '99.95%' | '99.99%';

export interface ArchitectureSpecInput {
  title: string;
  specification: string;
  targetRps: number;
  maxMonthlyBudgetUsd: number;
  latencySlaP99Ms: number;
  preferredProviders: DeploymentEnvironment[];
  complianceLevel: SpecComplianceLevel;
  availabilityTarget: SpecAvailabilityTarget;
}

export interface SpecValidationResult {
  valid: boolean;
  error?: string;
  sanitized?: ArchitectureSpecInput;
}

export interface GeneratedArchitectureCandidate {
  id: string;
  strategyLabel: string;
  rationale: string;
  requirementFitScore: number;
  estimatedMonthlyCostUsd: number;
  estimatedP99Ms: number;
  estimatedAvailabilityPct: number;
  complianceScorePct: number;
  bottleneckCount: number;
  meetsBudget: boolean;
  meetsLatencySla: boolean;
  meetsAvailabilitySla: boolean;
  blueprint: ArchitectureBlueprint;
}

export interface SpecPresetExample {
  id: string;
  label: string;
  summary: string;
  input: ArchitectureSpecInput;
}

const VALID_PROVIDERS: readonly DeploymentEnvironment[] = [
  'aws',
  'azure',
  'gcp',
  'on-prem',
  'hybrid',
];

const VALID_CATEGORIES: readonly NodeCategory[] = [
  'ingress',
  'compute',
  'messaging',
  'database',
  'storage',
  'observability',
  'security',
];

const VALID_RUNTIMES: readonly LanguageRuntime[] = [
  'rust',
  'go',
  'python',
  'typescript',
  'javascript',
  'html',
  'css',
  'cpp',
  'lean4',
  'java',
  'kotlin',
  'csharp',
  'ruby',
  'php',
  'sql',
  'managed',
];

const VALID_PARADIGMS: readonly SoftwareParadigm[] = [
  'microservices',
  'serverless',
  'event-driven',
  'monolithic',
  'oop',
  'functional',
];

const VALID_STRATEGIES: readonly DeploymentStrategy[] = [
  'Active-Active Multi-Cloud',
  'Blue-Green Hybrid',
  'Canary Serverless',
  'Rolling Modular',
  'Immutable Event Mesh',
];

const VALID_PROTOCOLS: readonly EdgeProtocol[] = [
  'HTTP/2',
  'gRPC',
  'EventStream',
  'WireGuard',
  'SQL/TLS',
  'OTLP',
];

const VALID_COMPLIANCE_LEVELS: readonly SpecComplianceLevel[] = [
  'standard',
  'soc2',
  'pci-dss',
  'hipaa-sovereign',
];

const VALID_AVAILABILITY_TARGETS: readonly SpecAvailabilityTarget[] = [
  '99.9%',
  '99.95%',
  '99.99%',
];

export const SPEC_REQUIREMENT_PRESETS: readonly SpecPresetExample[] = [
  {
    id: 'fintech-clearing',
    label: 'Real-Time Payment Clearing API',
    summary: 'PCI-DSS low-latency ledger with idempotent webhook ingestion & audit stream',
    input: {
      title: 'Instant Payment Clearing & Ledger Platform',
      specification:
        'Design a PCI-DSS compliant real-time payment authorization and double-entry ledger system handling synchronous card/ACH clearing, idempotent merchant webhooks, asynchronous fraud scoring, and immutable audit archiving with sub-40ms P99 tail latency.',
      targetRps: 4500,
      maxMonthlyBudgetUsd: 3800,
      latencySlaP99Ms: 40,
      preferredProviders: ['aws', 'gcp'],
      complianceLevel: 'pci-dss',
      availabilityTarget: '99.99%',
    },
  },
  {
    id: 'iot-telemetry-mesh',
    label: 'Global Telemetry & Anomaly Pipeline',
    summary: 'High-throughput event ingestion, stream aggregation, and hot/cold storage',
    input: {
      title: 'Connected Fleet Telemetry & Alerting Mesh',
      specification:
        'Ingest high-volume device telemetry bursts from 250k connected industrial sensors, buffer events durably, run real-time anomaly detection workers, persist hot queryable state for operator dashboards, and archive raw parquet batches cost-effectively.',
      targetRps: 7500,
      maxMonthlyBudgetUsd: 3200,
      latencySlaP99Ms: 55,
      preferredProviders: ['gcp', 'aws', 'hybrid'],
      complianceLevel: 'soc2',
      availabilityTarget: '99.95%',
    },
  },
  {
    id: 'sovereign-clinical',
    label: 'Sovereign Clinical Records Exchange',
    summary: 'Hybrid cloud edge with on-premises patient vault & encrypted WireGuard bridge',
    input: {
      title: 'Sovereign Clinical Portal & HL7/FHIR Exchange',
      specification:
        'Provide a responsive clinician and patient portal in public cloud while keeping protected health records strictly inside an on-premises sovereign database cluster connected over encrypted mesh tunnels with full OpenTelemetry auditability.',
      targetRps: 2400,
      maxMonthlyBudgetUsd: 2900,
      latencySlaP99Ms: 48,
      preferredProviders: ['azure', 'on-prem', 'hybrid'],
      complianceLevel: 'hipaa-sovereign',
      availabilityTarget: '99.95%',
    },
  },
];

function clampNumber(val: unknown, fallback: number, min: number, max: number): number {
  const num = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

export function validateArchitectureSpecInput(raw: unknown): SpecValidationResult {
  if (!raw || typeof raw !== 'object') {
    return { valid: false, error: 'Specification request body must be a JSON object.' };
  }

  const obj = raw as Record<string, unknown>;
  const specification =
    typeof obj.specification === 'string' ? obj.specification.trim() : '';

  if (specification.length < 15) {
    return {
      valid: false,
      error:
        'Please enter at least 15 characters describing your system requirements and workload.',
    };
  }
  if (specification.length > 4000) {
    return {
      valid: false,
      error: 'Specification must be 4,000 characters or fewer.',
    };
  }

  const rawTitle = typeof obj.title === 'string' ? obj.title.trim() : '';
  const title = (rawTitle || 'Custom Spec Architecture').slice(0, 80);

  const targetRps = Math.round(clampNumber(obj.targetRps, 3200, 50, 100000));
  const maxMonthlyBudgetUsd = Math.round(
    clampNumber(obj.maxMonthlyBudgetUsd, 3500, 150, 250000),
  );
  const latencySlaP99Ms = Math.round(clampNumber(obj.latencySlaP99Ms, 50, 5, 1000));

  const rawProviders = Array.isArray(obj.preferredProviders) ? obj.preferredProviders : [];
  const preferredProviders = Array.from(
    new Set(
      rawProviders.filter((p): p is DeploymentEnvironment =>
        VALID_PROVIDERS.includes(p as DeploymentEnvironment),
      ),
    ),
  );
  const finalProviders: DeploymentEnvironment[] =
    preferredProviders.length > 0 ? preferredProviders : ['aws', 'gcp'];

  const complianceLevel: SpecComplianceLevel = VALID_COMPLIANCE_LEVELS.includes(
    obj.complianceLevel as SpecComplianceLevel,
  )
    ? (obj.complianceLevel as SpecComplianceLevel)
    : 'soc2';

  const availabilityTarget: SpecAvailabilityTarget = VALID_AVAILABILITY_TARGETS.includes(
    obj.availabilityTarget as SpecAvailabilityTarget,
  )
    ? (obj.availabilityTarget as SpecAvailabilityTarget)
    : '99.95%';

  return {
    valid: true,
    sanitized: {
      title,
      specification,
      targetRps,
      maxMonthlyBudgetUsd,
      latencySlaP99Ms,
      preferredProviders: finalProviders,
      complianceLevel,
      availabilityTarget,
    },
  };
}

function inferTierFromCategory(category: NodeCategory): 0 | 1 | 2 | 3 {
  switch (category) {
    case 'ingress':
      return 0;
    case 'compute':
      return 1;
    case 'messaging':
    case 'security':
    case 'observability':
      return 2;
    case 'database':
    case 'storage':
      return 3;
  }
}

function defaultMetricsForCategory(category: NodeCategory, runtime: LanguageRuntime): {
  cpuCores: number;
  memoryGb: number;
  baseLatencyMs: number;
  maxRpsPerReplica: number;
  monthlyCostPerReplica: number;
} {
  switch (category) {
    case 'ingress':
      return {
        cpuCores: 4,
        memoryGb: 8,
        baseLatencyMs: 4,
        maxRpsPerReplica: 5000,
        monthlyCostPerReplica: 75,
      };
    case 'compute':
      if (runtime === 'rust') {
        return {
          cpuCores: 4,
          memoryGb: 8,
          baseLatencyMs: 6,
          maxRpsPerReplica: 2800,
          monthlyCostPerReplica: 140,
        };
      }
      if (runtime === 'go') {
        return {
          cpuCores: 4,
          memoryGb: 8,
          baseLatencyMs: 9,
          maxRpsPerReplica: 2300,
          monthlyCostPerReplica: 115,
        };
      }
      return {
        cpuCores: 4,
        memoryGb: 8,
        baseLatencyMs: 13,
        maxRpsPerReplica: 1650,
        monthlyCostPerReplica: 95,
      };
    case 'messaging':
      return {
        cpuCores: 4,
        memoryGb: 12,
        baseLatencyMs: 5,
        maxRpsPerReplica: 5500,
        monthlyCostPerReplica: 68,
      };
    case 'database':
      return {
        cpuCores: 8,
        memoryGb: 32,
        baseLatencyMs: 8,
        maxRpsPerReplica: 2400,
        monthlyCostPerReplica: 340,
      };
    case 'storage':
      return {
        cpuCores: 4,
        memoryGb: 16,
        baseLatencyMs: 10,
        maxRpsPerReplica: 3200,
        monthlyCostPerReplica: 90,
      };
    case 'security':
      return {
        cpuCores: 4,
        memoryGb: 8,
        baseLatencyMs: 5,
        maxRpsPerReplica: 4600,
        monthlyCostPerReplica: 150,
      };
    case 'observability':
      return {
        cpuCores: 4,
        memoryGb: 12,
        baseLatencyMs: 3,
        maxRpsPerReplica: 6500,
        monthlyCostPerReplica: 85,
      };
  }
}

function layoutCandidateNodes(nodes: ArchNode[]): ArchNode[] {
  const tierBuckets: Record<0 | 1 | 2 | 3, ArchNode[]> = {
    0: [],
    1: [],
    2: [],
    3: [],
  };
  for (const n of nodes) {
    tierBuckets[n.tier].push(n);
  }

  const laidOut: ArchNode[] = [];
  ([0, 1, 2, 3] as const).forEach((tier) => {
    const group = tierBuckets[tier];
    group.forEach((node, idx) => {
      laidOut.push({
        ...node,
        x: 72 + tier * 276,
        y: 88 + idx * 132,
      });
    });
  });

  return laidOut;
}

function parseAvailabilityPctTarget(target: SpecAvailabilityTarget): number {
  if (target === '99.99%') return 99.99;
  if (target === '99.95%') return 99.95;
  return 99.9;
}

function slugifyId(raw: string, fallback: string): string {
  const clean = String(raw || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36);
  return clean || fallback;
}

/**
 * Normalizes, lays out, and quantitatively scores raw LLM-generated architecture
 * candidates against the user's specification SLAs, budget, and compliance rules.
 */
export function normalizeGeneratedCandidates(
  rawPayload: unknown,
  spec: ArchitectureSpecInput,
  nowIso = new Date().toISOString(),
): GeneratedArchitectureCandidate[] {
  const root =
    rawPayload && typeof rawPayload === 'object'
      ? (rawPayload as Record<string, unknown>)
      : {};
  const rawList = Array.isArray(root.candidates)
    ? root.candidates
    : Array.isArray(rawPayload)
      ? rawPayload
      : [];

  const availabilitySlaNum = parseAvailabilityPctTarget(spec.availabilityTarget);
  const minReplicas = spec.availabilityTarget === '99.9%' ? 1 : 2;
  const fallbackProvider = spec.preferredProviders[0] ?? 'aws';

  const candidates: GeneratedArchitectureCandidate[] = [];

  rawList.slice(0, 4).forEach((rawCand, candIdx) => {
    if (!rawCand || typeof rawCand !== 'object') return;
    const c = rawCand as Record<string, unknown>;

    const strategyLabel =
      typeof c.strategyLabel === 'string' && c.strategyLabel.trim()
        ? c.strategyLabel.trim().slice(0, 72)
        : `Option ${candIdx + 1}: Architecture Variant`;

    const name =
      typeof c.name === 'string' && c.name.trim()
        ? c.name.trim().slice(0, 72)
        : `${spec.title} - ${strategyLabel}`;

    const subtitle =
      typeof c.subtitle === 'string' && c.subtitle.trim()
        ? c.subtitle.trim().slice(0, 120)
        : `Generated for ${spec.targetRps.toLocaleString()} RPS · ≤${spec.latencySlaP99Ms}ms P99`;

    const paradigm: SoftwareParadigm = VALID_PARADIGMS.includes(c.paradigm as SoftwareParadigm)
      ? (c.paradigm as SoftwareParadigm)
      : 'microservices';

    const deploymentStrategy: DeploymentStrategy = VALID_STRATEGIES.includes(
      c.deploymentStrategy as DeploymentStrategy,
    )
      ? (c.deploymentStrategy as DeploymentStrategy)
      : 'Active-Active Multi-Cloud';

    const description =
      typeof c.description === 'string' && c.description.trim()
        ? c.description.trim().slice(0, 500)
        : strategyLabel;

    const rationale =
      typeof c.rationale === 'string' && c.rationale.trim()
        ? c.rationale.trim().slice(0, 600)
        : description;

    const rawStrengths = Array.isArray(c.strengths) ? c.strengths : [];
    const strengths = rawStrengths
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 4)
      .map((s) => s.trim().slice(0, 180));

    const rawConstraints = Array.isArray(c.constraints) ? c.constraints : [];
    const constraints = rawConstraints
      .filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
      .slice(0, 4)
      .map((s) => s.trim().slice(0, 180));

    const rawNodes = Array.isArray(c.nodes) ? c.nodes : [];
    const usedIds = new Set<string>();
    const nodeByRawRef = new Map<string, ArchNode>();
    const parsedNodes: ArchNode[] = [];

    rawNodes.slice(0, 10).forEach((rawNode, nIdx) => {
      if (!rawNode || typeof rawNode !== 'object') return;
      const rn = rawNode as Record<string, unknown>;

      const provider: DeploymentEnvironment = VALID_PROVIDERS.includes(
        rn.provider as DeploymentEnvironment,
      )
        ? (rn.provider as DeploymentEnvironment)
        : spec.preferredProviders[nIdx % spec.preferredProviders.length] ?? fallbackProvider;

      const category: NodeCategory = VALID_CATEGORIES.includes(rn.category as NodeCategory)
        ? (rn.category as NodeCategory)
        : nIdx === 0
          ? 'ingress'
          : nIdx === rawNodes.length - 1
            ? 'database'
            : 'compute';

      const runtime: LanguageRuntime = VALID_RUNTIMES.includes(rn.runtime as LanguageRuntime)
        ? (rn.runtime as LanguageRuntime)
        : category === 'compute'
          ? 'go'
          : 'managed';

      const defaults = defaultMetricsForCategory(category, runtime);
      const tier = inferTierFromCategory(category);

      const rawId = typeof rn.id === 'string' ? rn.id.trim() : '';
      let cleanId = `n-${slugifyId(rawId || String(rn.name || ''), `comp-${nIdx + 1}`)}`;
      let dup = 2;
      while (usedIds.has(cleanId)) {
        cleanId = `n-${slugifyId(rawId || String(rn.name || ''), `comp-${nIdx + 1}`)}-${dup}`;
        dup += 1;
      }
      usedIds.add(cleanId);

      const nodeName =
        typeof rn.name === 'string' && rn.name.trim()
          ? rn.name.trim().slice(0, 48)
          : `${PROVIDER_META[provider].shortLabel} ${category}`;

      const serviceType =
        typeof rn.serviceType === 'string' && rn.serviceType.trim()
          ? rn.serviceType.trim().slice(0, 56)
          : `${PROVIDER_META[provider].shortLabel} Managed ${category}`;

      const region =
        typeof rn.region === 'string' && rn.region.trim()
          ? rn.region.trim().slice(0, 32)
          : PROVIDER_META[provider].defaultRegion;

      const libraries = Array.isArray(rn.libraries)
        ? rn.libraries
            .filter((l): l is string => typeof l === 'string' && l.trim().length > 0)
            .slice(0, 5)
            .map((l) => l.trim().slice(0, 36))
        : [];

      const maxRpsPerReplica = Math.round(
        clampNumber(rn.maxRpsPerReplica, defaults.maxRpsPerReplica, 250, 25000),
      );
      // Ensure sufficient capacity for spec.targetRps unless candidate intentionally scales down
      const minCapacityReplicas = Math.max(
        minReplicas,
        Math.ceil((spec.targetRps * 0.85) / Math.max(300, maxRpsPerReplica)),
      );
      const replicas = Math.round(
        clampNumber(rn.replicas, minCapacityReplicas, minReplicas, 24),
      );

      const archNode: ArchNode = {
        id: cleanId,
        name: nodeName,
        provider,
        category,
        serviceType,
        runtime,
        libraries: libraries.length > 0 ? libraries : ['opentelemetry'],
        region,
        replicas,
        cpuCores: Math.round(clampNumber(rn.cpuCores, defaults.cpuCores, 1, 64)),
        memoryGb: Math.round(clampNumber(rn.memoryGb, defaults.memoryGb, 2, 256)),
        baseLatencyMs: Math.round(clampNumber(rn.baseLatencyMs, defaults.baseLatencyMs, 1, 80)),
        maxRpsPerReplica,
        monthlyCostPerReplica: Math.round(
          clampNumber(rn.monthlyCostPerReplica, defaults.monthlyCostPerReplica, 15, 2500),
        ),
        x: 0,
        y: 0,
        tier,
        environmentStage: 'production',
        created_at: nowIso,
        last_updated: nowIso,
      };

      parsedNodes.push(archNode);
      if (rawId) nodeByRawRef.set(rawId.toLowerCase(), archNode);
      nodeByRawRef.set(cleanId.toLowerCase(), archNode);
      nodeByRawRef.set(nodeName.toLowerCase(), archNode);
    });

    if (parsedNodes.length < 2) return;

    const laidOutNodes = layoutCandidateNodes(parsedNodes);
    const laidOutById = new Map(laidOutNodes.map((n) => [n.id, n]));

    const resolveNodeId = (ref: unknown): string | null => {
      if (typeof ref !== 'string' || !ref.trim()) return null;
      const key = ref.trim().toLowerCase();
      return nodeByRawRef.get(key)?.id ?? null;
    };

    const rawEdges = Array.isArray(c.edges) ? c.edges : [];
    const parsedEdges: ArchEdge[] = [];
    const seenEdgeKeys = new Set<string>();

    rawEdges.slice(0, 24).forEach((rawEdge, eIdx) => {
      if (!rawEdge || typeof rawEdge !== 'object') return;
      const re = rawEdge as Record<string, unknown>;
      const srcId = resolveNodeId(re.source);
      const dstId = resolveNodeId(re.target);
      if (!srcId || !dstId || srcId === dstId) return;

      const srcNode = laidOutById.get(srcId)!;
      const dstNode = laidOutById.get(dstId)!;

      // Avoid direct Tier 0 -> Tier 3 bypass so generated candidates respect network segmentation
      if (srcNode.tier === 0 && dstNode.tier === 3) return;

      const edgeKey = `${srcId}::${dstId}`;
      if (seenEdgeKeys.has(edgeKey)) return;
      seenEdgeKeys.add(edgeKey);

      const crossProvider = srcNode.provider !== dstNode.provider;
      let protocol: EdgeProtocol = VALID_PROTOCOLS.includes(re.protocol as EdgeProtocol)
        ? (re.protocol as EdgeProtocol)
        : dstNode.category === 'database'
          ? 'SQL/TLS'
          : dstNode.category === 'messaging'
            ? 'EventStream'
            : dstNode.category === 'observability'
              ? 'OTLP'
              : 'gRPC';

      // Enforce encrypted transport on cross-cloud / on-prem boundaries
      if (
        (srcNode.provider === 'on-prem' || dstNode.provider === 'on-prem') &&
        protocol === 'HTTP/2'
      ) {
        protocol = 'WireGuard';
      }

      const sync = protocol !== 'EventStream' && protocol !== 'OTLP';
      parsedEdges.push({
        id: `e-spec-${candIdx + 1}-${eIdx + 1}`,
        source: srcId,
        target: dstId,
        protocol,
        sync,
        trafficWeight: Number(clampNumber(re.trafficWeight, sync ? 0.75 : 0.45, 0.1, 1).toFixed(2)),
        latencyOverheadMs: crossProvider ? 6 : protocol === 'HTTP/2' ? 3 : 2,
      });
    });

    // Ensure every node participates in at least one link so topology is connected
    for (let i = 0; i < laidOutNodes.length; i += 1) {
      const node = laidOutNodes[i];
      const hasLink = parsedEdges.some((e) => e.source === node.id || e.target === node.id);
      if (!hasLink) {
        const peer =
          laidOutNodes.find((other) => other.id !== node.id && other.tier === Math.max(0, node.tier - 1)) ??
          laidOutNodes.find((other) => other.id !== node.id);
        if (peer) {
          const source = peer.tier <= node.tier ? peer.id : node.id;
          const target = peer.tier <= node.tier ? node.id : peer.id;
          const key = `${source}::${target}`;
          if (!seenEdgeKeys.has(key)) {
            seenEdgeKeys.add(key);
            parsedEdges.push({
              id: `e-spec-auto-${candIdx + 1}-${i + 1}`,
              source,
              target,
              protocol: node.category === 'database' ? 'SQL/TLS' : 'gRPC',
              sync: node.category !== 'messaging' && node.category !== 'observability',
              trafficWeight: 0.65,
              latencyOverheadMs: 2,
            });
          }
        }
      }
    }

    const candidateId = `spec-arch-${Date.now().toString(36).slice(-4)}-${candIdx + 1}`;
    const blueprint: ArchitectureBlueprint = {
      id: candidateId,
      name,
      subtitle,
      paradigm,
      deploymentStrategy,
      description,
      tradeoffs: {
        strengths:
          strengths.length > 0
            ? strengths
            : ['Tailored directly to target throughput and provider preferences'],
        constraints:
          constraints.length > 0
            ? constraints
            : ['Monitor replica utilization as peak burst patterns evolve'],
      },
      nodes: laidOutNodes,
      edges: parsedEdges,
    };

    const perf = evaluatePerformance(blueprint, spec.targetRps);
    const cost = calculateBlueprintCostSummary(blueprint);
    const compliance = evaluateCompliance(blueprint);

    const meetsBudget = cost.totalMonthlyCostUsd <= spec.maxMonthlyBudgetUsd;
    const meetsLatencySla = perf.endToEndP99Ms <= spec.latencySlaP99Ms;
    const meetsAvailabilitySla = perf.availabilityPct >= availabilitySlaNum;

    // Deterministic requirement fit score (0-100) grounded in real physics/cost/compliance
    let fitScore = 100;
    if (!meetsLatencySla) {
      const overPct = (perf.endToEndP99Ms - spec.latencySlaP99Ms) / Math.max(1, spec.latencySlaP99Ms);
      fitScore -= Math.min(35, Math.round(overPct * 45));
    }
    if (!meetsBudget) {
      const overBudgetPct =
        (cost.totalMonthlyCostUsd - spec.maxMonthlyBudgetUsd) /
        Math.max(1, spec.maxMonthlyBudgetUsd);
      fitScore -= Math.min(30, Math.round(overBudgetPct * 40));
    }
    if (perf.bottleneckCount > 0) {
      fitScore -= Math.min(20, perf.bottleneckCount * 8);
    }
    if (!meetsAvailabilitySla) {
      fitScore -= 8;
    }
    fitScore -= Math.round((100 - compliance.scorePct) * 0.2);
    const requirementFitScore = Math.max(35, Math.min(99, fitScore));

    candidates.push({
      id: candidateId,
      strategyLabel,
      rationale,
      requirementFitScore,
      estimatedMonthlyCostUsd: cost.totalMonthlyCostUsd,
      estimatedP99Ms: perf.endToEndP99Ms,
      estimatedAvailabilityPct: perf.availabilityPct,
      complianceScorePct: compliance.scorePct,
      bottleneckCount: perf.bottleneckCount,
      meetsBudget,
      meetsLatencySla,
      meetsAvailabilitySla,
      blueprint,
    });
  });

  return candidates;
}
