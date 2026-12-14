import {
  ArchitectureBlueprint,
  ArchNode,
  ComponentCatalogItem,
  EdgeProtocol,
  NodeCategory,
} from '../types/architecture';
import { BlueprintVersionSnapshot } from './blueprintDiff';
import { CANVAS_NODE_HEIGHT, CANVAS_NODE_WIDTH, Point2D, snapToGrid } from './canvasGeometry';
import { COMPONENT_CATALOG, PROVIDER_META } from './catalogAndTemplates';

export interface SuggestedNeighborLink {
  neighborNodeId: string;
  neighborNodeName: string;
  direction: 'from-neighbor' | 'to-neighbor';
  protocol: EdgeProtocol;
}

export interface CanvasResourceSuggestion {
  catalogItem: ComponentCatalogItem;
  reason: string;
  score: number;
  placementX: number;
  placementY: number;
  suggestedLink: SuggestedNeighborLink | null;
}

export interface CanvasSuggestionContext {
  worldPoint: Point2D;
  neighborNodes: Array<{
    node: ArchNode;
    distancePx: number;
  }>;
  contextSummary: string;
  suggestions: CanvasResourceSuggestion[];
}

const COMPLEMENTARY_RULES: Record<
  NodeCategory,
  Array<{
    targetCategory: NodeCategory;
    weight: number;
    direction: 'from-neighbor' | 'to-neighbor';
    protocol: EdgeProtocol;
    reasonTemplate: (neighborName: string) => string;
  }>
> = {
  ingress: [
    {
      targetCategory: 'compute',
      weight: 48,
      direction: 'from-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Upstream traffic target behind ${n}`,
    },
    {
      targetCategory: 'security',
      weight: 34,
      direction: 'from-neighbor',
      protocol: 'WireGuard',
      reasonTemplate: (n) => `Zero-trust edge mesh boundary for ${n}`,
    },
    {
      targetCategory: 'observability',
      weight: 24,
      direction: 'from-neighbor',
      protocol: 'OTLP',
      reasonTemplate: (n) => `Edge request tracing from ${n}`,
    },
  ],
  compute: [
    {
      targetCategory: 'database',
      weight: 48,
      direction: 'from-neighbor',
      protocol: 'SQL/TLS',
      reasonTemplate: (n) => `Transactional state store for ${n}`,
    },
    {
      targetCategory: 'messaging',
      weight: 42,
      direction: 'from-neighbor',
      protocol: 'EventStream',
      reasonTemplate: (n) => `Async event bus decoupling ${n}`,
    },
    {
      targetCategory: 'observability',
      weight: 32,
      direction: 'from-neighbor',
      protocol: 'OTLP',
      reasonTemplate: (n) => `Metrics & trace collector for ${n}`,
    },
    {
      targetCategory: 'storage',
      weight: 28,
      direction: 'from-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Durable object archive for ${n}`,
    },
    {
      targetCategory: 'ingress',
      weight: 22,
      direction: 'to-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Public ingress router fronting ${n}`,
    },
  ],
  messaging: [
    {
      targetCategory: 'compute',
      weight: 48,
      direction: 'from-neighbor',
      protocol: 'EventStream',
      reasonTemplate: (n) => `Stream consumer worker subscribed to ${n}`,
    },
    {
      targetCategory: 'storage',
      weight: 36,
      direction: 'from-neighbor',
      protocol: 'EventStream',
      reasonTemplate: (n) => `Immutable event archive sink for ${n}`,
    },
    {
      targetCategory: 'database',
      weight: 32,
      direction: 'from-neighbor',
      protocol: 'SQL/TLS',
      reasonTemplate: (n) => `Materialized read projection from ${n}`,
    },
  ],
  database: [
    {
      targetCategory: 'compute',
      weight: 46,
      direction: 'to-neighbor',
      protocol: 'SQL/TLS',
      reasonTemplate: (n) => `Domain service reading/writing ${n}`,
    },
    {
      targetCategory: 'storage',
      weight: 32,
      direction: 'from-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Backup & snapshot archive for ${n}`,
    },
    {
      targetCategory: 'observability',
      weight: 28,
      direction: 'from-neighbor',
      protocol: 'OTLP',
      reasonTemplate: (n) => `Query latency telemetry for ${n}`,
    },
  ],
  storage: [
    {
      targetCategory: 'compute',
      weight: 46,
      direction: 'to-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Processing worker reading/writing ${n}`,
    },
    {
      targetCategory: 'messaging',
      weight: 34,
      direction: 'to-neighbor',
      protocol: 'EventStream',
      reasonTemplate: (n) => `Ingestion pipeline feeding ${n}`,
    },
    {
      targetCategory: 'security',
      weight: 26,
      direction: 'to-neighbor',
      protocol: 'WireGuard',
      reasonTemplate: (n) => `Encrypted interconnect tunnel to ${n}`,
    },
  ],
  security: [
    {
      targetCategory: 'compute',
      weight: 44,
      direction: 'from-neighbor',
      protocol: 'WireGuard',
      reasonTemplate: (n) => `Protected workload behind ${n}`,
    },
    {
      targetCategory: 'database',
      weight: 34,
      direction: 'from-neighbor',
      protocol: 'SQL/TLS',
      reasonTemplate: (n) => `Isolated data vault bridged via ${n}`,
    },
    {
      targetCategory: 'ingress',
      weight: 28,
      direction: 'to-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Edge gateway routing into ${n}`,
    },
  ],
  observability: [
    {
      targetCategory: 'compute',
      weight: 44,
      direction: 'to-neighbor',
      protocol: 'OTLP',
      reasonTemplate: (n) => `Instrumented microservice exporting to ${n}`,
    },
    {
      targetCategory: 'storage',
      weight: 34,
      direction: 'from-neighbor',
      protocol: 'HTTP/2',
      reasonTemplate: (n) => `Long-term trace retention store for ${n}`,
    },
    {
      targetCategory: 'messaging',
      weight: 30,
      direction: 'to-neighbor',
      protocol: 'EventStream',
      reasonTemplate: (n) => `Telemetry stream buffer into ${n}`,
    },
  ],
};

function resolveNonOverlappingPlacement(
  targetWorld: Point2D,
  existingNodes: ArchNode[],
): { x: number; y: number } {
  const baseX = snapToGrid(targetWorld.x - CANVAS_NODE_WIDTH / 2, true);
  const baseY = snapToGrid(targetWorld.y - CANVAS_NODE_HEIGHT / 2, true);

  const offsets: Array<[number, number]> = [
    [0, 0],
    [0, 112],
    [0, -112],
    [240, 0],
    [-240, 0],
    [240, 112],
    [-240, 112],
  ];

  for (const [dx, dy] of offsets) {
    const cx = baseX + dx;
    const cy = baseY + dy;
    const collides = existingNodes.some(
      (n) =>
        Math.abs(n.x - cx) < CANVAS_NODE_WIDTH - 16 &&
        Math.abs(n.y - cy) < CANVAS_NODE_HEIGHT - 12,
    );
    if (!collides) {
      return { x: cx, y: cy };
    }
  }

  return { x: baseX, y: baseY };
}

/**
 * Computes context-aware component suggestions for an empty canvas click
 * based on the categories, cloud providers, and proximity of neighboring nodes.
 */
export function computeCanvasSuggestedResources(
  blueprint: ArchitectureBlueprint,
  clickWorldPoint: Point2D,
  catalog: readonly ComponentCatalogItem[] = COMPONENT_CATALOG,
  maxSuggestions = 4,
): CanvasSuggestionContext {
  const placement = resolveNonOverlappingPlacement(clickWorldPoint, blueprint.nodes);

  if (blueprint.nodes.length === 0) {
    const starterKeys = ['aws-alb', 'aws-eks-rust', 'aws-aurora', 'hybrid-otel'];
    const starterItems = starterKeys
      .map((k) => catalog.find((c) => c.key === k))
      .filter((c): c is ComponentCatalogItem => Boolean(c));
    const fallback = starterItems.length > 0 ? starterItems : catalog.slice(0, maxSuggestions);

    return {
      worldPoint: clickWorldPoint,
      neighborNodes: [],
      contextSummary: 'Empty canvas - recommended starter tiers',
      suggestions: fallback.slice(0, maxSuggestions).map((item, idx) => ({
        catalogItem: item,
        reason: `Starter tier ${item.tier} ${item.category} component (${PROVIDER_META[item.provider].shortLabel})`,
        score: 100 - idx * 10,
        placementX: placement.x,
        placementY: placement.y,
        suggestedLink: null,
      })),
    };
  }

  const withDistances = blueprint.nodes
    .map((node) => {
      const cx = node.x + CANVAS_NODE_WIDTH / 2;
      const cy = node.y + CANVAS_NODE_HEIGHT / 2;
      const distancePx = Math.round(Math.hypot(clickWorldPoint.x - cx, clickWorldPoint.y - cy));
      return { node, distancePx };
    })
    .sort((a, b) => a.distancePx - b.distancePx);

  const withinRadius = withDistances.filter((entry) => entry.distancePx <= 680);
  const neighborNodes = (withinRadius.length > 0 ? withinRadius : withDistances).slice(0, 3);
  const primaryNeighbor = neighborNodes[0].node;

  const existingServiceTypes = new Set(blueprint.nodes.map((n) => n.serviceType));

  const scored: CanvasResourceSuggestion[] = catalog.map((item) => {
    let score = 0;
    let bestReason = `Complements nearby ${PROVIDER_META[primaryNeighbor.provider].shortLabel} topology`;
    let bestLink: SuggestedNeighborLink | null = null;
    let bestRuleWeight = -1;

    neighborNodes.forEach(({ node, distancePx }, idx) => {
      const proximityFactor = idx === 0 ? 1 : idx === 1 ? 0.65 : 0.4;
      const rules = COMPLEMENTARY_RULES[node.category] ?? [];
      const matchingRule = rules.find((r) => r.targetCategory === item.category);

      if (matchingRule) {
        const weighted = matchingRule.weight * proximityFactor;
        score += weighted;
        if (weighted > bestRuleWeight) {
          bestRuleWeight = weighted;
          bestReason = matchingRule.reasonTemplate(node.name);
          bestLink = {
            neighborNodeId: node.id,
            neighborNodeName: node.name,
            direction: matchingRule.direction,
            protocol:
              item.runtime === 'rust' || item.runtime === 'go'
                ? matchingRule.protocol === 'HTTP/2' && node.category !== 'ingress'
                  ? 'gRPC'
                  : matchingRule.protocol
                : matchingRule.protocol,
          };
        }
      }

      if (item.provider === node.provider) {
        score += Math.round(28 * proximityFactor);
      } else if (item.provider === 'hybrid') {
        score += Math.round(14 * proximityFactor);
      }

      // Slight boost if placed right next to an expected tier progression
      const expectedTierDelta = Math.abs(item.tier - node.tier);
      if (expectedTierDelta === 1 && distancePx < 520) {
        score += 8;
      }
    });

    // Prefer introducing service types not yet duplicated on the canvas
    if (existingServiceTypes.has(item.serviceType)) {
      score -= 18;
    }

    if (!bestLink) {
      bestLink = {
        neighborNodeId: primaryNeighbor.id,
        neighborNodeName: primaryNeighbor.name,
        direction: item.tier >= primaryNeighbor.tier ? 'from-neighbor' : 'to-neighbor',
        protocol: item.category === 'database' ? 'SQL/TLS' : 'gRPC',
      };
    }

    return {
      catalogItem: item,
      reason: bestReason,
      score: Math.round(score * 10) / 10,
      placementX: placement.x,
      placementY: placement.y,
      suggestedLink: bestLink,
    };
  });

  scored.sort((a, b) => b.score - a.score || a.catalogItem.tier - b.catalogItem.tier);

  // Pick top suggestions while keeping category diversity (at most 2 of the exact same category)
  const selected: CanvasResourceSuggestion[] = [];
  const categoryCounts = new Map<NodeCategory, number>();
  for (const candidate of scored) {
    if (selected.length >= maxSuggestions) break;
    const count = categoryCounts.get(candidate.catalogItem.category) ?? 0;
    if (count >= 2) continue;
    categoryCounts.set(candidate.catalogItem.category, count + 1);
    selected.push(candidate);
  }

  const neighborLabelList = neighborNodes
    .slice(0, 2)
    .map((n) => `${n.node.name} (${n.node.category})`)
    .join(', ');

  return {
    worldPoint: clickWorldPoint,
    neighborNodes,
    contextSummary: `Based on nearby ${neighborLabelList}`,
    suggestions: selected,
  };
}

/**
 * Clamps a floating popover's top-left container-relative coordinates so it
 * stays fully visible within the Canvas2DEditor viewport bounds.
 */
export function clampPopoverScreenPosition(
  anchorX: number,
  anchorY: number,
  viewportWidth: number,
  viewportHeight: number,
  popoverWidth = 328,
  popoverHeight = 310,
  margin = 12,
): { left: number; top: number } {
  const safeW = Math.max(popoverWidth + margin * 2, viewportWidth);
  const safeH = Math.max(popoverHeight + margin * 2, viewportHeight);
  const left = Math.max(
    margin,
    Math.min(Math.round(anchorX + 10), safeW - popoverWidth - margin),
  );
  const top = Math.max(
    margin,
    Math.min(Math.round(anchorY + 10), safeH - popoverHeight - margin),
  );
  return { left, top };
}

/**
 * Pure helper for the floating 'Quick Snapshot' button on Canvas2DEditor:
 * captures an immutable checkpoint snapshot of the current blueprint without
 * opening any export dialog or mutating the active blueprint.
 */
export function createQuickCheckpointSnapshot(
  blueprint: ArchitectureBlueprint,
  existingCheckpoints: readonly BlueprintVersionSnapshot[],
  nowMs = Date.now(),
): {
  snapshot: BlueprintVersionSnapshot;
  nextCheckpoints: BlueprintVersionSnapshot[];
  checkpointNumber: number;
} {
  const checkpointNumber = existingCheckpoints.length + 1;
  const timeLabel = new Date(nowMs).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
  });
  const snapshot: BlueprintVersionSnapshot = {
    id: `checkpoint-${nowMs}-${checkpointNumber}`,
    label: `Snapshot #${checkpointNumber} (${timeLabel} · ${blueprint.nodes.length} nodes)`,
    category: 'checkpoint',
    timestampMs: nowMs,
    blueprint: structuredClone(blueprint),
  };

  return {
    snapshot,
    nextCheckpoints: [snapshot, ...existingCheckpoints],
    checkpointNumber,
  };
}
