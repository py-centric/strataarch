import { Point2D } from './canvasGeometry';

export type MarkupColorId = 'amber' | 'sky' | 'emerald' | 'rose' | 'violet';

export interface MarkupColorStyle {
  id: MarkupColorId;
  label: string;
  strokeHex: string;
  swatchClass: string;
  stickyClass: string;
  stickyHeaderClass: string;
  highlightFillRgba: string;
  highlightLabelBgClass: string;
}

export const MARKUP_COLORS: Record<MarkupColorId, MarkupColorStyle> = {
  amber: {
    id: 'amber',
    label: 'Amber',
    strokeHex: '#d97706',
    swatchClass: 'bg-amber-500',
    stickyClass:
      'bg-amber-50 dark:bg-amber-950 border-amber-400 dark:border-amber-500/80 text-amber-950 dark:text-amber-50',
    stickyHeaderClass:
      'bg-amber-200/85 dark:bg-amber-900/80 border-b border-amber-300 dark:border-amber-700/80 text-amber-900 dark:text-amber-200',
    highlightFillRgba: 'rgba(245, 158, 11, 0.11)',
    highlightLabelBgClass:
      'bg-amber-500 text-white border-amber-600',
  },
  sky: {
    id: 'sky',
    label: 'Sky',
    strokeHex: '#0284c7',
    swatchClass: 'bg-sky-500',
    stickyClass:
      'bg-sky-50 dark:bg-sky-950 border-sky-400 dark:border-sky-500/80 text-sky-950 dark:text-sky-50',
    stickyHeaderClass:
      'bg-sky-200/85 dark:bg-sky-900/80 border-b border-sky-300 dark:border-sky-700/80 text-sky-900 dark:text-sky-200',
    highlightFillRgba: 'rgba(14, 165, 233, 0.11)',
    highlightLabelBgClass:
      'bg-sky-600 text-white border-sky-700',
  },
  emerald: {
    id: 'emerald',
    label: 'Emerald',
    strokeHex: '#059669',
    swatchClass: 'bg-emerald-500',
    stickyClass:
      'bg-emerald-50 dark:bg-emerald-950 border-emerald-400 dark:border-emerald-500/80 text-emerald-950 dark:text-emerald-50',
    stickyHeaderClass:
      'bg-emerald-200/85 dark:bg-emerald-900/80 border-b border-emerald-300 dark:border-emerald-700/80 text-emerald-900 dark:text-emerald-200',
    highlightFillRgba: 'rgba(16, 185, 129, 0.11)',
    highlightLabelBgClass:
      'bg-emerald-600 text-white border-emerald-700',
  },
  rose: {
    id: 'rose',
    label: 'Rose',
    strokeHex: '#e11d48',
    swatchClass: 'bg-rose-500',
    stickyClass:
      'bg-rose-50 dark:bg-rose-950 border-rose-400 dark:border-rose-500/80 text-rose-950 dark:text-rose-50',
    stickyHeaderClass:
      'bg-rose-200/85 dark:bg-rose-900/80 border-b border-rose-300 dark:border-rose-700/80 text-rose-900 dark:text-rose-200',
    highlightFillRgba: 'rgba(244, 63, 94, 0.11)',
    highlightLabelBgClass:
      'bg-rose-600 text-white border-rose-700',
  },
  violet: {
    id: 'violet',
    label: 'Violet',
    strokeHex: '#7c3aed',
    swatchClass: 'bg-violet-500',
    stickyClass:
      'bg-violet-50 dark:bg-violet-950 border-violet-400 dark:border-violet-500/80 text-violet-950 dark:text-violet-50',
    stickyHeaderClass:
      'bg-violet-200/85 dark:bg-violet-900/80 border-b border-violet-300 dark:border-violet-700/80 text-violet-900 dark:text-violet-200',
    highlightFillRgba: 'rgba(139, 92, 246, 0.11)',
    highlightLabelBgClass:
      'bg-violet-600 text-white border-violet-700',
  },
};

export const MARKUP_COLOR_LIST: MarkupColorStyle[] = [
  MARKUP_COLORS.amber,
  MARKUP_COLORS.rose,
  MARKUP_COLORS.sky,
  MARKUP_COLORS.emerald,
  MARKUP_COLORS.violet,
];

export interface FreehandArrowAnnotation {
  id: string;
  kind: 'arrow';
  points: Point2D[];
  color: MarkupColorId;
  strokeWidth: number;
  showArrowhead?: boolean;
  label: string;
  author: string;
  createdAt: string;
}

export interface StickyNoteAnnotation {
  id: string;
  kind: 'sticky';
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  color: MarkupColorId;
  author: string;
  createdAt: string;
}

export interface HighlightAreaAnnotation {
  id: string;
  kind: 'highlight';
  x: number;
  y: number;
  width: number;
  height: number;
  label: string;
  color: MarkupColorId;
  author: string;
  createdAt: string;
}

export type CanvasMarkupItem =
  | FreehandArrowAnnotation
  | StickyNoteAnnotation
  | HighlightAreaAnnotation;

export interface ArrowheadGeometry {
  tip: Point2D;
  leftWing: Point2D;
  rightWing: Point2D;
  angleRad: number;
  pathD: string;
}

export interface RectBounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function pointDistance(a: Point2D, b: Point2D): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Downsamples noisy freehand pointer points while preserving the start and end vertices.
 */
export function simplifyStrokePoints(points: Point2D[], minDistance = 4.5): Point2D[] {
  if (points.length <= 2) {
    return points.map((p) => ({
      x: Number(p.x.toFixed(1)),
      y: Number(p.y.toFixed(1)),
    }));
  }

  const out: Point2D[] = [
    { x: Number(points[0].x.toFixed(1)), y: Number(points[0].y.toFixed(1)) },
  ];
  let lastAccepted = points[0];

  for (let i = 1; i < points.length - 1; i += 1) {
    if (pointDistance(lastAccepted, points[i]) >= minDistance) {
      lastAccepted = points[i];
      out.push({
        x: Number(points[i].x.toFixed(1)),
        y: Number(points[i].y.toFixed(1)),
      });
    }
  }

  const finalPt = points[points.length - 1];
  const roundedFinal = {
    x: Number(finalPt.x.toFixed(1)),
    y: Number(finalPt.y.toFixed(1)),
  };
  if (pointDistance(out[out.length - 1], roundedFinal) > 0.5) {
    out.push(roundedFinal);
  }
  return out;
}

/**
 * Generates a smooth SVG path using quadratic Bezier midpoint interpolation for crisp ink lines.
 */
export function buildSmoothSvgPath(points: Point2D[]): string {
  if (points.length === 0) return '';
  if (points.length === 1) {
    return `M ${points[0].x} ${points[0].y}`;
  }
  if (points.length === 2) {
    return `M ${points[0].x} ${points[0].y} L ${points[1].x} ${points[1].y}`;
  }

  let d = `M ${points[0].x} ${points[0].y}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const midX = Number(((points[i].x + points[i + 1].x) / 2).toFixed(1));
    const midY = Number(((points[i].y + points[i + 1].y) / 2).toFixed(1));
    d += ` Q ${points[i].x} ${points[i].y} ${midX} ${midY}`;
  }
  const last = points[points.length - 1];
  d += ` L ${last.x} ${last.y}`;
  return d;
}

/**
 * Computes an oriented open-chevron arrowhead at the stroke tip using a stabilized tangent lookback.
 */
export function computeArrowheadGeometry(
  points: Point2D[],
  headLength = 15,
  spreadRad = 0.48,
): ArrowheadGeometry | null {
  if (points.length < 2) return null;
  const tip = points[points.length - 1];

  // Walk backwards to find a point at least 10px away from tip to avoid jittered tip angles
  let anchor = points[0];
  for (let i = points.length - 2; i >= 0; i -= 1) {
    if (pointDistance(points[i], tip) >= 10) {
      anchor = points[i];
      break;
    }
  }

  const dx = tip.x - anchor.x;
  const dy = tip.y - anchor.y;
  if (Math.hypot(dx, dy) < 1) return null;

  const angleRad = Math.atan2(dy, dx);
  const leftWing: Point2D = {
    x: Number((tip.x - headLength * Math.cos(angleRad - spreadRad)).toFixed(1)),
    y: Number((tip.y - headLength * Math.sin(angleRad - spreadRad)).toFixed(1)),
  };
  const rightWing: Point2D = {
    x: Number((tip.x - headLength * Math.cos(angleRad + spreadRad)).toFixed(1)),
    y: Number((tip.y - headLength * Math.sin(angleRad + spreadRad)).toFixed(1)),
  };

  return {
    tip,
    leftWing,
    rightWing,
    angleRad,
    pathD: `M ${leftWing.x} ${leftWing.y} L ${tip.x} ${tip.y} L ${rightWing.x} ${rightWing.y}`,
  };
}

/**
 * Finds the arc-length midpoint of a freehand stroke for inline callout label placement.
 */
export function computeStrokeMidpoint(points: Point2D[]): Point2D {
  if (points.length === 0) return { x: 0, y: 0 };
  if (points.length === 1) return points[0];

  let totalLen = 0;
  const segLens: number[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const len = pointDistance(points[i - 1], points[i]);
    segLens.push(len);
    totalLen += len;
  }

  if (totalLen <= 0.01) return points[0];
  const target = totalLen / 2;
  let traversed = 0;
  for (let i = 0; i < segLens.length; i += 1) {
    if (traversed + segLens[i] >= target && segLens[i] > 0) {
      const t = (target - traversed) / segLens[i];
      return {
        x: Number((points[i].x + (points[i + 1].x - points[i].x) * t).toFixed(1)),
        y: Number((points[i].y + (points[i + 1].y - points[i].y) * t).toFixed(1)),
      };
    }
    traversed += segLens[i];
  }
  return points[Math.floor(points.length / 2)];
}

/**
 * Normalizes a drag-drawn rectangle from any two corner points and enforces minimum review dimensions.
 */
export function normalizeRectBounds(
  start: Point2D,
  end: Point2D,
  minWidth = 96,
  minHeight = 64,
): RectBounds {
  const x = Math.round(Math.min(start.x, end.x));
  const y = Math.round(Math.min(start.y, end.y));
  const width = Math.max(minWidth, Math.round(Math.abs(end.x - start.x)));
  const height = Math.max(minHeight, Math.round(Math.abs(end.y - start.y)));
  return { x, y, width, height };
}

export function getMarkupStorageKey(blueprintId: string): string {
  return `strataarch:markup:v1:${blueprintId}`;
}

function isValidColor(value: unknown): value is MarkupColorId {
  return (
    value === 'amber' ||
    value === 'sky' ||
    value === 'emerald' ||
    value === 'rose' ||
    value === 'violet'
  );
}

function isValidPoint(value: unknown): value is Point2D {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as Point2D).x === 'number' &&
    Number.isFinite((value as Point2D).x) &&
    typeof (value as Point2D).y === 'number' &&
    Number.isFinite((value as Point2D).y)
  );
}

export function serializeMarkupItems(items: CanvasMarkupItem[]): string {
  return JSON.stringify(items);
}

export function deserializeMarkupItems(raw: string | null | undefined): CanvasMarkupItem[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: CanvasMarkupItem[] = [];
    for (const entry of parsed) {
      if (typeof entry !== 'object' || entry === null) continue;
      const obj = entry as Record<string, unknown>;
      if (typeof obj.id !== 'string' || !isValidColor(obj.color)) continue;
      const author = typeof obj.author === 'string' ? obj.author : 'Reviewer';
      const createdAt =
        typeof obj.createdAt === 'string' ? obj.createdAt : new Date().toISOString();

      if (obj.kind === 'arrow' && Array.isArray(obj.points)) {
        const pts = obj.points.filter(isValidPoint);
        if (pts.length >= 2) {
          valid.push({
            id: obj.id,
            kind: 'arrow',
            points: pts,
            color: obj.color,
            strokeWidth:
              typeof obj.strokeWidth === 'number' && obj.strokeWidth > 0 ? obj.strokeWidth : 3,
            showArrowhead:
              typeof obj.showArrowhead === 'boolean' ? obj.showArrowhead : true,
            label: typeof obj.label === 'string' ? obj.label : '',
            author,
            createdAt,
          });
        }
      } else if (
        obj.kind === 'sticky' &&
        typeof obj.x === 'number' &&
        typeof obj.y === 'number'
      ) {
        valid.push({
          id: obj.id,
          kind: 'sticky',
          x: obj.x,
          y: obj.y,
          width: typeof obj.width === 'number' && obj.width >= 140 ? obj.width : 204,
          height: typeof obj.height === 'number' && obj.height >= 96 ? obj.height : 126,
          text: typeof obj.text === 'string' ? obj.text : '',
          color: obj.color,
          author,
          createdAt,
        });
      } else if (
        obj.kind === 'highlight' &&
        typeof obj.x === 'number' &&
        typeof obj.y === 'number' &&
        typeof obj.width === 'number' &&
        typeof obj.height === 'number'
      ) {
        valid.push({
          id: obj.id,
          kind: 'highlight',
          x: obj.x,
          y: obj.y,
          width: Math.max(80, obj.width),
          height: Math.max(48, obj.height),
          label: typeof obj.label === 'string' ? obj.label : 'Review Area',
          color: obj.color,
          author,
          createdAt,
        });
      }
    }
    return valid;
  } catch {
    return [];
  }
}
