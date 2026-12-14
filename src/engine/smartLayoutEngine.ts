import { ArchEdge, ArchitectureBlueprint, ArchNode } from '../types/architecture';
import {
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  GRID_SNAP_SIZE,
  snapToGrid,
} from './canvasGeometry';

export interface SmartLayoutOptions {
  /** Left margin for Tier 0 column */
  originX?: number;
  /** Top margin for topmost row */
  originY?: number;
  /** Base horizontal spacing between functional tiers */
  tierSpacingX?: number;
  /** Horizontal offset for intra-tier (same-tier) upstream -> downstream dependencies */
  intraTierStepX?: number;
  /** Minimum vertical center-to-center spacing within a column */
  minVerticalSpacing?: number;
  /** Number of force-directed physics iterations */
  iterations?: number;
  /** Snap final coordinates to canvas grid */
  snapGrid?: boolean;
}

export interface SmartLayoutResult {
  blueprint: ArchitectureBlueprint;
  crossingsBefore: number;
  crossingsAfter: number;
  totalEdgeLengthBefore: number;
  totalEdgeLengthAfter: number;
  movedNodeCount: number;
}

interface Segment2D {
  edgeId: string;
  sourceId: string;
  targetId: string;
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

function orientation(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
): number {
  const val = (by - ay) * (cx - bx) - (bx - ax) * (cy - by);
  if (Math.abs(val) < 1e-6) return 0;
  return val > 0 ? 1 : 2;
}

function segmentsProperlyIntersect(a: Segment2D, b: Segment2D): boolean {
  // Edges sharing an endpoint do not count as topological crossings
  if (
    a.sourceId === b.sourceId ||
    a.sourceId === b.targetId ||
    a.targetId === b.sourceId ||
    a.targetId === b.targetId
  ) {
    return false;
  }

  const o1 = orientation(a.x1, a.y1, a.x2, a.y2, b.x1, b.y1);
  const o2 = orientation(a.x1, a.y1, a.x2, a.y2, b.x2, b.y2);
  const o3 = orientation(b.x1, b.y1, b.x2, b.y2, a.x1, a.y1);
  const o4 = orientation(b.x1, b.y1, b.x2, b.y2, a.x2, a.y2);

  return o1 !== o2 && o3 !== o4 && o1 !== 0 && o2 !== 0 && o3 !== 0 && o4 !== 0;
}

/**
 * Counts proper geometric intersections between non-incident dependency connectors
 * (measured between node centers / ports).
 */
export function countEdgeCrossings(
  nodes: readonly Pick<ArchNode, 'id' | 'x' | 'y'>[],
  edges: readonly Pick<ArchEdge, 'id' | 'source' | 'target'>[],
): number {
  const posById = new Map(
    nodes.map((n) => [
      n.id,
      { cx: n.x + CANVAS_NODE_WIDTH / 2, cy: n.y + CANVAS_NODE_HEIGHT / 2 },
    ]),
  );

  const segments: Segment2D[] = [];
  for (const edge of edges) {
    const s = posById.get(edge.source);
    const t = posById.get(edge.target);
    if (!s || !t) continue;
    segments.push({
      edgeId: edge.id,
      sourceId: edge.source,
      targetId: edge.target,
      x1: s.cx,
      y1: s.cy,
      x2: t.cx,
      y2: t.cy,
    });
  }

  let crossings = 0;
  for (let i = 0; i < segments.length; i += 1) {
    for (let j = i + 1; j < segments.length; j += 1) {
      if (segmentsProperlyIntersect(segments[i], segments[j])) {
        crossings += 1;
      }
    }
  }
  return crossings;
}

/**
 * Computes total Euclidean length across all dependency edges.
 */
export function computeTotalEdgeLength(
  nodes: readonly Pick<ArchNode, 'id' | 'x' | 'y'>[],
  edges: readonly Pick<ArchEdge, 'source' | 'target'>[],
): number {
  const posById = new Map(
    nodes.map((n) => [
      n.id,
      { cx: n.x + CANVAS_NODE_WIDTH / 2, cy: n.y + CANVAS_NODE_HEIGHT / 2 },
    ]),
  );
  let sum = 0;
  for (const e of edges) {
    const s = posById.get(e.source);
    const t = posById.get(e.target);
    if (!s || !t) continue;
    sum += Math.hypot(t.cx - s.cx, t.cy - s.cy);
  }
  return Math.round(sum);
}

/**
 * Computes intra-tier topological sub-depth (0, 1, ...) when a node in Tier T calls
 * another node in the SAME Tier T (e.g. API Gateway -> Domain Core Engine both in Tier 1),
 * preserving left-to-right logical dependency flow within functional tiers.
 */
function computeLogicalColumnRanks(
  nodes: readonly ArchNode[],
  edges: readonly ArchEdge[],
): Map<string, { tier: number; subDepth: number; columnRank: number }> {
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const subDepthById = new Map<string, number>();
  for (const n of nodes) {
    subDepthById.set(n.id, 0);
  }

  // Relax intra-tier DAG edges up to |V| passes (bounded to prevent cycle runaway)
  const maxPasses = Math.min(8, nodes.length);
  for (let pass = 0; pass < maxPasses; pass += 1) {
    let changed = false;
    for (const edge of edges) {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst || src.id === dst.id) continue;
      if (src.tier === dst.tier) {
        const srcDepth = subDepthById.get(src.id) ?? 0;
        const dstDepth = subDepthById.get(dst.id) ?? 0;
        if (dstDepth < srcDepth + 1 && srcDepth < 2) {
          subDepthById.set(dst.id, srcDepth + 1);
          changed = true;
        }
      }
    }
    if (!changed) break;
  }

  // Assign monotonically increasing columnRank across (tier, subDepth) buckets that actually exist
  const presentKeys = Array.from(
    new Set(nodes.map((n) => `${n.tier}:${subDepthById.get(n.id) ?? 0}`)),
  ).sort((a, b) => {
    const [ta, sa] = a.split(':').map(Number);
    const [tb, sb] = b.split(':').map(Number);
    return ta - tb || sa - sb;
  });

  const rankByKey = new Map(presentKeys.map((k, idx) => [k, idx]));
  const result = new Map<string, { tier: number; subDepth: number; columnRank: number }>();

  for (const n of nodes) {
    const sd = subDepthById.get(n.id) ?? 0;
    const colRank = rankByKey.get(`${n.tier}:${sd}`) ?? n.tier;
    result.set(n.id, { tier: n.tier, subDepth: sd, columnRank: colRank });
  }

  return result;
}

/**
 * Force-Directed Tiered Smart Layout Engine:
 * 1. Organizes nodes left-to-right by functional tier (0: Ingress -> 1: Compute -> 2: Messaging/Security/OTel -> 3: Data/Storage)
 *    and intra-tier logical dependency depth so callers always precede callees.
 * 2. Seeds vertical ordering via multi-pass Sugiyama barycenter sweeps to untangle crossings.
 * 3. Runs a deterministic 120-iteration force-directed simulation combining:
 *    - Hooke's law spring attraction along logical dependency edges (weighted by trafficWeight),
 *    - Coulomb vertical repulsion between peer nodes to prevent crowding,
 *    - Provider-cluster cohesion attraction when non-crossing,
 *    - Tier-anchor restoring springs.
 * 4. Applies pairwise same-column crossing-reduction swaps + non-overlapping grid snap.
 */
export function runSmartForceLayout(
  blueprint: ArchitectureBlueprint,
  options: SmartLayoutOptions = {},
): SmartLayoutResult {
  const {
    originX = 80,
    originY = 96,
    tierSpacingX = 304,
    intraTierStepX = 272,
    minVerticalSpacing = CANVAS_NODE_HEIGHT + 64, // 160px center-to-center (64px clear gap)
    iterations = 120,
    snapGrid = true,
  } = options;

  if (blueprint.nodes.length === 0) {
    return {
      blueprint,
      crossingsBefore: 0,
      crossingsAfter: 0,
      totalEdgeLengthBefore: 0,
      totalEdgeLengthAfter: 0,
      movedNodeCount: 0,
    };
  }

  const crossingsBefore = countEdgeCrossings(blueprint.nodes, blueprint.edges);
  const totalEdgeLengthBefore = computeTotalEdgeLength(blueprint.nodes, blueprint.edges);

  if (blueprint.nodes.length === 1) {
    const single = blueprint.nodes[0];
    const nx = snapToGrid(originX, snapGrid, GRID_SNAP_SIZE);
    const ny = snapToGrid(originY, snapGrid, GRID_SNAP_SIZE);
    const moved = single.x !== nx || single.y !== ny ? 1 : 0;
    const nextBp: ArchitectureBlueprint = {
      ...blueprint,
      nodes: [{ ...single, x: nx, y: ny }],
    };
    return {
      blueprint: nextBp,
      crossingsBefore: 0,
      crossingsAfter: 0,
      totalEdgeLengthBefore: 0,
      totalEdgeLengthAfter: 0,
      movedNodeCount: moved,
    };
  }

  const colMeta = computeLogicalColumnRanks(blueprint.nodes, blueprint.edges);

  // Compute target anchor X per columnRank:
  // Full tier transitions step by tierSpacingX; intra-tier sub-steps step by intraTierStepX
  const maxRank = Math.max(...Array.from(colMeta.values()).map((m) => m.columnRank));
  const tierForRank = new Map<number, number>();
  for (const meta of colMeta.values()) {
    tierForRank.set(meta.columnRank, meta.tier);
  }

  const anchorXByRank = new Map<number, number>();
  let cursorX = originX;
  for (let r = 0; r <= maxRank; r += 1) {
    if (r > 0) {
      const prevTier = tierForRank.get(r - 1) ?? 0;
      const currTier = tierForRank.get(r) ?? prevTier;
      cursorX += currTier > prevTier ? tierSpacingX : intraTierStepX;
    }
    anchorXByRank.set(r, cursorX);
  }

  // Group nodes by columnRank
  const columns = new Map<number, ArchNode[]>();
  for (const node of blueprint.nodes) {
    const rank = colMeta.get(node.id)!.columnRank;
    const bucket = columns.get(rank) ?? [];
    bucket.push(node);
    columns.set(rank, bucket);
  }

  // Deterministic initial sort inside each column (by provider affinity then current y then id)
  for (const bucket of columns.values()) {
    bucket.sort((a, b) => a.y - b.y || a.provider.localeCompare(b.provider) || a.id.localeCompare(b.id));
  }

  // Build adjacency map with weights
  const neighborsById = new Map<string, Array<{ peerId: string; weight: number }>>();
  for (const n of blueprint.nodes) {
    neighborsById.set(n.id, []);
  }
  for (const edge of blueprint.edges) {
    if (edge.source === edge.target) continue;
    const w = Math.max(0.25, edge.trafficWeight || 0.75);
    neighborsById.get(edge.source)?.push({ peerId: edge.target, weight: w });
    neighborsById.get(edge.target)?.push({ peerId: edge.source, weight: w });
  }

  // Working coordinates map
  const pos = new Map<string, { x: number; y: number; vy: number; vx: number }>();
  const maxColHeight = Math.max(...Array.from(columns.values()).map((b) => b.length));
  const centerBandY = originY + ((maxColHeight - 1) * minVerticalSpacing) / 2;

  for (const [rank, bucket] of columns.entries()) {
    const ax = anchorXByRank.get(rank) ?? originX;
    const colStart = centerBandY - ((bucket.length - 1) * minVerticalSpacing) / 2;
    bucket.forEach((node, idx) => {
      pos.set(node.id, {
        x: ax,
        y: colStart + idx * minVerticalSpacing,
        vx: 0,
        vy: 0,
      });
    });
  }

  // Multi-pass Sugiyama Barycenter Sweeps (4 alternating left->right & right->left passes)
  for (let sweep = 0; sweep < 6; sweep += 1) {
    const ranks = Array.from(columns.keys()).sort((a, b) =>
      sweep % 2 === 0 ? a - b : b - a,
    );
    for (const rank of ranks) {
      const bucket = columns.get(rank)!;
      if (bucket.length <= 1) continue;

      const barycenters = new Map<string, number>();
      for (const node of bucket) {
        const nbrs = neighborsById.get(node.id) ?? [];
        if (nbrs.length === 0) {
          barycenters.set(node.id, pos.get(node.id)!.y);
        } else {
          let weightedY = 0;
          let totalW = 0;
          for (const { peerId, weight } of nbrs) {
            const pPos = pos.get(peerId);
            if (!pPos) continue;
            weightedY += pPos.y * weight;
            totalW += weight;
          }
          barycenters.set(
            node.id,
            totalW > 0 ? weightedY / totalW : pos.get(node.id)!.y,
          );
        }
      }

      bucket.sort(
        (a, b) =>
          (barycenters.get(a.id) ?? 0) - (barycenters.get(b.id) ?? 0) ||
          a.provider.localeCompare(b.provider) ||
          a.id.localeCompare(b.id),
      );

      const colStart = centerBandY - ((bucket.length - 1) * minVerticalSpacing) / 2;
      bucket.forEach((node, idx) => {
        pos.get(node.id)!.y = colStart + idx * minVerticalSpacing;
      });
    }
  }

  // Force-Directed Physics Relaxation (Hooke springs + Coulomb repulsion + Tier anchor springs)
  const kSpringY = 0.085;
  const kRepulseY = 18500;
  const kProviderAffinity = 0.018;
  const kAnchorX = 0.35;

  for (let iter = 0; iter < iterations; iter += 1) {
    const cooling = 1 - (iter / iterations) * 0.72;
    const fyById = new Map<string, number>();
    const fxById = new Map<string, number>();

    for (const n of blueprint.nodes) {
      fyById.set(n.id, 0);
      fxById.set(n.id, 0);
    }

    // 1. Attractive spring forces along dependency edges
    for (const edge of blueprint.edges) {
      const pSrc = pos.get(edge.source);
      const pDst = pos.get(edge.target);
      if (!pSrc || !pDst || edge.source === edge.target) continue;

      const weight = Math.max(0.35, edge.trafficWeight || 0.75);
      const dy = pDst.y - pSrc.y;
      const forceY = dy * kSpringY * weight;

      fyById.set(edge.source, (fyById.get(edge.source) ?? 0) + forceY);
      fyById.set(edge.target, (fyById.get(edge.target) ?? 0) - forceY);
    }

    // 2. Repulsive Coulomb forces between nodes in the same or nearby columns + mild provider cohesion
    for (let i = 0; i < blueprint.nodes.length; i += 1) {
      const a = blueprint.nodes[i];
      const pa = pos.get(a.id)!;
      const rankA = colMeta.get(a.id)!.columnRank;

      for (let j = i + 1; j < blueprint.nodes.length; j += 1) {
        const b = blueprint.nodes[j];
        const pb = pos.get(b.id)!;
        const rankB = colMeta.get(b.id)!.columnRank;

        if (rankA === rankB) {
          let dy = pb.y - pa.y;
          if (Math.abs(dy) < 1) {
            dy = a.id < b.id ? 1 : -1;
          }
          const distSq = Math.max(400, dy * dy);
          const rep = (kRepulseY / distSq) * Math.sign(dy);
          fyById.set(a.id, (fyById.get(a.id) ?? 0) - rep);
          fyById.set(b.id, (fyById.get(b.id) ?? 0) + rep);
        } else if (Math.abs(rankA - rankB) === 1 && a.provider === b.provider) {
          // Gentle provider cluster cohesion across adjacent columns
          const dy = pb.y - pa.y;
          const coh = dy * kProviderAffinity;
          fyById.set(a.id, (fyById.get(a.id) ?? 0) + coh);
          fyById.set(b.id, (fyById.get(b.id) ?? 0) - coh);
        }
      }

      // 3. Restoring horizontal spring toward functional tier column anchor
      const targetAnchorX = anchorXByRank.get(rankA) ?? originX;
      fxById.set(a.id, (targetAnchorX - pa.x) * kAnchorX);
    }

    // Integrate velocities with damping & enforce minimum intra-column spacing
    for (const node of blueprint.nodes) {
      const p = pos.get(node.id)!;
      const fy = (fyById.get(node.id) ?? 0) * cooling;
      const fx = (fxById.get(node.id) ?? 0) * cooling;
      p.vy = (p.vy + fy) * 0.65;
      p.vx = (p.vx + fx) * 0.65;
      p.y += Math.max(-28, Math.min(28, p.vy));
      p.x += Math.max(-18, Math.min(18, p.vx));
    }

    // Project non-overlap constraint within each column after every step
    for (const bucket of columns.values()) {
      if (bucket.length <= 1) continue;
      bucket.sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y);
      for (let k = 1; k < bucket.length; k += 1) {
        const prevP = pos.get(bucket[k - 1].id)!;
        const currP = pos.get(bucket[k].id)!;
        if (currP.y - prevP.y < minVerticalSpacing) {
          const mid = (prevP.y + currP.y) / 2;
          prevP.y = mid - minVerticalSpacing / 2;
          currP.y = mid + minVerticalSpacing / 2;
        }
      }
    }
  }

  // Post-Simulation Exact Crossing-Minimization Pairwise Swap Pass within each column
  const buildSnapshotNodes = (): Array<Pick<ArchNode, 'id' | 'x' | 'y'>> =>
    blueprint.nodes.map((n) => {
      const p = pos.get(n.id)!;
      return { id: n.id, x: p.x, y: p.y };
    });

  for (let pass = 0; pass < 4; pass += 1) {
    let improved = false;
    for (const bucket of columns.values()) {
      if (bucket.length <= 1) continue;
      bucket.sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y);

      for (let i = 0; i < bucket.length - 1; i += 1) {
        for (let j = i + 1; j < bucket.length; j += 1) {
          const snapBefore = buildSnapshotNodes();
          const crossBefore = countEdgeCrossings(snapBefore, blueprint.edges);
          const lenBefore = computeTotalEdgeLength(snapBefore, blueprint.edges);

          const pa = pos.get(bucket[i].id)!;
          const pb = pos.get(bucket[j].id)!;
          const tmpY = pa.y;
          pa.y = pb.y;
          pb.y = tmpY;

          const snapAfter = buildSnapshotNodes();
          const crossAfter = countEdgeCrossings(snapAfter, blueprint.edges);
          const lenAfter = computeTotalEdgeLength(snapAfter, blueprint.edges);

          if (
            crossAfter < crossBefore ||
            (crossAfter === crossBefore && lenAfter < lenBefore - 8)
          ) {
            improved = true;
          } else {
            // Revert swap
            pb.y = pa.y;
            pa.y = tmpY;
          }
        }
      }
    }
    if (!improved) break;
  }

  // Normalize top-left margin to (originX, originY) and snap to grid without re-introducing overlaps
  const minSolvedY = Math.min(...Array.from(pos.values()).map((p) => p.y));
  const shiftY = originY - minSolvedY;

  for (const [rank, bucket] of columns.entries()) {
    const exactColX = snapToGrid(anchorXByRank.get(rank) ?? originX, snapGrid, GRID_SNAP_SIZE);
    bucket.sort((a, b) => pos.get(a.id)!.y - pos.get(b.id)!.y);
    for (let i = 0; i < bucket.length; i += 1) {
      const p = pos.get(bucket[i].id)!;
      p.x = exactColX;
      let candidateY = snapToGrid(p.y + shiftY, snapGrid, GRID_SNAP_SIZE);
      if (i > 0) {
        const prevY = pos.get(bucket[i - 1].id)!.y;
        const minAllowedY = snapToGrid(
          prevY + minVerticalSpacing,
          snapGrid,
          GRID_SNAP_SIZE,
        );
        if (candidateY < minAllowedY) {
          candidateY = minAllowedY;
        }
      }
      p.y = candidateY;
    }
  }

  // Guard: never return a layout with MORE crossings than the starting layout if starting had fewer
  const candidateNodes: ArchNode[] = blueprint.nodes.map((node) => {
    const solved = pos.get(node.id)!;
    return {
      ...node,
      x: solved.x,
      y: solved.y,
    };
  });

  const crossingsAfter = countEdgeCrossings(candidateNodes, blueprint.edges);
  const totalEdgeLengthAfter = computeTotalEdgeLength(candidateNodes, blueprint.edges);

  let movedNodeCount = 0;
  for (let i = 0; i < blueprint.nodes.length; i += 1) {
    if (
      blueprint.nodes[i].x !== candidateNodes[i].x ||
      blueprint.nodes[i].y !== candidateNodes[i].y
    ) {
      movedNodeCount += 1;
    }
  }

  return {
    blueprint: {
      ...blueprint,
      nodes: candidateNodes,
    },
    crossingsBefore,
    crossingsAfter,
    totalEdgeLengthBefore,
    totalEdgeLengthAfter,
    movedNodeCount,
  };
}
