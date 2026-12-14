import {
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  PerformanceReport,
} from '../types/architecture';
import { BlueprintCostSummary } from './costCalculator';
import { resolveNodeEnvironmentStage } from './complianceEngine';

export type SearchMatchField =
  | 'name'
  | 'serviceType'
  | 'provider'
  | 'region'
  | 'runtime'
  | 'library'
  | 'category'
  | 'stage'
  | 'id'
  | 'all';

export interface GlobalSearchMatch {
  node: ArchNode;
  score: number;
  matchedField: SearchMatchField;
  matchedValue: string;
  p99Ms: number;
  utilizationPct: number;
  monthlyCostUsd: number;
  hasComplianceFlag: boolean;
  exceedsBudget: boolean;
  connectedEdgeCount: number;
}

/**
 * Searches and ranks components across the active ArchitectureBlueprint by name,
 * service type, cloud provider, region, runtime, category, environment stage, or SDK library.
 */
export function searchBlueprintNodes(
  blueprint: ArchitectureBlueprint,
  rawQuery: string,
  perfReport?: PerformanceReport,
  complianceReport?: ComplianceReport,
  costSummary?: BlueprintCostSummary,
): GlobalSearchMatch[] {
  const query = rawQuery.trim().toLowerCase();
  const tokens = query ? query.split(/\s+/).filter(Boolean) : [];

  const perfById = new Map((perfReport?.nodeMetrics ?? []).map((m) => [m.nodeId, m]));
  const overBudgetSet = new Set(costSummary?.overBudgetNodeIds ?? []);

  const edgeCounts = new Map<string, number>();
  for (const edge of blueprint.edges) {
    edgeCounts.set(edge.source, (edgeCounts.get(edge.source) ?? 0) + 1);
    edgeCounts.set(edge.target, (edgeCounts.get(edge.target) ?? 0) + 1);
  }

  const results: GlobalSearchMatch[] = [];

  for (const node of blueprint.nodes) {
    const stage = resolveNodeEnvironmentStage(node);
    const perf = perfById.get(node.id);
    const monthlyCostUsd = Number((node.replicas * node.monthlyCostPerReplica).toFixed(2));
    const hasComplianceFlag = Boolean(
      (complianceReport?.violationsByNodeId[node.id]?.length ?? 0) > 0,
    );
    const exceedsBudget = overBudgetSet.has(node.id);
    const connectedEdgeCount = edgeCounts.get(node.id) ?? 0;

    if (tokens.length === 0) {
      results.push({
        node,
        score: 10 - node.tier,
        matchedField: 'all',
        matchedValue: node.serviceType,
        p99Ms: perf ? perf.p99Ms : node.baseLatencyMs,
        utilizationPct: perf ? Math.round(perf.utilization * 100) : 0,
        monthlyCostUsd,
        hasComplianceFlag,
        exceedsBudget,
        connectedEdgeCount,
      });
      continue;
    }

    const nameLower = node.name.toLowerCase();
    const serviceLower = node.serviceType.toLowerCase();
    const providerLower = node.provider.toLowerCase();
    const regionLower = node.region.toLowerCase();
    const runtimeLower = node.runtime.toLowerCase();
    const categoryLower = node.category.toLowerCase();
    const idLower = node.id.toLowerCase();
    const libsLower = node.libraries.map((l) => l.toLowerCase());

    const searchableHaystack = [
      nameLower,
      serviceLower,
      providerLower,
      regionLower,
      runtimeLower,
      categoryLower,
      stage,
      idLower,
      ...libsLower,
    ].join(' ');

    // Multi-word queries must match every token somewhere on the node
    if (!tokens.every((t) => searchableHaystack.includes(t))) {
      continue;
    }

    let score = 0;
    let matchedField: SearchMatchField = 'name';
    let matchedValue = node.name;

    if (nameLower === query) {
      score = 120;
      matchedField = 'name';
      matchedValue = node.name;
    } else if (nameLower.startsWith(query)) {
      score = 100;
      matchedField = 'name';
      matchedValue = node.name;
    } else if (nameLower.includes(query)) {
      score = 85;
      matchedField = 'name';
      matchedValue = node.name;
    } else if (serviceLower.includes(query)) {
      score = 72;
      matchedField = 'serviceType';
      matchedValue = node.serviceType;
    } else if (libsLower.some((l) => l.includes(query))) {
      const hit = node.libraries.find((l) => l.toLowerCase().includes(query)) ?? node.libraries[0];
      score = 62;
      matchedField = 'library';
      matchedValue = hit;
    } else if (providerLower.includes(query)) {
      score = 55;
      matchedField = 'provider';
      matchedValue = node.provider.toUpperCase();
    } else if (regionLower.includes(query)) {
      score = 50;
      matchedField = 'region';
      matchedValue = node.region;
    } else if (runtimeLower.includes(query)) {
      score = 45;
      matchedField = 'runtime';
      matchedValue = node.runtime;
    } else if (categoryLower.includes(query)) {
      score = 42;
      matchedField = 'category';
      matchedValue = node.category;
    } else if (stage.includes(query)) {
      score = 38;
      matchedField = 'stage';
      matchedValue = stage;
    } else if (idLower.includes(query)) {
      score = 35;
      matchedField = 'id';
      matchedValue = node.id;
    } else {
      // Multi-token match distributed across fields
      score = 40;
      matchedField = 'name';
      matchedValue = node.serviceType;
    }

    results.push({
      node,
      score,
      matchedField,
      matchedValue,
      p99Ms: perf ? perf.p99Ms : node.baseLatencyMs,
      utilizationPct: perf ? Math.round(perf.utilization * 100) : 0,
      monthlyCostUsd,
      hasComplianceFlag,
      exceedsBudget,
      connectedEdgeCount,
    });
  }

  return results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.node.tier !== b.node.tier) return a.node.tier - b.node.tier;
    return a.node.name.localeCompare(b.node.name);
  });
}
