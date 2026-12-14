import {
  ArchEdge,
  ArchitectureBlueprint,
  DeploymentEnvironment,
  PerformanceReport,
} from '../types/architecture';
import {
  computeEdgeFaultPhysics,
  EdgeFaultInjection,
  EdgeFaultMap,
  evaluatePerformance,
} from './performanceModel';

export type { EdgeFaultInjection, EdgeFaultMap };

export interface SimulatedEdgeSummary {
  edgeId: string;
  sourceId: string;
  sourceName: string;
  targetId: string;
  targetName: string;
  protocol: ArchEdge['protocol'];
  sync: boolean;
  baseLatencyMs: number;
  addedLatencyMs: number;
  packetLossPct: number;
  retransmitTailP99Ms: number;
  effectiveP99LatencyMs: number;
  retryLoadMultiplier: number;
  residualDropErrorPct: number;
  onCriticalPath: boolean;
  hasFault: boolean;
}

export interface DownstreamNodeImpact {
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  baselineNodeP99Ms: number;
  simulatedNodeP99Ms: number;
  nodeP99DeltaMs: number;
  baselineCumulativeP99Ms: number;
  simulatedCumulativeP99Ms: number;
  cumulativeP99DeltaMs: number;
  baselineErrorRate: number;
  simulatedErrorRate: number;
  errorRateDelta: number;
  baselineArrivalRps: number;
  simulatedArrivalRps: number;
  retryExtraRps: number;
  impacted: boolean;
  onCriticalPath: boolean;
}

export interface NetworkLatencySimulationReport {
  baselineReport: PerformanceReport;
  simulatedReport: PerformanceReport;
  activeFaultCount: number;
  totalInjectedLatencyMs: number;
  maxPacketLossPct: number;
  p99DeltaMs: number;
  p95DeltaMs: number;
  p50DeltaMs: number;
  availabilityDeltaPct: number;
  edgeSummaries: SimulatedEdgeSummary[];
  downstreamImpacts: DownstreamNodeImpact[];
  affectedDownstreamNodeIds: string[];
}

export type ChaosPresetId = 'cross-region-spike' | 'packet-loss-storm' | 'wan-brownout';

/**
 * Computes the worst-case cumulative P99 latency reaching each node from ingress roots.
 */
function computeCumulativeNodeP99(
  blueprint: ArchitectureBlueprint,
  report: PerformanceReport,
  edgeFaults?: EdgeFaultMap,
): Map<string, number> {
  const metricById = new Map(report.nodeMetrics.map((m) => [m.nodeId, m]));
  const incomingCount = new Map<string, number>();
  for (const n of blueprint.nodes) incomingCount.set(n.id, 0);
  for (const e of blueprint.edges) {
    incomingCount.set(e.target, (incomingCount.get(e.target) ?? 0) + 1);
  }

  const cumulative = new Map<string, number>();
  for (const n of blueprint.nodes) {
    const own = metricById.get(n.id)?.p99Ms ?? n.baseLatencyMs;
    cumulative.set(n.id, own);
  }

  // Bellman-Ford style relaxation over DAG/graph (bounded to 6 passes to handle cycles)
  for (let pass = 0; pass < 6; pass += 1) {
    let changed = false;
    for (const e of blueprint.edges) {
      const srcCum = cumulative.get(e.source);
      const dstMetric = metricById.get(e.target);
      if (srcCum === undefined || !dstMetric) continue;
      const physics = computeEdgeFaultPhysics(e, edgeFaults?.[e.id]);
      const edgeLatency = physics.hasFault
        ? physics.effectiveP99LatencyMs * (e.sync ? 1.0 : 0.55)
        : e.latencyOverheadMs;
      const candidate = Number(
        (srcCum + edgeLatency + dstMetric.p99Ms * (e.sync ? 1.0 : 0.35)).toFixed(1),
      );
      if (candidate > (cumulative.get(e.target) ?? 0)) {
        cumulative.set(e.target, candidate);
        changed = true;
      }
    }
    if (!changed) break;
  }

  return cumulative;
}

/**
 * Cleans up fault entries that no longer correspond to edges in the active blueprint or have zero values.
 */
export function pruneEdgeFaults(
  blueprint: ArchitectureBlueprint,
  edgeFaults: EdgeFaultMap,
): EdgeFaultMap {
  const validEdgeIds = new Set(blueprint.edges.map((e) => e.id));
  const cleaned: EdgeFaultMap = {};
  for (const [edgeId, fault] of Object.entries(edgeFaults)) {
    if (!validEdgeIds.has(edgeId)) continue;
    const addedLatencyMs = Math.max(0, Math.min(500, Math.round(fault.addedLatencyMs || 0)));
    const packetLossPct = Math.max(0, Math.min(45, Number((fault.packetLossPct || 0).toFixed(1))));
    if (addedLatencyMs > 0 || packetLossPct > 0) {
      cleaned[edgeId] = { edgeId, addedLatencyMs, packetLossPct };
    }
  }
  return cleaned;
}

/**
 * Evaluates baseline vs. fault-injected network performance and computes real-time downstream P99 impact.
 */
export function simulateNetworkLatency(
  blueprint: ArchitectureBlueprint,
  targetRps: number,
  edgeFaults: EdgeFaultMap,
): NetworkLatencySimulationReport {
  const activeFaults = pruneEdgeFaults(blueprint, edgeFaults);
  const baselineReport = evaluatePerformance(blueprint, targetRps);
  const activeEntries = Object.values(activeFaults);
  const simulatedReport =
    activeEntries.length > 0
      ? evaluatePerformance(blueprint, targetRps, activeFaults)
      : baselineReport;

  const nodeById = new Map(blueprint.nodes.map((n) => [n.id, n]));
  const criticalNodeSet = new Set(simulatedReport.criticalPathNodeIds);
  const criticalEdgePairs = new Set<string>();
  for (let i = 0; i < simulatedReport.criticalPathNodeIds.length - 1; i += 1) {
    criticalEdgePairs.add(
      `${simulatedReport.criticalPathNodeIds[i]}->${simulatedReport.criticalPathNodeIds[i + 1]}`,
    );
  }

  const edgeSummaries: SimulatedEdgeSummary[] = blueprint.edges.map((edge) => {
    const physics = computeEdgeFaultPhysics(edge, activeFaults[edge.id]);
    const srcName = nodeById.get(edge.source)?.name ?? edge.source;
    const dstName = nodeById.get(edge.target)?.name ?? edge.target;
    return {
      edgeId: edge.id,
      sourceId: edge.source,
      sourceName: srcName,
      targetId: edge.target,
      targetName: dstName,
      protocol: edge.protocol,
      sync: edge.sync,
      baseLatencyMs: edge.latencyOverheadMs,
      addedLatencyMs: physics.addedLatencyMs,
      packetLossPct: physics.packetLossPct,
      retransmitTailP99Ms: physics.retransmitTailP99Ms,
      effectiveP99LatencyMs: physics.effectiveP99LatencyMs,
      retryLoadMultiplier: physics.retryLoadMultiplier,
      residualDropErrorPct: physics.residualDropErrorPct,
      onCriticalPath: criticalEdgePairs.has(`${edge.source}->${edge.target}`),
      hasFault: physics.hasFault,
    };
  });

  // Sort critical-path & currently-faulted edges first so reviewers immediately see highest-impact hops
  edgeSummaries.sort((a, b) => {
    if (a.hasFault !== b.hasFault) return a.hasFault ? -1 : 1;
    if (a.onCriticalPath !== b.onCriticalPath) return a.onCriticalPath ? -1 : 1;
    if (a.sync !== b.sync) return a.sync ? -1 : 1;
    return a.sourceName.localeCompare(b.sourceName);
  });

  const baselineCumP99 = computeCumulativeNodeP99(blueprint, baselineReport);
  const simulatedCumP99 =
    activeEntries.length > 0
      ? computeCumulativeNodeP99(blueprint, simulatedReport, activeFaults)
      : baselineCumP99;

  const baseMetricById = new Map(baselineReport.nodeMetrics.map((m) => [m.nodeId, m]));
  const simMetricById = new Map(simulatedReport.nodeMetrics.map((m) => [m.nodeId, m]));

  const downstreamImpacts: DownstreamNodeImpact[] = blueprint.nodes.map((node) => {
    const bm = baseMetricById.get(node.id);
    const sm = simMetricById.get(node.id);
    const baseNodeP99 = bm?.p99Ms ?? node.baseLatencyMs;
    const simNodeP99 = sm?.p99Ms ?? baseNodeP99;
    const baseCum = baselineCumP99.get(node.id) ?? baseNodeP99;
    const simCum = simulatedCumP99.get(node.id) ?? simNodeP99;
    const baseErr = bm?.errorRate ?? 0;
    const simErr = sm?.errorRate ?? baseErr;
    const baseRps = bm?.incomingRps ?? 0;
    const simRps = sm?.incomingRps ?? baseRps;

    const nodeP99DeltaMs = Number((simNodeP99 - baseNodeP99).toFixed(1));
    const cumulativeP99DeltaMs = Number((simCum - baseCum).toFixed(1));
    const errorRateDelta = Number((simErr - baseErr).toFixed(2));
    const retryExtraRps = Math.max(0, simRps - baseRps);

    const impacted =
      cumulativeP99DeltaMs > 0.1 ||
      nodeP99DeltaMs > 0.1 ||
      errorRateDelta > 0.01 ||
      retryExtraRps > 0;

    return {
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      baselineNodeP99Ms: baseNodeP99,
      simulatedNodeP99Ms: simNodeP99,
      nodeP99DeltaMs,
      baselineCumulativeP99Ms: baseCum,
      simulatedCumulativeP99Ms: simCum,
      cumulativeP99DeltaMs,
      baselineErrorRate: baseErr,
      simulatedErrorRate: simErr,
      errorRateDelta,
      baselineArrivalRps: baseRps,
      simulatedArrivalRps: simRps,
      retryExtraRps,
      impacted,
      onCriticalPath: criticalNodeSet.has(node.id),
    };
  });

  downstreamImpacts.sort((a, b) => {
    if (b.cumulativeP99DeltaMs !== a.cumulativeP99DeltaMs) {
      return b.cumulativeP99DeltaMs - a.cumulativeP99DeltaMs;
    }
    return b.errorRateDelta - a.errorRateDelta;
  });

  const totalInjectedLatencyMs = activeEntries.reduce((sum, f) => sum + f.addedLatencyMs, 0);
  const maxPacketLossPct = activeEntries.reduce(
    (max, f) => Math.max(max, f.packetLossPct),
    0,
  );

  return {
    baselineReport,
    simulatedReport,
    activeFaultCount: activeEntries.length,
    totalInjectedLatencyMs,
    maxPacketLossPct,
    p99DeltaMs: Number(
      (simulatedReport.endToEndP99Ms - baselineReport.endToEndP99Ms).toFixed(1),
    ),
    p95DeltaMs: Number(
      (simulatedReport.endToEndP95Ms - baselineReport.endToEndP95Ms).toFixed(1),
    ),
    p50DeltaMs: Number(
      (simulatedReport.endToEndP50Ms - baselineReport.endToEndP50Ms).toFixed(1),
    ),
    availabilityDeltaPct: Number(
      (simulatedReport.availabilityPct - baselineReport.availabilityPct).toFixed(2),
    ),
    edgeSummaries,
    downstreamImpacts,
    affectedDownstreamNodeIds: downstreamImpacts
      .filter((n) => n.impacted)
      .map((n) => n.nodeId),
  };
}

/**
 * Generates realistic one-click fault injection presets targeting critical-path edges.
 */
export function buildChaosPresetFaults(
  blueprint: ArchitectureBlueprint,
  baselineReport: PerformanceReport,
  preset: ChaosPresetId,
): EdgeFaultMap {
  if (blueprint.edges.length === 0) return {};

  const criticalEdges: ArchEdge[] = [];
  for (let i = 0; i < baselineReport.criticalPathNodeIds.length - 1; i += 1) {
    const src = baselineReport.criticalPathNodeIds[i];
    const dst = baselineReport.criticalPathNodeIds[i + 1];
    const found = blueprint.edges.find((e) => e.source === src && e.target === dst);
    if (found) criticalEdges.push(found);
  }

  const primaryEdge = criticalEdges[0] ?? blueprint.edges.find((e) => e.sync) ?? blueprint.edges[0];
  const secondaryEdge = criticalEdges[1] ?? blueprint.edges.find((e) => e.id !== primaryEdge.id);

  if (preset === 'cross-region-spike') {
    return {
      [primaryEdge.id]: {
        edgeId: primaryEdge.id,
        addedLatencyMs: 120,
        packetLossPct: 0,
      },
    };
  }

  if (preset === 'packet-loss-storm') {
    const target = secondaryEdge ?? primaryEdge;
    return {
      [target.id]: {
        edgeId: target.id,
        addedLatencyMs: 35,
        packetLossPct: 8,
      },
    };
  }

  // 'wan-brownout': compound multi-hop latency + packet loss
  const faults: EdgeFaultMap = {
    [primaryEdge.id]: {
      edgeId: primaryEdge.id,
      addedLatencyMs: 95,
      packetLossPct: 4,
    },
  };
  if (secondaryEdge) {
    faults[secondaryEdge.id] = {
      edgeId: secondaryEdge.id,
      addedLatencyMs: 65,
      packetLossPct: 6,
    };
  }
  return faults;
}
