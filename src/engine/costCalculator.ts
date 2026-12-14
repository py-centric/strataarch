import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
  NodeCategory,
} from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';
import {
  aggregateCostByMetadataTags,
  MetadataTagCostAllocationRow,
  sanitizeMetadataTags,
} from './nodeMetadata';

/**
 * Pre-set monthly infrastructure budget caps (USD/month) per deployment region.
 * Users can customize any regional cap at runtime in the Cost Calculator panel.
 */
export const DEFAULT_REGIONAL_BUDGETS: Record<string, number> = {
  'us-east-1': 1000,
  'us-east4': 600,
  'europe-west1': 700,
  'europe-west3': 650,
  'eu-central-1': 650,
  eastus2: 450,
  'global-anycast': 500,
  'dc-frankfurt-01': 950,
  'fra-ix-peering': 600,
};

export const FALLBACK_REGIONAL_BUDGET_USD = 800;

export interface NodeCostLineItem {
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  region: string;
  replicas: number;
  monthlyCostPerReplica: number;
  monthlySubtotalUsd: number;
  sharePct: number;
  regionBudgetLimitUsd: number;
  regionMonthlyTotalUsd: number;
  exceedsRegionalBudget: boolean;
  metadataTags: Record<string, string>;
}

export interface ProviderCostSummaryItem {
  provider: DeploymentEnvironment;
  label: string;
  shortLabel: string;
  accentHex: string;
  nodeCount: number;
  replicaCount: number;
  monthlyCostUsd: number;
  sharePct: number;
}

export interface RegionalBudgetStatus {
  region: string;
  nodeCount: number;
  replicaCount: number;
  monthlyCostUsd: number;
  budgetLimitUsd: number;
  overageUsd: number;
  utilizationPct: number;
  exceeded: boolean;
  nodeIds: string[];
}

export interface RegionalCostAlert {
  id: string;
  region: string;
  monthlyCostUsd: number;
  budgetLimitUsd: number;
  overageUsd: number;
  utilizationPct: number;
  affectedNodeIds: string[];
  affectedNodeNames: string[];
  message: string;
}

export interface BlueprintCostSummary {
  totalMonthlyCostUsd: number;
  projectedAnnualCostUsd: number;
  totalNodes: number;
  totalReplicas: number;
  avgCostPerReplicaUsd: number;
  highestCostNode: NodeCostLineItem | null;
  nodeLineItems: NodeCostLineItem[];
  providerBreakdown: ProviderCostSummaryItem[];
  regionalBreakdown: RegionalBudgetStatus[];
  budgetAlerts: RegionalCostAlert[];
  overBudgetNodeIds: string[];
  alertsByNodeId: Record<string, RegionalCostAlert>;
  tagCostAllocation: MetadataTagCostAllocationRow[];
}

function roundCurrency(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

export function resolveRegionalBudgetLimit(
  region: string,
  customBudgets?: Record<string, number>,
): number {
  const normalized = region.trim() || 'unassigned';
  if (customBudgets && Number.isFinite(customBudgets[normalized]) && customBudgets[normalized] >= 0) {
    return roundCurrency(customBudgets[normalized]);
  }
  if (Number.isFinite(DEFAULT_REGIONAL_BUDGETS[normalized])) {
    return DEFAULT_REGIONAL_BUDGETS[normalized];
  }
  return FALLBACK_REGIONAL_BUDGET_USD;
}

export function formatUsd(amount: number): string {
  const rounded = roundCurrency(amount);
  const hasCents = Math.abs(rounded - Math.trunc(rounded)) > 0.001;
  return rounded.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
}

export function calculateBlueprintCostSummary(
  blueprint: ArchitectureBlueprint,
  customRegionalBudgets?: Record<string, number>,
): BlueprintCostSummary {
  const rawItems = blueprint.nodes.map((node) => {
    const replicas = Math.max(0, Number.isFinite(node.replicas) ? node.replicas : 0);
    const unitCost = Math.max(
      0,
      Number.isFinite(node.monthlyCostPerReplica) ? node.monthlyCostPerReplica : 0,
    );
    const monthlySubtotalUsd = roundCurrency(replicas * unitCost);
    const region = (node.region || PROVIDER_META[node.provider].defaultRegion).trim();
    return {
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      category: node.category,
      region,
      replicas,
      monthlyCostPerReplica: roundCurrency(unitCost),
      monthlySubtotalUsd,
      metadataTags: sanitizeMetadataTags(node.metadataTags),
    };
  });

  const totalMonthlyCostUsd = roundCurrency(
    rawItems.reduce((sum, item) => sum + item.monthlySubtotalUsd, 0),
  );
  const projectedAnnualCostUsd = roundCurrency(totalMonthlyCostUsd * 12);
  const totalReplicas = rawItems.reduce((sum, item) => sum + item.replicas, 0);
  const avgCostPerReplicaUsd =
    totalReplicas > 0 ? roundCurrency(totalMonthlyCostUsd / totalReplicas) : 0;

  // Aggregate monthly spend per region against pre-set or user-configured regional budget limits
  const regionBuckets = new Map<
    string,
    {
      nodeCount: number;
      replicaCount: number;
      monthlyCostUsd: number;
      nodeIds: string[];
      nodeNames: string[];
    }
  >();

  for (const item of rawItems) {
    const existing = regionBuckets.get(item.region) ?? {
      nodeCount: 0,
      replicaCount: 0,
      monthlyCostUsd: 0,
      nodeIds: [],
      nodeNames: [],
    };
    existing.nodeCount += 1;
    existing.replicaCount += item.replicas;
    existing.monthlyCostUsd = roundCurrency(existing.monthlyCostUsd + item.monthlySubtotalUsd);
    existing.nodeIds.push(item.nodeId);
    existing.nodeNames.push(item.nodeName);
    regionBuckets.set(item.region, existing);
  }

  const regionalBreakdown: RegionalBudgetStatus[] = Array.from(regionBuckets.entries())
    .map(([region, stats]) => {
      const budgetLimitUsd = resolveRegionalBudgetLimit(region, customRegionalBudgets);
      const overageUsd = roundCurrency(Math.max(0, stats.monthlyCostUsd - budgetLimitUsd));
      const exceeded = stats.monthlyCostUsd > budgetLimitUsd;
      const utilizationPct =
        budgetLimitUsd > 0
          ? Number(((stats.monthlyCostUsd / budgetLimitUsd) * 100).toFixed(1))
          : stats.monthlyCostUsd > 0
            ? 100
            : 0;

      return {
        region,
        nodeCount: stats.nodeCount,
        replicaCount: stats.replicaCount,
        monthlyCostUsd: stats.monthlyCostUsd,
        budgetLimitUsd,
        overageUsd,
        utilizationPct,
        exceeded,
        nodeIds: stats.nodeIds,
      };
    })
    .sort((a, b) => Number(b.exceeded) - Number(a.exceeded) || b.monthlyCostUsd - a.monthlyCostUsd);

  const regionStatusMap = new Map(regionalBreakdown.map((r) => [r.region, r]));

  const budgetAlerts: RegionalCostAlert[] = [];
  const alertsByNodeId: Record<string, RegionalCostAlert> = {};
  const overBudgetNodeIdSet = new Set<string>();

  for (const regStatus of regionalBreakdown) {
    if (!regStatus.exceeded) continue;
    const bucket = regionBuckets.get(regStatus.region)!;
    const alert: RegionalCostAlert = {
      id: `budget-alert-${regStatus.region}`,
      region: regStatus.region,
      monthlyCostUsd: regStatus.monthlyCostUsd,
      budgetLimitUsd: regStatus.budgetLimitUsd,
      overageUsd: regStatus.overageUsd,
      utilizationPct: regStatus.utilizationPct,
      affectedNodeIds: [...bucket.nodeIds],
      affectedNodeNames: [...bucket.nodeNames],
      message: `Region ${regStatus.region} monthly spend (${formatUsd(
        regStatus.monthlyCostUsd,
      )}/mo) exceeds ${formatUsd(regStatus.budgetLimitUsd)}/mo budget by ${formatUsd(
        regStatus.overageUsd,
      )}`,
    };
    budgetAlerts.push(alert);
    for (const nodeId of bucket.nodeIds) {
      overBudgetNodeIdSet.add(nodeId);
      alertsByNodeId[nodeId] = alert;
    }
  }

  const nodeLineItems: NodeCostLineItem[] = rawItems
    .map((item) => {
      const regStatus = regionStatusMap.get(item.region);
      return {
        ...item,
        sharePct:
          totalMonthlyCostUsd > 0
            ? Number(((item.monthlySubtotalUsd / totalMonthlyCostUsd) * 100).toFixed(1))
            : 0,
        regionBudgetLimitUsd: regStatus?.budgetLimitUsd ?? FALLBACK_REGIONAL_BUDGET_USD,
        regionMonthlyTotalUsd: regStatus?.monthlyCostUsd ?? item.monthlySubtotalUsd,
        exceedsRegionalBudget: Boolean(regStatus?.exceeded),
      };
    })
    .sort(
      (a, b) =>
        Number(b.exceedsRegionalBudget) - Number(a.exceedsRegionalBudget) ||
        b.monthlySubtotalUsd - a.monthlySubtotalUsd ||
        a.nodeName.localeCompare(b.nodeName),
    );

  const providerBuckets = new Map<
    DeploymentEnvironment,
    { nodeCount: number; replicaCount: number; monthlyCostUsd: number }
  >();

  for (const item of rawItems) {
    const existing = providerBuckets.get(item.provider) ?? {
      nodeCount: 0,
      replicaCount: 0,
      monthlyCostUsd: 0,
    };
    existing.nodeCount += 1;
    existing.replicaCount += item.replicas;
    existing.monthlyCostUsd = roundCurrency(existing.monthlyCostUsd + item.monthlySubtotalUsd);
    providerBuckets.set(item.provider, existing);
  }

  const providerBreakdown: ProviderCostSummaryItem[] = Array.from(providerBuckets.entries())
    .map(([provider, stats]) => {
      const meta = PROVIDER_META[provider];
      return {
        provider,
        label: meta.label,
        shortLabel: meta.shortLabel,
        accentHex: meta.accentHex,
        nodeCount: stats.nodeCount,
        replicaCount: stats.replicaCount,
        monthlyCostUsd: stats.monthlyCostUsd,
        sharePct:
          totalMonthlyCostUsd > 0
            ? Number(((stats.monthlyCostUsd / totalMonthlyCostUsd) * 100).toFixed(1))
            : 0,
      };
    })
    .sort((a, b) => b.monthlyCostUsd - a.monthlyCostUsd);

  return {
    totalMonthlyCostUsd,
    projectedAnnualCostUsd,
    totalNodes: blueprint.nodes.length,
    totalReplicas,
    avgCostPerReplicaUsd,
    highestCostNode: nodeLineItems[0] ?? null,
    nodeLineItems,
    providerBreakdown,
    regionalBreakdown,
    budgetAlerts,
    overBudgetNodeIds: Array.from(overBudgetNodeIdSet),
    alertsByNodeId,
    tagCostAllocation: aggregateCostByMetadataTags(blueprint.nodes),
  };
}

export interface TopCostConsumerEntry {
  rank: number;
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  region: string;
  replicas: number;
  monthlyCostPerReplica: number;
  monthlySubtotalUsd: number;
  annualSubtotalUsd: number;
  sharePct: number;
  relativeToLeaderPct: number;
  exceedsRegionalBudget: boolean;
  metadataTags: Record<string, string>;
}

export interface TopCostConsumersSummary {
  topNodes: TopCostConsumerEntry[];
  topTotalMonthlyUsd: number;
  topTotalAnnualUsd: number;
  topShareOfBlueprintPct: number;
  totalBlueprintMonthlyUsd: number;
  totalBlueprintNodes: number;
  remainingNodeCount: number;
  remainingMonthlyUsd: number;
}

/**
 * Ranks the top N (default 5) highest monthly cost-consuming nodes purely by
 * replicas * monthlyCostPerReplica descending, with deterministic tie-breaking.
 */
export function getTopCostConsumingNodes(
  costSummary: BlueprintCostSummary,
  limit = 5,
): TopCostConsumersSummary {
  const safeLimit = Math.max(1, Math.floor(limit));
  const sortedBySpend = [...costSummary.nodeLineItems].sort(
    (a, b) =>
      b.monthlySubtotalUsd - a.monthlySubtotalUsd ||
      b.replicas - a.replicas ||
      b.monthlyCostPerReplica - a.monthlyCostPerReplica ||
      a.nodeName.localeCompare(b.nodeName),
  );

  const selected = sortedBySpend.slice(0, safeLimit);
  const leaderCost = selected[0]?.monthlySubtotalUsd ?? 0;

  const topNodes: TopCostConsumerEntry[] = selected.map((item, idx) => ({
    rank: idx + 1,
    nodeId: item.nodeId,
    nodeName: item.nodeName,
    provider: item.provider,
    category: item.category,
    region: item.region,
    replicas: item.replicas,
    monthlyCostPerReplica: item.monthlyCostPerReplica,
    monthlySubtotalUsd: item.monthlySubtotalUsd,
    annualSubtotalUsd: roundCurrency(item.monthlySubtotalUsd * 12),
    sharePct: item.sharePct,
    relativeToLeaderPct:
      leaderCost > 0
        ? Number(((item.monthlySubtotalUsd / leaderCost) * 100).toFixed(1))
        : 0,
    exceedsRegionalBudget: item.exceedsRegionalBudget,
    metadataTags: item.metadataTags,
  }));

  const topTotalMonthlyUsd = roundCurrency(
    topNodes.reduce((sum, entry) => sum + entry.monthlySubtotalUsd, 0),
  );
  const topTotalAnnualUsd = roundCurrency(topTotalMonthlyUsd * 12);
  const totalBlueprintMonthlyUsd = costSummary.totalMonthlyCostUsd;
  const topShareOfBlueprintPct =
    totalBlueprintMonthlyUsd > 0
      ? Number(
          Math.min(100, (topTotalMonthlyUsd / totalBlueprintMonthlyUsd) * 100).toFixed(1),
        )
      : 0;
  const remainingNodeCount = Math.max(0, costSummary.totalNodes - topNodes.length);
  const remainingMonthlyUsd = roundCurrency(
    Math.max(0, totalBlueprintMonthlyUsd - topTotalMonthlyUsd),
  );

  return {
    topNodes,
    topTotalMonthlyUsd,
    topTotalAnnualUsd,
    topShareOfBlueprintPct,
    totalBlueprintMonthlyUsd,
    totalBlueprintNodes: costSummary.totalNodes,
    remainingNodeCount,
    remainingMonthlyUsd,
  };
}

