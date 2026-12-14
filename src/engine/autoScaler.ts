import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  NodeCategory,
} from '../types/architecture';
import { evaluatePerformance } from './performanceModel';

export type ScalingDirection = 'scale-out' | 'scale-in' | 'steady';

export type ScalingPolicyKind =
  | 'HPA-TargetTracking'
  | 'KEDA-EventDriven'
  | 'StepScaling-ReadReplicas'
  | 'Predictive-Edge';

export interface SuggestedScalingPolicy {
  policyKind: ScalingPolicyKind;
  metricName: string;
  minReplicas: number;
  maxReplicas: number;
  targetUtilizationPct: number;
  scaleOutRpsPerReplica: number;
  scaleInRpsPerReplica: number;
  scaleOutCooldownSec: number;
  scaleInCooldownSec: number;
  summaryText: string;
}

export interface NodeAutoScaleRecommendation {
  nodeId: string;
  nodeName: string;
  provider: ArchNode['provider'];
  category: NodeCategory;
  region: string;
  incomingRps: number;
  maxRpsPerReplica: number;
  currentReplicas: number;
  recommendedReplicas: number;
  replicaDelta: number;
  direction: ScalingDirection;
  currentCapacityRps: number;
  projectedCapacityRps: number;
  currentUtilizationPct: number;
  projectedUtilizationPct: number;
  currentP99Ms: number;
  projectedP99Ms: number;
  monthlyCostDeltaUsd: number;
  policy: SuggestedScalingPolicy;
}

export interface AutoScalingSimulatorOptions {
  /** Desired steady-state capacity utilization target in [0.40, 0.85]. Defaults to 0.65 (65%). */
  targetUtilization?: number;
  /** Enforce >= 2 replicas on production ingress/compute/database nodes for HA. Defaults to true. */
  enforceHighAvailabilityFloor?: boolean;
  /** Hard upper ceiling per service. Defaults to 24. */
  maxReplicasCeiling?: number;
}

export interface AutoScalingSimulationReport {
  targetRps: number;
  targetUtilizationPct: number;
  currentTotalReplicas: number;
  recommendedTotalReplicas: number;
  totalReplicaDelta: number;
  scaleOutCount: number;
  scaleInCount: number;
  steadyCount: number;
  currentEndToEndP99Ms: number;
  projectedEndToEndP99Ms: number;
  latencyDeltaMs: number;
  currentMonthlyCostUsd: number;
  projectedMonthlyCostUsd: number;
  monthlyCostDeltaUsd: number;
  recommendations: NodeAutoScaleRecommendation[];
  recommendationsByNodeId: Record<string, NodeAutoScaleRecommendation>;
  scaledBlueprint: ArchitectureBlueprint;
}

function computeNodeArrivalRps(
  blueprint: ArchitectureBlueprint,
  targetRps: number,
): Map<string, number> {
  const safeRps = Math.max(50, Math.min(50000, targetRps));
  const { nodes, edges } = blueprint;

  const incomingEdgesByTarget = new Map<string, ArchEdge[]>();
  for (const n of nodes) incomingEdgesByTarget.set(n.id, []);
  for (const e of edges) incomingEdgesByTarget.get(e.target)?.push(e);

  const rootNodes = nodes.filter(
    (n) => (incomingEdgesByTarget.get(n.id)?.length ?? 0) === 0 || n.category === 'ingress',
  );
  const effectiveRoots = rootNodes.length > 0 ? rootNodes : nodes.slice(0, 1);

  const arrivalRps = new Map<string, number>();
  for (const n of nodes) arrivalRps.set(n.id, 0);

  const perRootShare = effectiveRoots.length > 0 ? safeRps / effectiveRoots.length : safeRps;
  for (const r of effectiveRoots) {
    arrivalRps.set(r.id, perRootShare);
  }

  for (let pass = 0; pass < 4; pass++) {
    const nextArrival = new Map<string, number>();
    for (const n of nodes) nextArrival.set(n.id, 0);
    for (const r of effectiveRoots) {
      nextArrival.set(r.id, perRootShare);
    }
    for (const e of edges) {
      const srcLoad = arrivalRps.get(e.source) ?? 0;
      const prev = nextArrival.get(e.target) ?? 0;
      nextArrival.set(e.target, prev + srcLoad * e.trafficWeight);
    }
    for (const [id, val] of nextArrival.entries()) {
      arrivalRps.set(id, val);
    }
  }

  return arrivalRps;
}

function buildNodeScalingPolicy(
  node: ArchNode,
  incomingRps: number,
  baseTargetUtil: number,
  enforceHa: boolean,
  ceiling: number,
): {
  policy: SuggestedScalingPolicy;
  effectiveTargetUtil: number;
} {
  const isProd = (node.environmentStage ?? 'production') === 'production';
  const isCriticalCategory =
    node.category === 'ingress' || node.category === 'compute' || node.category === 'database';

  // Tailor target utilization slightly per component class (stateful DBs keep wider headroom)
  const categoryAdjustment =
    node.category === 'database'
      ? -0.05
      : node.category === 'ingress' || node.category === 'messaging'
        ? 0.05
        : 0;
  const effectiveTargetUtil = Math.max(
    0.4,
    Math.min(0.85, Number((baseTargetUtil + categoryAdjustment).toFixed(2))),
  );

  const minReplicas = enforceHa && isProd && isCriticalCategory ? 2 : 1;
  const safeMaxRps = Math.max(50, node.maxRpsPerReplica);

  // Size maxReplicas for 2.2x traffic burst above current incomingRps while respecting ceiling
  const burstReplicas = Math.ceil((Math.max(incomingRps, safeMaxRps) * 2.2) / (safeMaxRps * effectiveTargetUtil));
  const maxReplicas = Math.max(
    minReplicas + 2,
    Math.min(ceiling, Math.max(node.replicas + 2, burstReplicas)),
  );

  const policyKind: ScalingPolicyKind =
    node.category === 'messaging'
      ? 'KEDA-EventDriven'
      : node.category === 'database' || node.category === 'storage'
        ? 'StepScaling-ReadReplicas'
        : node.category === 'ingress'
          ? 'Predictive-Edge'
          : 'HPA-TargetTracking';

  const metricName =
    policyKind === 'KEDA-EventDriven'
      ? 'Consumer Lag + RPS/partition'
      : policyKind === 'StepScaling-ReadReplicas'
        ? 'Conn Pool + Query RPS/node'
        : policyKind === 'Predictive-Edge'
          ? 'Active Connections + Edge RPS'
          : 'CPU + Request RPS/pod';

  const scaleOutRpsPerReplica = Math.round(safeMaxRps * Math.min(0.9, effectiveTargetUtil + 0.07));
  const scaleInRpsPerReplica = Math.round(safeMaxRps * Math.max(0.2, effectiveTargetUtil - 0.22));

  const scaleOutCooldownSec =
    node.category === 'database' || node.category === 'storage' ? 120 : 45;
  const scaleInCooldownSec =
    node.category === 'database' || node.category === 'storage' ? 300 : 180;

  const targetUtilizationPct = Math.round(effectiveTargetUtil * 100);
  const summaryText = `${policyKind} · Min ${minReplicas} / Max ${maxReplicas} · Target ${targetUtilizationPct}% (>${scaleOutRpsPerReplica} RPS/pod out, <${scaleInRpsPerReplica} in) · Cooldown ${scaleOutCooldownSec}s/${scaleInCooldownSec}s`;

  return {
    effectiveTargetUtil,
    policy: {
      policyKind,
      metricName,
      minReplicas,
      maxReplicas,
      targetUtilizationPct,
      scaleOutRpsPerReplica,
      scaleInRpsPerReplica,
      scaleOutCooldownSec,
      scaleInCooldownSec,
      summaryText,
    },
  };
}

/**
 * Dynamically calculates optimal replica counts and per-node auto-scaling policies
 * from `targetRps` and each component's `maxRpsPerReplica`.
 */
export function simulateAutoScaling(
  blueprint: ArchitectureBlueprint,
  targetRps: number,
  options: AutoScalingSimulatorOptions = {},
): AutoScalingSimulationReport {
  const baseTargetUtil = Math.max(0.4, Math.min(0.85, options.targetUtilization ?? 0.65));
  const enforceHa = options.enforceHighAvailabilityFloor ?? true;
  const ceiling = Math.max(4, Math.min(64, options.maxReplicasCeiling ?? 24));

  const arrivalMap = computeNodeArrivalRps(blueprint, targetRps);
  const beforePerf = evaluatePerformance(blueprint, targetRps);
  const beforeMetricMap = new Map(beforePerf.nodeMetrics.map((m) => [m.nodeId, m]));

  const draftNodes: ArchNode[] = [];
  const partialEntries: Array<{
    node: ArchNode;
    incomingRps: number;
    recommendedReplicas: number;
    policy: SuggestedScalingPolicy;
  }> = [];

  for (const node of blueprint.nodes) {
    const incomingRps = Math.round(arrivalMap.get(node.id) ?? 0);
    const safeMaxRps = Math.max(50, node.maxRpsPerReplica);
    const { policy, effectiveTargetUtil } = buildNodeScalingPolicy(
      node,
      incomingRps,
      baseTargetUtil,
      enforceHa,
      ceiling,
    );

    const rawNeeded =
      incomingRps > 0 ? Math.ceil(incomingRps / (safeMaxRps * effectiveTargetUtil)) : policy.minReplicas;
    const recommendedReplicas = Math.max(
      policy.minReplicas,
      Math.min(policy.maxReplicas, rawNeeded),
    );

    draftNodes.push({
      ...node,
      libraries: [...node.libraries],
      replicas: recommendedReplicas,
    });
    partialEntries.push({
      node,
      incomingRps,
      recommendedReplicas,
      policy,
    });
  }

  const scaledBlueprint: ArchitectureBlueprint = {
    ...blueprint,
    nodes: draftNodes,
    edges: blueprint.edges.map((e) => ({ ...e })),
  };

  const afterPerf = evaluatePerformance(scaledBlueprint, targetRps);
  const afterMetricMap = new Map(afterPerf.nodeMetrics.map((m) => [m.nodeId, m]));

  const recommendations: NodeAutoScaleRecommendation[] = [];
  const recommendationsByNodeId: Record<string, NodeAutoScaleRecommendation> = {};

  let currentTotalReplicas = 0;
  let recommendedTotalReplicas = 0;
  let scaleOutCount = 0;
  let scaleInCount = 0;
  let steadyCount = 0;

  for (const item of partialEntries) {
    const { node, incomingRps, recommendedReplicas, policy } = item;
    const beforeM = beforeMetricMap.get(node.id);
    const afterM = afterMetricMap.get(node.id);

    const replicaDelta = recommendedReplicas - node.replicas;
    const direction: ScalingDirection =
      replicaDelta > 0 ? 'scale-out' : replicaDelta < 0 ? 'scale-in' : 'steady';

    if (direction === 'scale-out') scaleOutCount += 1;
    else if (direction === 'scale-in') scaleInCount += 1;
    else steadyCount += 1;

    currentTotalReplicas += node.replicas;
    recommendedTotalReplicas += recommendedReplicas;

    const currentCapacityRps = Math.max(100, node.replicas * node.maxRpsPerReplica);
    const projectedCapacityRps = Math.max(100, recommendedReplicas * node.maxRpsPerReplica);
    const currentUtilizationPct = Math.round((incomingRps / currentCapacityRps) * 100);
    const projectedUtilizationPct = Math.round((incomingRps / projectedCapacityRps) * 100);

    const monthlyCostDeltaUsd = Number(
      (replicaDelta * node.monthlyCostPerReplica).toFixed(2),
    );

    const rec: NodeAutoScaleRecommendation = {
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      category: node.category,
      region: node.region,
      incomingRps,
      maxRpsPerReplica: node.maxRpsPerReplica,
      currentReplicas: node.replicas,
      recommendedReplicas,
      replicaDelta,
      direction,
      currentCapacityRps,
      projectedCapacityRps,
      currentUtilizationPct,
      projectedUtilizationPct,
      currentP99Ms: beforeM?.p99Ms ?? node.baseLatencyMs,
      projectedP99Ms: afterM?.p99Ms ?? node.baseLatencyMs,
      monthlyCostDeltaUsd,
      policy,
    };

    recommendations.push(rec);
    recommendationsByNodeId[node.id] = rec;
  }

  return {
    targetRps: beforePerf.targetRps,
    targetUtilizationPct: Math.round(baseTargetUtil * 100),
    currentTotalReplicas,
    recommendedTotalReplicas,
    totalReplicaDelta: recommendedTotalReplicas - currentTotalReplicas,
    scaleOutCount,
    scaleInCount,
    steadyCount,
    currentEndToEndP99Ms: beforePerf.endToEndP99Ms,
    projectedEndToEndP99Ms: afterPerf.endToEndP99Ms,
    latencyDeltaMs: Number((afterPerf.endToEndP99Ms - beforePerf.endToEndP99Ms).toFixed(1)),
    currentMonthlyCostUsd: beforePerf.totalMonthlyCostUsd,
    projectedMonthlyCostUsd: afterPerf.totalMonthlyCostUsd,
    monthlyCostDeltaUsd: Number(
      (afterPerf.totalMonthlyCostUsd - beforePerf.totalMonthlyCostUsd).toFixed(2),
    ),
    recommendations,
    recommendationsByNodeId,
    scaledBlueprint,
  };
}

/**
 * Applies either all auto-scaling replica recommendations or a single node's recommendation
 * to the blueprint, returning a new immutable `ArchitectureBlueprint`.
 */
export function applyAutoScalingToBlueprint(
  blueprint: ArchitectureBlueprint,
  report: AutoScalingSimulationReport,
  onlyNodeId?: string,
): ArchitectureBlueprint {
  return {
    ...blueprint,
    nodes: blueprint.nodes.map((node) => {
      if (onlyNodeId && node.id !== onlyNodeId) return node;
      const rec = report.recommendationsByNodeId[node.id];
      if (!rec || rec.recommendedReplicas === node.replicas) return node;
      return {
        ...node,
        replicas: rec.recommendedReplicas,
      };
    }),
  };
}
