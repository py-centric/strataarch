import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
} from '../types/architecture';
import { BlueprintHistoryEntry } from './blueprintHistory';
import {
  evaluateDeploymentTimeline,
  formatShortTimelineDate,
  resolveNodeTimestamps,
} from './deploymentTimeline';
import { formatMetadataTagsSummary } from './nodeMetadata';

export type DiffChangeStatus = 'added' | 'removed' | 'modified' | 'unchanged';

export interface NodeFieldChange {
  field: string;
  label: string;
  before: string;
  after: string;
}

export interface NodeDiffEntry {
  nodeId: string;
  nodeName: string;
  status: DiffChangeStatus;
  /** Present for added, modified, and unchanged nodes */
  currentNode: ArchNode | null;
  /** Present for removed, modified, and unchanged nodes */
  baselineNode: ArchNode | null;
  /** Node geometry/config used to render on the 2D canvas (currentNode ?? baselineNode) */
  renderNode: ArchNode;
  changes: NodeFieldChange[];
  summaryLabel: string;
  monthlyCostDeltaUsd: number;
  replicaDelta: number;
}

export interface EdgeDiffEntry {
  key: string;
  edgeId: string;
  source: string;
  target: string;
  status: DiffChangeStatus;
  renderEdge: ArchEdge;
  beforeProtocol?: string;
  afterProtocol?: string;
}

export interface BlueprintDiffReport {
  baselineName: string;
  targetName: string;
  hasDifferences: boolean;
  addedCount: number;
  removedCount: number;
  modifiedCount: number;
  unchangedCount: number;
  addedEdgesCount: number;
  removedEdgesCount: number;
  modifiedEdgesCount: number;
  replicaDelta: number;
  monthlyCostDeltaUsd: number;
  nodes: NodeDiffEntry[];
  nodesById: Record<string, NodeDiffEntry>;
  edges: EdgeDiffEntry[];
}

export interface BlueprintVersionSnapshot {
  id: string;
  label: string;
  category: 'current' | 'checkpoint' | 'history' | 'timeline';
  timestampMs: number;
  blueprint: ArchitectureBlueprint;
}

function roundCurrency(val: number): number {
  return Number((Number.isFinite(val) ? val : 0).toFixed(2));
}

export function computeNodeFieldChanges(
  baseline: ArchNode,
  current: ArchNode,
): NodeFieldChange[] {
  const changes: NodeFieldChange[] = [];

  if (baseline.replicas !== current.replicas) {
    changes.push({
      field: 'replicas',
      label: 'replicas',
      before: `${baseline.replicas}x`,
      after: `${current.replicas}x`,
    });
  }

  if (baseline.provider !== current.provider) {
    changes.push({
      field: 'provider',
      label: 'provider',
      before: baseline.provider.toUpperCase(),
      after: current.provider.toUpperCase(),
    });
  }

  if (baseline.region !== current.region) {
    changes.push({
      field: 'region',
      label: 'region',
      before: baseline.region,
      after: current.region,
    });
  }

  if (baseline.runtime !== current.runtime) {
    changes.push({
      field: 'runtime',
      label: 'runtime',
      before: baseline.runtime,
      after: current.runtime,
    });
  }

  if (baseline.tier !== current.tier) {
    changes.push({
      field: 'tier',
      label: 'tier',
      before: `T${baseline.tier}`,
      after: `T${current.tier}`,
    });
  }

  const baseStage = baseline.environmentStage ?? 'production';
  const currStage = current.environmentStage ?? 'production';
  if (baseStage !== currStage) {
    changes.push({
      field: 'environmentStage',
      label: 'stage',
      before: baseStage,
      after: currStage,
    });
  }

  if (baseline.monthlyCostPerReplica !== current.monthlyCostPerReplica) {
    changes.push({
      field: 'monthlyCostPerReplica',
      label: 'unitCost',
      before: `$${baseline.monthlyCostPerReplica}`,
      after: `$${current.monthlyCostPerReplica}`,
    });
  }

  if (baseline.maxRpsPerReplica !== current.maxRpsPerReplica) {
    changes.push({
      field: 'maxRpsPerReplica',
      label: 'maxRps',
      before: `${baseline.maxRpsPerReplica}`,
      after: `${current.maxRpsPerReplica}`,
    });
  }

  if (baseline.baseLatencyMs !== current.baseLatencyMs) {
    changes.push({
      field: 'baseLatencyMs',
      label: 'baseLatency',
      before: `${baseline.baseLatencyMs}ms`,
      after: `${current.baseLatencyMs}ms`,
    });
  }

  if (baseline.name !== current.name) {
    changes.push({
      field: 'name',
      label: 'name',
      before: baseline.name,
      after: current.name,
    });
  }

  if (baseline.serviceType !== current.serviceType) {
    changes.push({
      field: 'serviceType',
      label: 'service',
      before: baseline.serviceType,
      after: current.serviceType,
    });
  }

  const baseLibs = baseline.libraries.join(', ');
  const currLibs = current.libraries.join(', ');
  if (baseLibs !== currLibs) {
    changes.push({
      field: 'libraries',
      label: 'libs',
      before: baseLibs || 'none',
      after: currLibs || 'none',
    });
  }

  const baseTags = formatMetadataTagsSummary(baseline.metadataTags);
  const currTags = formatMetadataTagsSummary(current.metadataTags);
  if (baseTags !== currTags) {
    changes.push({
      field: 'metadataTags',
      label: 'tags',
      before: baseTags || 'none',
      after: currTags || 'none',
    });
  }

  return changes;
}

/**
 * Compares two versions of an `ArchitectureBlueprint` (`baseline` vs. `target`),
 * classifying every component and edge into `added`, `removed`, `modified`, or `unchanged`.
 */
export function computeBlueprintDiff(
  baseline: ArchitectureBlueprint,
  target: ArchitectureBlueprint,
  baselineLabel = 'Historic Baseline',
  targetLabel = 'Current Blueprint',
): BlueprintDiffReport {
  const baselineNodeMap = new Map<string, ArchNode>(
    baseline.nodes.map((n) => [n.id, n]),
  );
  const targetNodeMap = new Map<string, ArchNode>(
    target.nodes.map((n) => [n.id, n]),
  );

  const nodes: NodeDiffEntry[] = [];
  const nodesById: Record<string, NodeDiffEntry> = {};

  let addedCount = 0;
  let removedCount = 0;
  let modifiedCount = 0;
  let unchangedCount = 0;
  let replicaDelta = 0;
  let monthlyCostDeltaUsd = 0;

  // 1. Evaluate all nodes present in target (added, modified, or unchanged)
  for (const curr of target.nodes) {
    const base = baselineNodeMap.get(curr.id) ?? null;
    const currCost = roundCurrency(curr.replicas * curr.monthlyCostPerReplica);

    if (!base) {
      addedCount += 1;
      replicaDelta += curr.replicas;
      monthlyCostDeltaUsd = roundCurrency(monthlyCostDeltaUsd + currCost);

      const entry: NodeDiffEntry = {
        nodeId: curr.id,
        nodeName: curr.name,
        status: 'added',
        currentNode: curr,
        baselineNode: null,
        renderNode: curr,
        changes: [],
        summaryLabel: `+ Added · ${curr.replicas}x · ${curr.region}`,
        monthlyCostDeltaUsd: currCost,
        replicaDelta: curr.replicas,
      };
      nodes.push(entry);
      nodesById[curr.id] = entry;
      continue;
    }

    const baseCost = roundCurrency(base.replicas * base.monthlyCostPerReplica);
    const costDelta = roundCurrency(currCost - baseCost);
    const repDelta = curr.replicas - base.replicas;
    replicaDelta += repDelta;
    monthlyCostDeltaUsd = roundCurrency(monthlyCostDeltaUsd + costDelta);

    const changes = computeNodeFieldChanges(base, curr);
    if (changes.length > 0) {
      modifiedCount += 1;
      const conciseSummary = changes
        .slice(0, 2)
        .map((c) => `${c.label}: ${c.before}→${c.after}`)
        .join(' · ');

      const entry: NodeDiffEntry = {
        nodeId: curr.id,
        nodeName: curr.name,
        status: 'modified',
        currentNode: curr,
        baselineNode: base,
        renderNode: curr,
        changes,
        summaryLabel: conciseSummary,
        monthlyCostDeltaUsd: costDelta,
        replicaDelta: repDelta,
      };
      nodes.push(entry);
      nodesById[curr.id] = entry;
    } else {
      unchangedCount += 1;
      const entry: NodeDiffEntry = {
        nodeId: curr.id,
        nodeName: curr.name,
        status: 'unchanged',
        currentNode: curr,
        baselineNode: base,
        renderNode: curr,
        changes: [],
        summaryLabel: 'Unchanged',
        monthlyCostDeltaUsd: 0,
        replicaDelta: 0,
      };
      nodes.push(entry);
      nodesById[curr.id] = entry;
    }
  }

  // 2. Evaluate nodes present in baseline that were deleted in target (removed)
  for (const base of baseline.nodes) {
    if (targetNodeMap.has(base.id)) continue;
    removedCount += 1;
    const baseCost = roundCurrency(base.replicas * base.monthlyCostPerReplica);
    replicaDelta -= base.replicas;
    monthlyCostDeltaUsd = roundCurrency(monthlyCostDeltaUsd - baseCost);

    const entry: NodeDiffEntry = {
      nodeId: base.id,
      nodeName: base.name,
      status: 'removed',
      currentNode: null,
      baselineNode: base,
      renderNode: base,
      changes: [],
      summaryLabel: `- Removed · was ${base.replicas}x in ${base.region}`,
      monthlyCostDeltaUsd: -baseCost,
      replicaDelta: -base.replicas,
    };
    nodes.push(entry);
    nodesById[base.id] = entry;
  }

  // 3. Evaluate edges by (source -> target) pair
  const edgeKey = (e: ArchEdge) => `${e.source}::${e.target}`;
  const baseEdgesByPair = new Map<string, ArchEdge>(
    baseline.edges.map((e) => [edgeKey(e), e]),
  );
  const targetEdgesByPair = new Map<string, ArchEdge>(
    target.edges.map((e) => [edgeKey(e), e]),
  );

  const edges: EdgeDiffEntry[] = [];
  let addedEdgesCount = 0;
  let removedEdgesCount = 0;
  let modifiedEdgesCount = 0;

  for (const currEdge of target.edges) {
    const k = edgeKey(currEdge);
    const baseEdge = baseEdgesByPair.get(k);
    if (!baseEdge) {
      addedEdgesCount += 1;
      edges.push({
        key: k,
        edgeId: currEdge.id,
        source: currEdge.source,
        target: currEdge.target,
        status: 'added',
        renderEdge: currEdge,
        afterProtocol: currEdge.protocol,
      });
    } else if (baseEdge.protocol !== currEdge.protocol || baseEdge.sync !== currEdge.sync) {
      modifiedEdgesCount += 1;
      edges.push({
        key: k,
        edgeId: currEdge.id,
        source: currEdge.source,
        target: currEdge.target,
        status: 'modified',
        renderEdge: currEdge,
        beforeProtocol: baseEdge.protocol,
        afterProtocol: currEdge.protocol,
      });
    } else {
      edges.push({
        key: k,
        edgeId: currEdge.id,
        source: currEdge.source,
        target: currEdge.target,
        status: 'unchanged',
        renderEdge: currEdge,
      });
    }
  }

  for (const baseEdge of baseline.edges) {
    const k = edgeKey(baseEdge);
    if (targetEdgesByPair.has(k)) continue;
    removedEdgesCount += 1;
    edges.push({
      key: k,
      edgeId: baseEdge.id,
      source: baseEdge.source,
      target: baseEdge.target,
      status: 'removed',
      renderEdge: baseEdge,
      beforeProtocol: baseEdge.protocol,
    });
  }

  const hasDifferences =
    addedCount > 0 ||
    removedCount > 0 ||
    modifiedCount > 0 ||
    addedEdgesCount > 0 ||
    removedEdgesCount > 0 ||
    modifiedEdgesCount > 0;

  return {
    baselineName: baselineLabel,
    targetName: targetLabel,
    hasDifferences,
    addedCount,
    removedCount,
    modifiedCount,
    unchangedCount,
    addedEdgesCount,
    removedEdgesCount,
    modifiedEdgesCount,
    replicaDelta,
    monthlyCostDeltaUsd,
    nodes,
    nodesById,
    edges,
  };
}

/**
 * Reconstructs a historic version of a blueprint at an earlier deployment `cutoffTimestampMs`
 * using each node's `created_at` and `last_updated` metadata:
 * - Nodes provisioned after `cutoffTimestampMs` are excluded (so they appear as `added` in current).
 * - Nodes provisioned by `cutoffTimestampMs` whose `last_updated > cutoffTimestampMs` represent pre-update state
 *   (prior replica scale before their latest update), allowing meaningful historic diffs out of the box.
 */
export function reconstructHistoricBlueprintAtCutoff(
  blueprint: ArchitectureBlueprint,
  cutoffTimestampMs: number,
): ArchitectureBlueprint {
  const retainedNodes: ArchNode[] = [];
  const retainedIds = new Set<string>();

  blueprint.nodes.forEach((node, idx) => {
    const ts = resolveNodeTimestamps(node, idx);
    if (ts.createdAtMs > cutoffTimestampMs) {
      return;
    }
    retainedIds.add(node.id);

    if (ts.lastUpdatedMs > cutoffTimestampMs && ts.lastUpdatedMs > ts.createdAtMs) {
      // Pre-update baseline had initial provisioning replica count (1 step lower if scaled > 1)
      const historicReplicas = Math.max(1, node.replicas - 1);
      retainedNodes.push({
        ...structuredClone(node),
        replicas: historicReplicas,
        last_updated: ts.createdAtIso,
      });
    } else {
      retainedNodes.push(structuredClone(node));
    }
  });

  const retainedEdges = blueprint.edges
    .filter((e) => retainedIds.has(e.source) && retainedIds.has(e.target))
    .map((e) => ({ ...e }));

  return {
    ...blueprint,
    nodes: retainedNodes,
    edges: retainedEdges,
  };
}

/**
 * Builds an ordered list of comparable blueprint versions combining:
 * 1. User-saved checkpoints
 * 2. Live Undo/Redo session history states (`past` stack, oldest to newest)
 * 3. Historic Deployment Timeline milestones reconstructed from `created_at` / `last_updated`
 */
export function buildComparableVersions(
  currentBlueprint: ArchitectureBlueprint,
  pastHistory: BlueprintHistoryEntry[],
  savedCheckpoints: BlueprintVersionSnapshot[] = [],
): BlueprintVersionSnapshot[] {
  const snapshots: BlueprintVersionSnapshot[] = [];

  for (const cp of savedCheckpoints) {
    snapshots.push(cp);
  }

  pastHistory.forEach((entry, idx) => {
    snapshots.push({
      id: `history-${idx}-${entry.timestamp}`,
      label: `Rev #${idx + 1}: ${entry.label}`,
      category: 'history',
      timestampMs: entry.timestamp,
      blueprint: entry.blueprint,
    });
  });

  const timeline = evaluateDeploymentTimeline(currentBlueprint);
  if (timeline.milestones.length >= 2) {
    const midIdx = Math.max(0, Math.floor(timeline.milestones.length * 0.55) - 1);
    const earlyIdx = 0;
    const midPoint = timeline.milestones[midIdx];
    const earlyPoint = timeline.milestones[earlyIdx];

    if (midPoint && midPoint.timestampMs < timeline.maxTimestampMs) {
      snapshots.push({
        id: `timeline-mid-${midPoint.timestampMs}`,
        label: `Historic Milestone (${formatShortTimelineDate(midPoint.timestampMs)} · ${midPoint.activeNodeCount} nodes)`,
        category: 'timeline',
        timestampMs: midPoint.timestampMs,
        blueprint: reconstructHistoricBlueprintAtCutoff(currentBlueprint, midPoint.timestampMs),
      });
    }

    if (
      earlyPoint &&
      earlyPoint.timestampMs < (midPoint?.timestampMs ?? timeline.maxTimestampMs)
    ) {
      snapshots.push({
        id: `timeline-init-${earlyPoint.timestampMs}`,
        label: `Initial Provisioning (${formatShortTimelineDate(earlyPoint.timestampMs)} · ${earlyPoint.activeNodeCount} nodes)`,
        category: 'timeline',
        timestampMs: earlyPoint.timestampMs,
        blueprint: reconstructHistoricBlueprintAtCutoff(currentBlueprint, earlyPoint.timestampMs),
      });
    }
  }

  return snapshots;
}
