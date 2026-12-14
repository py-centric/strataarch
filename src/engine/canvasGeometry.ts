import { ArchNode, DeploymentEnvironment } from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';

export const CANVAS_NODE_WIDTH = 220;
export const CANVAS_NODE_HEIGHT = 96;
export const GRID_SNAP_SIZE = 16;

export type PortSide = 'top' | 'right' | 'bottom' | 'left';
export type EdgeRoutingStyle = 'orthogonal' | 'curved';

export interface Point2D {
  x: number;
  y: number;
}

export interface ProviderClusterBox {
  provider: DeploymentEnvironment;
  label: string;
  shortLabel: string;
  accentHex: string;
  regions: string[];
  nodeCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface AlignmentGuide {
  axis: 'x' | 'y';
  position: number;
  start: number;
  end: number;
}

export interface AlignmentResult {
  snappedX: number;
  snappedY: number;
  guides: AlignmentGuide[];
}

export interface RoutedConnector {
  pathD: string;
  labelX: number;
  labelY: number;
  sourceSide: PortSide;
  targetSide: PortSide;
  sourcePoint: Point2D;
  targetPoint: Point2D;
}

export function snapToGrid(value: number, enabled: boolean, gridSize = GRID_SNAP_SIZE): number {
  if (!enabled || gridSize <= 1) return Math.round(value);
  return Math.round(value / gridSize) * gridSize;
}

export function getPortPosition(
  node: Pick<ArchNode, 'x' | 'y'>,
  side: PortSide,
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
): Point2D {
  switch (side) {
    case 'top':
      return { x: node.x + nodeWidth / 2, y: node.y };
    case 'right':
      return { x: node.x + nodeWidth, y: node.y + nodeHeight / 2 };
    case 'bottom':
      return { x: node.x + nodeWidth / 2, y: node.y + nodeHeight };
    case 'left':
      return { x: node.x, y: node.y + nodeHeight / 2 };
  }
}

export function chooseBestPorts(
  src: Pick<ArchNode, 'x' | 'y'>,
  dst: Pick<ArchNode, 'x' | 'y'>,
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
): { sourceSide: PortSide; targetSide: PortSide } {
  const srcCx = src.x + nodeWidth / 2;
  const srcCy = src.y + nodeHeight / 2;
  const dstCx = dst.x + nodeWidth / 2;
  const dstCy = dst.y + nodeHeight / 2;
  const dx = dstCx - srcCx;
  const dy = dstCy - srcCy;

  // Prefer horizontal routing for standard left-to-right / right-to-left architectural tiers
  if (Math.abs(dx) >= Math.abs(dy) * 0.72) {
    return dx >= 0
      ? { sourceSide: 'right', targetSide: 'left' }
      : { sourceSide: 'left', targetSide: 'right' };
  }

  return dy >= 0
    ? { sourceSide: 'bottom', targetSide: 'top' }
    : { sourceSide: 'top', targetSide: 'bottom' };
}

export function buildConnectorPath(
  sourcePoint: Point2D,
  targetPoint: Point2D,
  sourceSide: PortSide,
  targetSide: PortSide,
  routingStyle: EdgeRoutingStyle,
): RoutedConnector {
  const { x: x1, y: y1 } = sourcePoint;
  const { x: x2, y: y2 } = targetPoint;

  if (routingStyle === 'curved') {
    const dist = Math.hypot(x2 - x1, y2 - y1);
    const offset = Math.max(44, Math.min(140, dist * 0.42));
    const cp1: Point2D = {
      x: x1 + (sourceSide === 'right' ? offset : sourceSide === 'left' ? -offset : 0),
      y: y1 + (sourceSide === 'bottom' ? offset : sourceSide === 'top' ? -offset : 0),
    };
    const cp2: Point2D = {
      x: x2 + (targetSide === 'right' ? offset : targetSide === 'left' ? -offset : 0),
      y: y2 + (targetSide === 'bottom' ? offset : targetSide === 'top' ? -offset : 0),
    };

    const pathD = `M ${x1} ${y1} C ${cp1.x} ${cp1.y}, ${cp2.x} ${cp2.y}, ${x2} ${y2}`;
    // Exact cubic Bezier midpoint at t = 0.5
    const labelX = 0.125 * x1 + 0.375 * cp1.x + 0.375 * cp2.x + 0.125 * x2;
    const labelY = 0.125 * y1 + 0.375 * cp1.y + 0.375 * cp2.y + 0.125 * y2;

    return {
      pathD,
      labelX,
      labelY,
      sourceSide,
      targetSide,
      sourcePoint,
      targetPoint,
    };
  }

  // Draw.io-style crisp orthogonal elbow routing with rounded corners
  const horizontal = sourceSide === 'left' || sourceSide === 'right';
  const points: Point2D[] = [];

  if (horizontal) {
    const dir = sourceSide === 'right' ? 1 : -1;
    const stub = 24;
    const goesForward = (x2 - x1) * dir > stub * 1.5;

    if (Math.abs(y2 - y1) < 2 && goesForward) {
      points.push({ x: x1, y: y1 }, { x: x2, y: y2 });
    } else if (goesForward) {
      const midX = (x1 + x2) / 2;
      points.push(
        { x: x1, y: y1 },
        { x: midX, y: y1 },
        { x: midX, y: y2 },
        { x: x2, y: y2 },
      );
    } else {
      const outX = x1 + dir * stub;
      const inX = x2 - dir * stub;
      const midY = y1 + (y2 >= y1 ? Math.max(56, (y2 - y1) / 2) : Math.min(-56, (y2 - y1) / 2));
      points.push(
        { x: x1, y: y1 },
        { x: outX, y: y1 },
        { x: outX, y: midY },
        { x: inX, y: midY },
        { x: inX, y: y2 },
        { x: x2, y: y2 },
      );
    }
  } else {
    const dir = sourceSide === 'bottom' ? 1 : -1;
    const stub = 22;
    const goesForward = (y2 - y1) * dir > stub * 1.5;

    if (Math.abs(x2 - x1) < 2 && goesForward) {
      points.push({ x: x1, y: y1 }, { x: x2, y: y2 });
    } else if (goesForward) {
      const midY = (y1 + y2) / 2;
      points.push(
        { x: x1, y: y1 },
        { x: x1, y: midY },
        { x: x2, y: midY },
        { x: x2, y: y2 },
      );
    } else {
      const outY = y1 + dir * stub;
      const inY = y2 - dir * stub;
      const midX = x1 + (x2 >= x1 ? Math.max(70, (x2 - x1) / 2) : Math.min(-70, (x2 - x1) / 2));
      points.push(
        { x: x1, y: y1 },
        { x: x1, y: outY },
        { x: midX, y: outY },
        { x: midX, y: inY },
        { x: x2, y: inY },
        { x: x2, y: y2 },
      );
    }
  }

  const pathD = buildRoundedPolylinePath(points, 10);
  const { x: labelX, y: labelY } = computePolylineMidpoint(points);

  return {
    pathD,
    labelX,
    labelY,
    sourceSide,
    targetSide,
    sourcePoint,
    targetPoint,
  };
}

function buildRoundedPolylinePath(points: Point2D[], cornerRadius: number): string {
  if (points.length < 2) return '';
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  const commands: string[] = [`M ${points[0].x} ${points[0].y}`];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const curr = points[i];
    const next = points[i + 1];

    const v1x = curr.x - prev.x;
    const v1y = curr.y - prev.y;
    const v2x = next.x - curr.x;
    const v2y = next.y - curr.y;
    const len1 = Math.hypot(v1x, v1y);
    const len2 = Math.hypot(v2x, v2y);

    if (len1 < 1 || len2 < 1) {
      commands.push(`L ${curr.x} ${curr.y}`);
      continue;
    }

    const r = Math.min(cornerRadius, len1 / 2, len2 / 2);
    const p1x = curr.x - (v1x / len1) * r;
    const p1y = curr.y - (v1y / len1) * r;
    const p2x = curr.x + (v2x / len2) * r;
    const p2y = curr.y + (v2y / len2) * r;

    commands.push(`L ${p1x.toFixed(1)} ${p1y.toFixed(1)}`);
    commands.push(`Q ${curr.x.toFixed(1)} ${curr.y.toFixed(1)} ${p2x.toFixed(1)} ${p2y.toFixed(1)}`);
  }

  const last = points[points.length - 1];
  commands.push(`L ${last.x} ${last.y}`);
  return commands.join(' ');
}

function computePolylineMidpoint(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];

  let totalLen = 0;
  const segLengths: number[] = [];
  for (let i = 0; i < points.length - 1; i++) {
    const len = Math.hypot(points[i + 1].x - points[i].x, points[i + 1].y - points[i].y);
    segLengths.push(len);
    totalLen += len;
  }

  const half = totalLen / 2;
  let walked = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const len = segLengths[i];
    if (walked + len >= half && len > 0) {
      const ratio = (half - walked) / len;
      return {
        x: points[i].x + (points[i + 1].x - points[i].x) * ratio,
        y: points[i].y + (points[i + 1].y - points[i].y) * ratio,
      };
    }
    walked += len;
  }

  return points[Math.floor(points.length / 2)];
}

export function computeProviderClusters(
  nodes: ArchNode[],
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
  padding = { top: 42, right: 24, bottom: 22, left: 24 },
): ProviderClusterBox[] {
  const byProvider = new Map<DeploymentEnvironment, ArchNode[]>();
  for (const node of nodes) {
    const list = byProvider.get(node.provider) ?? [];
    list.push(node);
    byProvider.set(node.provider, list);
  }

  const order: DeploymentEnvironment[] = ['aws', 'gcp', 'azure', 'hybrid', 'on-prem'];
  const clusters: ProviderClusterBox[] = [];

  for (const prov of order) {
    const group = byProvider.get(prov);
    if (!group || group.length === 0) continue;

    const minX = Math.min(...group.map((n) => n.x));
    const minY = Math.min(...group.map((n) => n.y));
    const maxX = Math.max(...group.map((n) => n.x + nodeWidth));
    const maxY = Math.max(...group.map((n) => n.y + nodeHeight));
    const regions = Array.from(new Set(group.map((n) => n.region)));
    const meta = PROVIDER_META[prov];

    clusters.push({
      provider: prov,
      label: meta.label,
      shortLabel: meta.shortLabel,
      accentHex: meta.accentHex,
      regions,
      nodeCount: group.length,
      x: minX - padding.left,
      y: minY - padding.top,
      width: maxX - minX + padding.left + padding.right,
      height: maxY - minY + padding.top + padding.bottom,
    });
  }

  return clusters;
}

export function computeAlignmentGuides(
  movingNodeId: string,
  candidateX: number,
  candidateY: number,
  nodes: ArchNode[],
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
  threshold = 7,
): AlignmentResult {
  let snappedX = candidateX;
  let snappedY = candidateY;
  const guides: AlignmentGuide[] = [];

  const peers = nodes.filter((n) => n.id !== movingNodeId);
  const movingCenterX = candidateX + nodeWidth / 2;
  const movingCenterY = candidateY + nodeHeight / 2;

  let bestDx = threshold + 1;
  let bestXGuide: AlignmentGuide | null = null;
  let bestDy = threshold + 1;
  let bestYGuide: AlignmentGuide | null = null;

  for (const peer of peers) {
    const peerCenterX = peer.x + nodeWidth / 2;
    const peerCenterY = peer.y + nodeHeight / 2;

    // Check left edge alignment
    const dLeft = Math.abs(candidateX - peer.x);
    if (dLeft < bestDx) {
      bestDx = dLeft;
      snappedX = peer.x;
      bestXGuide = {
        axis: 'x',
        position: peer.x,
        start: Math.min(candidateY, peer.y) - 20,
        end: Math.max(candidateY, peer.y) + nodeHeight + 20,
      };
    }

    // Check center X alignment
    const dCx = Math.abs(movingCenterX - peerCenterX);
    if (dCx < bestDx) {
      bestDx = dCx;
      snappedX = peer.x;
      bestXGuide = {
        axis: 'x',
        position: peerCenterX,
        start: Math.min(candidateY, peer.y) - 20,
        end: Math.max(candidateY, peer.y) + nodeHeight + 20,
      };
    }

    // Check top edge alignment
    const dTop = Math.abs(candidateY - peer.y);
    if (dTop < bestDy) {
      bestDy = dTop;
      snappedY = peer.y;
      bestYGuide = {
        axis: 'y',
        position: peer.y,
        start: Math.min(candidateX, peer.x) - 20,
        end: Math.max(candidateX, peer.x) + nodeWidth + 20,
      };
    }

    // Check center Y alignment
    const dCy = Math.abs(movingCenterY - peerCenterY);
    if (dCy < bestDy) {
      bestDy = dCy;
      snappedY = peer.y;
      bestYGuide = {
        axis: 'y',
        position: peerCenterY,
        start: Math.min(candidateX, peer.x) - 20,
        end: Math.max(candidateX, peer.x) + nodeWidth + 20,
      };
    }
  }

  if (bestXGuide) guides.push(bestXGuide);
  if (bestYGuide) guides.push(bestYGuide);

  return { snappedX, snappedY, guides };
}

export function computeFitTransform(
  nodes: ArchNode[],
  viewportWidth: number,
  viewportHeight: number,
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
  padding = 72,
): { panX: number; panY: number; zoom: number } {
  if (nodes.length === 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { panX: 40, panY: 40, zoom: 1 };
  }

  const minX = Math.min(...nodes.map((n) => n.x)) - 28;
  const minY = Math.min(...nodes.map((n) => n.y)) - 48;
  const maxX = Math.max(...nodes.map((n) => n.x + nodeWidth)) + 28;
  const maxY = Math.max(...nodes.map((n) => n.y + nodeHeight)) + 28;

  const contentW = Math.max(1, maxX - minX);
  const contentH = Math.max(1, maxY - minY);

  const availW = Math.max(120, viewportWidth - padding * 2);
  const availH = Math.max(120, viewportHeight - padding * 2);

  const rawZoom = Math.min(availW / contentW, availH / contentH);
  const zoom = Math.max(0.45, Math.min(1.15, Number(rawZoom.toFixed(2))));

  const panX = Math.round((viewportWidth - contentW * zoom) / 2 - minX * zoom);
  const panY = Math.round((viewportHeight - contentH * zoom) / 2 - minY * zoom);

  return { panX, panY, zoom };
}
