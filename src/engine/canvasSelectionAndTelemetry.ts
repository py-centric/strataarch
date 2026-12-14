import {
  ArchitectureBlueprint,
  ArchNode,
  BulkInventoryPatch,
  NodeTelemetryMetrics,
  PerformanceReport,
  TraceSpan,
} from '../types/architecture';
import { CANVAS_NODE_HEIGHT, CANVAS_NODE_WIDTH, Point2D } from './canvasGeometry';

export interface SelectionBoxRect {
  x: number;
  y: number;
  width: number;
  height: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
}

export interface CanvasBulkNodePatch extends BulkInventoryPatch {
  cpuCores?: number;
  memoryGb?: number;
  metadataTag?: {
    key: string;
    value: string;
  } | null;
}

export type NodeTelemetryStatusLevel = 'healthy' | 'degraded' | 'critical';

export interface NodeTelemetryBadgeModel {
  nodeId: string;
  level: NodeTelemetryStatusLevel;
  label: 'Healthy' | 'Degraded' | 'Critical';
  utilizationPct: number;
  p99Ms: number;
  errorRate: number;
  summary: string;
}

export interface BlueprintTelemetryBadgesSummary {
  badgesByNodeId: Record<string, NodeTelemetryBadgeModel>;
  healthyCount: number;
  degradedCount: number;
  criticalCount: number;
}

/**
 * Normalizes two arbitrary world-space corners into a non-negative axis-aligned SelectionBoxRect.
 */
export function normalizeSelectionBox(start: Point2D, current: Point2D): SelectionBoxRect {
  const minX = Math.min(start.x, current.x);
  const minY = Math.min(start.y, current.y);
  const maxX = Math.max(start.x, current.x);
  const maxY = Math.max(start.y, current.y);
  return {
    x: Math.round(minX),
    y: Math.round(minY),
    width: Math.round(maxX - minX),
    height: Math.round(maxY - minY),
    minX,
    minY,
    maxX,
    maxY,
  };
}

/**
 * Finds all diagram nodes overlapping (or contained inside) a world-space selection rectangle.
 * Defaults to `intersect` mode so sweeping across any part of a node selects it smoothly.
 */
export function findNodesInSelectionBox(
  nodes: readonly Pick<ArchNode, 'id' | 'x' | 'y'>[],
  box: SelectionBoxRect,
  nodeWidth: number = CANVAS_NODE_WIDTH,
  nodeHeight: number = CANVAS_NODE_HEIGHT,
  mode: 'intersect' | 'contain' = 'intersect',
): string[] {
  if (box.width < 2 && box.height < 2) return [];

  const matched: string[] = [];
  for (const node of nodes) {
    const nx1 = node.x;
    const ny1 = node.y;
    const nx2 = node.x + nodeWidth;
    const ny2 = node.y + nodeHeight;

    if (mode === 'contain') {
      if (nx1 >= box.minX && nx2 <= box.maxX && ny1 >= box.minY && ny2 <= box.maxY) {
        matched.push(node.id);
      }
    } else {
      const overlapsX = nx1 <= box.maxX && nx2 >= box.minX;
      const overlapsY = ny1 <= box.maxY && ny2 >= box.minY;
      if (overlapsX && overlapsY) {
        matched.push(node.id);
      }
    }
  }
  return matched;
}

/**
 * Merges incoming marquee-selected node IDs with existing selection when Shift/Ctrl/Meta is held.
 */
export function mergeSelectionIds(
  existingIds: readonly string[],
  incomingIds: readonly string[],
  additive: boolean,
): string[] {
  if (!additive) {
    return Array.from(new Set(incomingIds));
  }
  const combined = new Set<string>(existingIds);
  for (const id of incomingIds) {
    combined.add(id);
  }
  return Array.from(combined);
}

/**
 * Toggles a single node ID inside a multi-selection array (Shift/Cmd-click).
 */
export function toggleNodeInSelection(
  existingIds: readonly string[],
  nodeId: string,
): string[] {
  if (existingIds.includes(nodeId)) {
    return existingIds.filter((id) => id !== nodeId);
  }
  return [...existingIds, nodeId];
}

/**
 * Computes the padded world-space bounding box enclosing 2+ selected nodes.
 */
export function computeGroupSelectionBounds(
  nodes: readonly Pick<ArchNode, 'id' | 'x' | 'y'>[],
  selectedIds: readonly string[],
  nodeWidth: number = CANVAS_NODE_WIDTH,
  nodeHeight: number = CANVAS_NODE_HEIGHT,
  padding: number = 14,
): SelectionBoxRect | null {
  if (selectedIds.length < 2) return null;
  const idSet = new Set(selectedIds);
  const picked = nodes.filter((n) => idSet.has(n.id));
  if (picked.length < 2) return null;

  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const n of picked) {
    if (n.x < minX) minX = n.x;
    if (n.y < minY) minY = n.y;
    if (n.x + nodeWidth > maxX) maxX = n.x + nodeWidth;
    if (n.y + nodeHeight > maxY) maxY = n.y + nodeHeight;
  }

  const x1 = minX - padding;
  const y1 = minY - padding;
  const x2 = maxX + padding;
  const y2 = maxY + padding;

  return {
    x: Math.round(x1),
    y: Math.round(y1),
    width: Math.round(x2 - x1),
    height: Math.round(y2 - y1),
    minX: x1,
    minY: y1,
    maxX: x2,
    maxY: y2,
  };
}

/**
 * Computes simultaneous translated coordinates for all selected nodes when dragging any member
 * of the selection group, preserving exact relative offsets between selected components.
 */
export function computeGroupMovePositions(
  initialPositionsById: ReadonlyMap<string, Point2D>,
  selectedIds: readonly string[],
  anchorNodeId: string,
  snappedAnchorX: number,
  snappedAnchorY: number,
): Array<{ id: string; x: number; y: number }> {
  const anchorStart = initialPositionsById.get(anchorNodeId);
  if (!anchorStart) {
    return [
      {
        id: anchorNodeId,
        x: Math.round(snappedAnchorX),
        y: Math.round(snappedAnchorY),
      },
    ];
  }

  const dx = Math.round(snappedAnchorX) - anchorStart.x;
  const dy = Math.round(snappedAnchorY) - anchorStart.y;

  const updates: Array<{ id: string; x: number; y: number }> = [];
  for (const id of selectedIds) {
    const start = initialPositionsById.get(id);
    if (!start) continue;
    updates.push({
      id,
      x: Math.round(start.x + dx),
      y: Math.round(start.y + dy),
    });
  }
  return updates;
}

/**
 * Applies simultaneous bulk configuration updates across all selected nodes on the 2D canvas.
 */
export function applyCanvasBulkNodePatch(
  blueprint: ArchitectureBlueprint,
  targetNodeIds: readonly string[],
  patch: CanvasBulkNodePatch,
): ArchitectureBlueprint {
  const idSet = new Set(targetNodeIds);
  if (idSet.size === 0) return blueprint;

  const trimmedRegion = patch.region !== undefined ? patch.region.trim() : undefined;
  const tagKey = patch.metadataTag?.key?.trim() ?? '';
  const tagValue = patch.metadataTag?.value?.trim() ?? '';

  const nextNodes = blueprint.nodes.map((node) => {
    if (!idSet.has(node.id)) return node;

    const nextTags =
      tagKey.length > 0
        ? { ...(node.metadataTags ?? {}), [tagKey]: tagValue }
        : node.metadataTags
          ? { ...node.metadataTags }
          : undefined;

    return {
      ...node,
      replicas:
        patch.replicas !== undefined
          ? Math.max(1, Math.min(64, Math.round(patch.replicas)))
          : node.replicas,
      tier: patch.tier !== undefined ? patch.tier : node.tier,
      region: trimmedRegion && trimmedRegion.length > 0 ? trimmedRegion : node.region,
      environmentStage:
        patch.environmentStage !== undefined ? patch.environmentStage : node.environmentStage,
      cpuCores:
        patch.cpuCores !== undefined
          ? Math.max(1, Math.min(128, Math.round(patch.cpuCores)))
          : node.cpuCores,
      memoryGb:
        patch.memoryGb !== undefined
          ? Math.max(1, Math.min(1024, Math.round(patch.memoryGb)))
          : node.memoryGb,
      metadataTags: nextTags,
    };
  });

  return {
    ...blueprint,
    nodes: nextNodes,
  };
}

/**
 * Dynamically classifies a single node's telemetry health status ('Healthy' | 'Degraded' | 'Critical')
 * from live throughput saturation, P99 tail latency, error rate, and active trace span status.
 */
export function evaluateNodeTelemetryBadge(
  metric: NodeTelemetryMetrics,
  traceSpan?: Pick<TraceSpan, 'status'> | null,
): NodeTelemetryBadgeModel {
  const utilizationPct = Math.round(metric.utilization * 100);

  const isCritical =
    metric.status === 'bottleneck' ||
    metric.utilization >= 0.85 ||
    metric.errorRate >= 3.0 ||
    metric.p99Ms >= 95 ||
    traceSpan?.status === 'critical';

  const isDegraded =
    !isCritical &&
    (metric.status === 'elevated' ||
      metric.utilization >= 0.62 ||
      metric.errorRate >= 0.5 ||
      metric.p99Ms >= 50 ||
      traceSpan?.status === 'degraded');

  const level: NodeTelemetryStatusLevel = isCritical
    ? 'critical'
    : isDegraded
      ? 'degraded'
      : 'healthy';

  const label: NodeTelemetryBadgeModel['label'] =
    level === 'critical' ? 'Critical' : level === 'degraded' ? 'Degraded' : 'Healthy';

  const errPart = metric.errorRate >= 0.1 ? ` · ${metric.errorRate}% err` : '';
  const summary = `${label} · P99 ${metric.p99Ms}ms · ${utilizationPct}% load (${metric.incomingRps}/${metric.capacityRps} RPS)${errPart}`;

  return {
    nodeId: metric.nodeId,
    level,
    label,
    utilizationPct,
    p99Ms: metric.p99Ms,
    errorRate: metric.errorRate,
    summary,
  };
}

/**
 * Evaluates telemetry status badges across all nodes in a PerformanceReport.
 */
export function evaluateBlueprintTelemetryBadges(
  perfReport: PerformanceReport,
): BlueprintTelemetryBadgesSummary {
  const spanByNodeId = new Map<string, TraceSpan>();
  for (const span of perfReport.traceSpans) {
    const prev = spanByNodeId.get(span.nodeId);
    if (!prev || span.status === 'critical' || (span.status === 'degraded' && prev.status === 'ok')) {
      spanByNodeId.set(span.nodeId, span);
    }
  }

  const badgesByNodeId: Record<string, NodeTelemetryBadgeModel> = {};
  let healthyCount = 0;
  let degradedCount = 0;
  let criticalCount = 0;

  for (const metric of perfReport.nodeMetrics) {
    const badge = evaluateNodeTelemetryBadge(metric, spanByNodeId.get(metric.nodeId));
    badgesByNodeId[metric.nodeId] = badge;
    if (badge.level === 'critical') criticalCount += 1;
    else if (badge.level === 'degraded') degradedCount += 1;
    else healthyCount += 1;
  }

  return {
    badgesByNodeId,
    healthyCount,
    degradedCount,
    criticalCount,
  };
}
