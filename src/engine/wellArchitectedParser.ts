import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  ComplianceReport,
  EnvironmentStage,
  PerformanceReport,
  WellArchitectedActionPatch,
  WellArchitectedBullet,
  WellArchitectedPillar,
  WellArchitectedPillarEvaluation,
} from '../types/architecture';
import { BlueprintCostSummary } from './costCalculator';
import { resolveNodeEnvironmentStage } from './complianceEngine';

export interface BlueprintAuditDigest {
  blueprintId: string;
  blueprintName: string;
  paradigm: string;
  deploymentStrategy: string;
  nodeCount: number;
  edgeCount: number;
  targetRps: number;
  endToEndP99Ms: number;
  availabilityPct: number;
  bottleneckCount: number;
  totalMonthlyCostUsd: number;
  projectedAnnualCostUsd: number;
  complianceScorePct: number;
  complianceViolations: Array<{
    ruleCode: string;
    severity: string;
    title: string;
    affectedNodeIds: string[];
  }>;
  regionalBudgetAlerts: Array<{
    region: string;
    monthlyCostUsd: number;
    budgetLimitUsd: number;
    overageUsd: number;
    affectedNodeIds: string[];
  }>;
  nodes: Array<{
    id: string;
    name: string;
    provider: string;
    category: string;
    serviceType: string;
    runtime: string;
    region: string;
    tier: number;
    environmentStage: EnvironmentStage;
    replicas: number;
    maxRpsPerReplica: number;
    monthlyCostUsd: number;
    utilizationPct: number;
    p99Ms: number;
    libraries: string[];
  }>;
  edges: Array<{
    id: string;
    source: string;
    target: string;
    protocol: string;
    sync: boolean;
  }>;
}

export function buildBlueprintAuditDigest(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  complianceReport: ComplianceReport,
  costSummary: BlueprintCostSummary,
): BlueprintAuditDigest {
  const metricMap = new Map(perfReport.nodeMetrics.map((m) => [m.nodeId, m]));

  return {
    blueprintId: blueprint.id,
    blueprintName: blueprint.name,
    paradigm: blueprint.paradigm,
    deploymentStrategy: blueprint.deploymentStrategy,
    nodeCount: blueprint.nodes.length,
    edgeCount: blueprint.edges.length,
    targetRps: perfReport.targetRps,
    endToEndP99Ms: perfReport.endToEndP99Ms,
    availabilityPct: perfReport.availabilityPct,
    bottleneckCount: perfReport.bottleneckCount,
    totalMonthlyCostUsd: costSummary.totalMonthlyCostUsd,
    projectedAnnualCostUsd: costSummary.projectedAnnualCostUsd,
    complianceScorePct: complianceReport.scorePct,
    complianceViolations: complianceReport.violations.map((v) => ({
      ruleCode: v.ruleCode,
      severity: v.severity,
      title: v.title,
      affectedNodeIds: [...v.affectedNodeIds],
    })),
    regionalBudgetAlerts: costSummary.budgetAlerts.map((b) => ({
      region: b.region,
      monthlyCostUsd: b.monthlyCostUsd,
      budgetLimitUsd: b.budgetLimitUsd,
      overageUsd: b.overageUsd,
      affectedNodeIds: [...b.affectedNodeIds],
    })),
    nodes: blueprint.nodes.map((n) => {
      const m = metricMap.get(n.id);
      return {
        id: n.id,
        name: n.name,
        provider: n.provider,
        category: n.category,
        serviceType: n.serviceType,
        runtime: n.runtime,
        region: n.region,
        tier: n.tier,
        environmentStage: resolveNodeEnvironmentStage(n),
        replicas: n.replicas,
        maxRpsPerReplica: n.maxRpsPerReplica,
        monthlyCostUsd: Number((n.replicas * n.monthlyCostPerReplica).toFixed(2)),
        utilizationPct: m ? Math.round(m.utilization * 100) : 0,
        p99Ms: m ? m.p99Ms : n.baseLatencyMs,
        libraries: [...n.libraries],
      };
    }),
    edges: blueprint.edges.map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      protocol: e.protocol,
      sync: e.sync,
    })),
  };
}

function clampScore(value: unknown, fallback = 75): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

export function derivePostureLabel(
  score: number,
): 'Well-Architected' | 'Needs Hardening' | 'Critical Risk' {
  if (score >= 80) return 'Well-Architected';
  if (score >= 60) return 'Needs Hardening';
  return 'Critical Risk';
}

function sanitizePatch(
  rawPatch: unknown,
  validNodeIds: Set<string>,
): WellArchitectedActionPatch | undefined {
  if (!rawPatch || typeof rawPatch !== 'object') return undefined;
  const candidate = rawPatch as Record<string, unknown>;
  const targetNodeId =
    typeof candidate.targetNodeId === 'string' ? candidate.targetNodeId.trim() : '';
  if (!targetNodeId || !validNodeIds.has(targetNodeId)) return undefined;

  const patch: WellArchitectedActionPatch = { targetNodeId };
  let hasMutation = false;

  if (typeof candidate.setReplicas === 'number' && Number.isFinite(candidate.setReplicas)) {
    const clamped = Math.max(1, Math.min(24, Math.round(candidate.setReplicas)));
    if (clamped >= 1) {
      patch.setReplicas = clamped;
      hasMutation = true;
    }
  }

  if (
    candidate.setEnvironmentStage === 'production' ||
    candidate.setEnvironmentStage === 'staging' ||
    candidate.setEnvironmentStage === 'development'
  ) {
    patch.setEnvironmentStage = candidate.setEnvironmentStage;
    hasMutation = true;
  }

  if (typeof candidate.setRegion === 'string' && candidate.setRegion.trim().length >= 3) {
    const cleanRegion = candidate.setRegion.trim().slice(0, 40);
    if (/^[a-z0-9-]+$/i.test(cleanRegion)) {
      patch.setRegion = cleanRegion;
      hasMutation = true;
    }
  }

  return hasMutation ? patch : undefined;
}

function sanitizeBullets(
  rawBullets: unknown,
  pillar: WellArchitectedPillar,
  validNodeIds: Set<string>,
): WellArchitectedBullet[] {
  if (!Array.isArray(rawBullets)) return [];

  return rawBullets
    .slice(0, 6)
    .map((item, idx): WellArchitectedBullet | null => {
      if (!item || typeof item !== 'object') return null;
      const rec = item as Record<string, unknown>;
      const title = typeof rec.title === 'string' ? rec.title.trim() : '';
      const recommendation =
        typeof rec.recommendation === 'string' ? rec.recommendation.trim() : '';
      if (!title || !recommendation) return null;

      const rawPriority = rec.priority;
      const priority: 'critical' | 'high' | 'medium' =
        rawPriority === 'critical' || rawPriority === 'high' || rawPriority === 'medium'
          ? rawPriority
          : 'medium';

      const affectedNodeIds = Array.isArray(rec.affectedNodeIds)
        ? rec.affectedNodeIds
            .filter((id): id is string => typeof id === 'string' && validNodeIds.has(id))
            .slice(0, 6)
        : [];

      const estimatedImpact =
        typeof rec.estimatedImpact === 'string' && rec.estimatedImpact.trim()
          ? rec.estimatedImpact.trim()
          : 'Improves Well-Architected alignment';

      const patch = sanitizePatch(rec.patch, validNodeIds);

      return {
        id: `${pillar}-${idx + 1}`,
        pillar,
        priority,
        title,
        recommendation,
        affectedNodeIds,
        estimatedImpact,
        ...(patch ? { patch } : {}),
      };
    })
    .filter((b): b is WellArchitectedBullet => b !== null);
}

/**
 * Normalizes and validates raw structured LLM JSON output into a clean, strongly typed
 * `ArchitectureHealthScoreReport` grounded in the blueprint's actual node IDs.
 */
export function normalizeHealthScorePayload(
  raw: unknown,
  blueprint: ArchitectureBlueprint,
  modelUsed = 'gemini-4-hydrogen',
  evaluatedAtIso = new Date().toISOString(),
): ArchitectureHealthScoreReport {
  const validNodeIds = new Set(blueprint.nodes.map((n) => n.id));
  const root = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};

  const secRaw =
    root.security && typeof root.security === 'object'
      ? (root.security as Record<string, unknown>)
      : {};
  const relRaw =
    root.reliability && typeof root.reliability === 'object'
      ? (root.reliability as Record<string, unknown>)
      : {};
  const costRaw =
    root.costOptimization && typeof root.costOptimization === 'object'
      ? (root.costOptimization as Record<string, unknown>)
      : {};

  const securityScore = clampScore(secRaw.score, 75);
  const reliabilityScore = clampScore(relRaw.score, 75);
  const costScore = clampScore(costRaw.score, 75);

  const computedMean = Math.round((securityScore + reliabilityScore + costScore) / 3);
  const overallScore =
    root.overallScore !== undefined ? clampScore(root.overallScore, computedMean) : computedMean;

  const security: WellArchitectedPillarEvaluation = {
    pillar: 'security',
    label: 'Security Pillar',
    score: securityScore,
    summary:
      typeof secRaw.summary === 'string' && secRaw.summary.trim()
        ? secRaw.summary.trim()
        : 'Evaluated zero-trust boundaries, stage isolation, and transport encryption.',
    bullets: sanitizeBullets(secRaw.bullets, 'security', validNodeIds),
  };

  const reliability: WellArchitectedPillarEvaluation = {
    pillar: 'reliability',
    label: 'Reliability Pillar',
    score: reliabilityScore,
    summary:
      typeof relRaw.summary === 'string' && relRaw.summary.trim()
        ? relRaw.summary.trim()
        : 'Evaluated replica redundancy, queueing headroom, and failover resilience.',
    bullets: sanitizeBullets(relRaw.bullets, 'reliability', validNodeIds),
  };

  const costOptimization: WellArchitectedPillarEvaluation = {
    pillar: 'cost-optimization',
    label: 'Cost Optimization Pillar',
    score: costScore,
    summary:
      typeof costRaw.summary === 'string' && costRaw.summary.trim()
        ? costRaw.summary.trim()
        : 'Evaluated right-sizing, regional spend balance, and idle replica waste.',
    bullets: sanitizeBullets(costRaw.bullets, 'cost-optimization', validNodeIds),
  };

  return {
    evaluatedAt: evaluatedAtIso,
    modelUsed,
    blueprintId: blueprint.id,
    blueprintName: blueprint.name,
    overallScore,
    postureLabel: derivePostureLabel(overallScore),
    executiveSummary:
      typeof root.executiveSummary === 'string' && root.executiveSummary.trim()
        ? root.executiveSummary.trim()
        : `Evaluated ${blueprint.nodes.length} components across the Well-Architected Framework.`,
    pillars: {
      security,
      reliability,
      costOptimization,
    },
  };
}

/**
 * Immutably applies a Well-Architected recommendation's structured remediation `patch`
 * to the target component in the blueprint.
 */
export function applyWellArchitectedAction(
  blueprint: ArchitectureBlueprint,
  bullet: WellArchitectedBullet,
): ArchitectureBlueprint {
  const patch = bullet.patch;
  if (!patch) return blueprint;

  const targetExists = blueprint.nodes.some((n) => n.id === patch.targetNodeId);
  if (!targetExists) return blueprint;

  return {
    ...blueprint,
    nodes: blueprint.nodes.map((node) => {
      if (node.id !== patch.targetNodeId) return node;
      return {
        ...node,
        replicas: patch.setReplicas !== undefined ? patch.setReplicas : node.replicas,
        environmentStage:
          patch.setEnvironmentStage !== undefined
            ? patch.setEnvironmentStage
            : node.environmentStage,
        region: patch.setRegion !== undefined ? patch.setRegion : node.region,
      };
    }),
  };
}
