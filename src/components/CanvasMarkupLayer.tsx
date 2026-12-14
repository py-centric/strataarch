import React from 'react';
import { Point2D } from '../engine/canvasGeometry';
import {
  buildSmoothSvgPath,
  CanvasMarkupItem,
  computeArrowheadGeometry,
  computeStrokeMidpoint,
  FreehandArrowAnnotation,
  HighlightAreaAnnotation,
  MARKUP_COLOR_LIST,
  MARKUP_COLORS,
  MarkupColorId,
  normalizeRectBounds,
  StickyNoteAnnotation,
} from '../engine/markupLayer';
import { GripHorizontal, Trash2 } from 'lucide-react';

interface CanvasMarkupHighlightsProps {
  items: HighlightAreaAnnotation[];
  draftHighlight: { start: Point2D; current: Point2D; color: MarkupColorId } | null;
  selectedMarkupId: string | null;
  markupToolActive: boolean;
  onSelectMarkup: (id: string) => void;
  onStartDragMarkup: (e: React.PointerEvent, id: string, originX: number, originY: number) => void;
  onUpdateHighlight: (id: string, patch: Partial<HighlightAreaAnnotation>) => void;
  onDeleteMarkup: (id: string) => void;
}

/**
 * Renders translucent labeled highlight areas behind architectural nodes in world coordinates.
 */
export const CanvasMarkupHighlights: React.FC<CanvasMarkupHighlightsProps> = ({
  items,
  draftHighlight,
  selectedMarkupId,
  markupToolActive,
  onSelectMarkup,
  onStartDragMarkup,
  onUpdateHighlight,
  onDeleteMarkup,
}) => {
  const draftBounds = draftHighlight
    ? normalizeRectBounds(draftHighlight.start, draftHighlight.current, 16, 16)
    : null;
  const draftStyle = draftHighlight ? MARKUP_COLORS[draftHighlight.color] : null;

  return (
    <>
      {items.map((area) => {
        const style = MARKUP_COLORS[area.color];
        const isSelected = selectedMarkupId === area.id;
        return (
          <div
            key={area.id}
            data-testid={`markup-highlight-${area.id}`}
            data-markup-kind="highlight"
            style={{
              transform: `translate(${area.x}px, ${area.y}px)`,
              width: `${area.width}px`,
              height: `${area.height}px`,
              backgroundColor: style.highlightFillRgba,
              borderColor: style.strokeHex,
            }}
            onPointerDown={(e) => {
              if (markupToolActive) return;
              if ((e.target as HTMLElement).closest('input, button')) return;
              e.stopPropagation();
              onSelectMarkup(area.id);
              onStartDragMarkup(e, area.id, area.x, area.y);
            }}
            className={`absolute top-0 left-0 rounded-xl border-2 border-dashed transition-shadow ${
              markupToolActive ? 'pointer-events-none' : 'cursor-move'
            } ${isSelected ? 'ring-2 ring-sky-500/50 shadow-sm' : ''}`}
          >
            {/* Top-left editable review label bar */}
            <div
              data-canvas-ui="true"
              onPointerDown={(e) => {
                if (markupToolActive) return;
                if ((e.target as HTMLElement).closest('input, button')) {
                  e.stopPropagation();
                  onSelectMarkup(area.id);
                  return;
                }
                e.stopPropagation();
                onSelectMarkup(area.id);
                onStartDragMarkup(e, area.id, area.x, area.y);
              }}
              className={`absolute -top-3.5 left-2.5 inline-flex items-center gap-1.5 px-2 py-0.5 rounded border shadow-xs text-[11px] font-medium ${style.highlightLabelBgClass} ${
                markupToolActive ? 'pointer-events-none' : 'pointer-events-auto cursor-grab'
              }`}
            >
              <GripHorizontal className="w-3 h-3 opacity-80 shrink-0" />
              <input
                type="text"
                data-testid={`markup-highlight-label-${area.id}`}
                aria-label="Highlight area label"
                value={area.label}
                onChange={(e) => onUpdateHighlight(area.id, { label: e.target.value })}
                onFocus={() => onSelectMarkup(area.id)}
                placeholder="Highlight label..."
                className="bg-transparent text-white placeholder:text-white/75 focus:outline-none text-[11px] font-semibold w-36"
              />
              <button
                type="button"
                aria-label={`Delete highlight area ${area.label}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteMarkup(area.id);
                }}
                className="p-0.5 rounded hover:bg-black/20 transition-colors"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </div>
          </div>
        );
      })}

      {/* Live drag-to-draw Highlight Area preview */}
      {draftBounds && draftStyle && (
        <div
          data-testid="markup-draft-highlight"
          style={{
            transform: `translate(${draftBounds.x}px, ${draftBounds.y}px)`,
            width: `${draftBounds.width}px`,
            height: `${draftBounds.height}px`,
            backgroundColor: draftStyle.highlightFillRgba,
            borderColor: draftStyle.strokeHex,
          }}
          className="absolute top-0 left-0 rounded-xl border-2 border-dashed pointer-events-none"
        >
          <span
            className={`absolute -top-3 left-2.5 px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold border ${draftStyle.highlightLabelBgClass}`}
          >
            {draftBounds.width} × {draftBounds.height}
          </span>
        </div>
      )}
    </>
  );
};

interface CanvasMarkupOverlayProps {
  arrows: FreehandArrowAnnotation[];
  stickies: StickyNoteAnnotation[];
  draftArrow: { points: Point2D[]; color: MarkupColorId; showArrowhead?: boolean } | null;
  selectedMarkupId: string | null;
  markupToolActive: boolean;
  onSelectMarkup: (id: string) => void;
  onStartDragMarkup: (e: React.PointerEvent, id: string, originX: number, originY: number) => void;
  onUpdateItem: (id: string, patch: Partial<CanvasMarkupItem>) => void;
  onDeleteMarkup: (id: string) => void;
}

/**
 * Renders freehand review sketches/arrows (SVG) and draggable editable sticky notes above architecture nodes.
 */
export const CanvasMarkupOverlay: React.FC<CanvasMarkupOverlayProps> = ({
  arrows,
  stickies,
  draftArrow,
  selectedMarkupId,
  markupToolActive,
  onSelectMarkup,
  onStartDragMarkup,
  onUpdateItem,
  onDeleteMarkup,
}) => {
  const draftArrowPath = draftArrow ? buildSmoothSvgPath(draftArrow.points) : '';
  const draftArrowHead =
    draftArrow && draftArrow.showArrowhead !== false
      ? computeArrowheadGeometry(draftArrow.points, 15)
      : null;
  const draftArrowStyle = draftArrow ? MARKUP_COLORS[draftArrow.color] : null;

  return (
    <>
      {/* SVG Layer for Freehand Review Arrows */}
      <svg
        data-testid="markup-arrows-svg"
        className="overflow-visible pointer-events-none"
        width="1"
        height="1"
        style={{ position: 'absolute', top: 0, left: 0, zIndex: 15 }}
      >
        {arrows.map((arrow) => {
          const style = MARKUP_COLORS[arrow.color];
          const pathD = buildSmoothSvgPath(arrow.points);
          const head =
            arrow.showArrowhead !== false
              ? computeArrowheadGeometry(arrow.points, 15)
              : null;
          const isSelected = selectedMarkupId === arrow.id;
          return (
            <g key={arrow.id} data-testid={`markup-arrow-${arrow.id}`} data-markup-kind="arrow">
              {/* Wide hit stroke so reviewers can click to label or delete arrows */}
              {!markupToolActive && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={18}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    onSelectMarkup(arrow.id);
                  }}
                />
              )}
              {isSelected && (
                <path
                  d={pathD}
                  fill="none"
                  stroke="#0ea5e9"
                  strokeOpacity={0.35}
                  strokeWidth={arrow.strokeWidth + 6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
              <path
                d={pathD}
                fill="none"
                stroke={style.strokeHex}
                strokeWidth={arrow.strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              {head && (
                <path
                  d={head.pathD}
                  fill="none"
                  stroke={style.strokeHex}
                  strokeWidth={arrow.strokeWidth}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}
            </g>
          );
        })}

        {/* Live in-progress freehand arrow stroke */}
        {draftArrow && draftArrowStyle && draftArrowPath && (
          <g data-testid="markup-draft-arrow">
            <path
              d={draftArrowPath}
              fill="none"
              stroke={draftArrowStyle.strokeHex}
              strokeWidth={3}
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeOpacity={0.9}
            />
            {draftArrowHead && (
              <path
                d={draftArrowHead.pathD}
                fill="none"
                stroke={draftArrowStyle.strokeHex}
                strokeWidth={3}
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeOpacity={0.9}
              />
            )}
          </g>
        )}
      </svg>

      {/* Inline Callout Labels / Controls for Freehand Arrows */}
      {arrows.map((arrow) => {
        const isSelected = selectedMarkupId === arrow.id;
        if (!isSelected && !arrow.label.trim()) return null;
        const mid = computeStrokeMidpoint(arrow.points);
        const style = MARKUP_COLORS[arrow.color];

        return (
          <div
            key={`arrow-label-${arrow.id}`}
            data-canvas-ui="true"
            style={{
              transform: `translate(${mid.x}px, ${mid.y}px) translate(-50%, -50%)`,
              zIndex: 18,
            }}
            onPointerDown={(e) => e.stopPropagation()}
            className={`absolute top-0 left-0 inline-flex items-center gap-1 px-2 py-0.5 rounded-md border shadow-sm text-[11px] bg-white/95 dark:bg-slate-900/95 ${
              isSelected
                ? 'border-sky-500 ring-2 ring-sky-500/25'
                : 'border-slate-200 dark:border-slate-700'
            }`}
          >
            <span
              aria-hidden="true"
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: style.strokeHex }}
            />
            {isSelected ? (
              <>
                <input
                  type="text"
                  data-testid={`markup-arrow-label-${arrow.id}`}
                  aria-label="Freehand arrow callout label"
                  value={arrow.label}
                  onChange={(e) => onUpdateItem(arrow.id, { label: e.target.value })}
                  placeholder="Add callout..."
                  className="bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none text-[11px] font-medium w-28"
                />
                <button
                  type="button"
                  aria-label="Delete freehand arrow"
                  onClick={() => onDeleteMarkup(arrow.id)}
                  className="p-0.5 rounded text-slate-400 hover:text-red-500 transition-colors"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => onSelectMarkup(arrow.id)}
                className="text-slate-800 dark:text-slate-100 font-medium whitespace-nowrap"
              >
                {arrow.label}
              </button>
            )}
          </div>
        );
      })}

      {/* Collaborative Review Sticky Notes */}
      {stickies.map((note) => {
        const style = MARKUP_COLORS[note.color];
        const isSelected = selectedMarkupId === note.id;

        return (
          <div
            key={note.id}
            data-testid={`markup-sticky-${note.id}`}
            data-markup-kind="sticky"
            style={{
              transform: `translate(${note.x}px, ${note.y}px)`,
              width: `${note.width}px`,
              minHeight: `${note.height}px`,
              zIndex: isSelected ? 22 : 17,
            }}
            onPointerDown={(e) => {
              if (markupToolActive) return;
              if ((e.target as HTMLElement).closest('textarea, button')) {
                e.stopPropagation();
                onSelectMarkup(note.id);
                return;
              }
              e.stopPropagation();
              onSelectMarkup(note.id);
              onStartDragMarkup(e, note.id, note.x, note.y);
            }}
            className={`absolute top-0 left-0 rounded-lg border shadow-md flex flex-col overflow-hidden transition-shadow ${
              style.stickyClass
            } ${markupToolActive ? 'pointer-events-none' : ''} ${
              isSelected ? 'ring-2 ring-sky-500 shadow-lg' : ''
            }`}
          >
            {/* Sticky Note Drag Header */}
            <div
              className={`flex items-center justify-between gap-1 px-2 py-1 text-[10px] font-mono ${style.stickyHeaderClass} cursor-grab active:cursor-grabbing`}
            >
              <div className="flex items-center gap-1 min-w-0">
                <GripHorizontal className="w-3 h-3 opacity-75 shrink-0" />
                <span className="truncate font-semibold">{note.author}</span>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {MARKUP_COLOR_LIST.map((swatch) => (
                  <button
                    key={swatch.id}
                    type="button"
                    aria-label={`Set sticky note color ${swatch.label}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onUpdateItem(note.id, { color: swatch.id });
                    }}
                    className={`w-2.5 h-2.5 rounded-full ${swatch.swatchClass} ${
                      note.color === swatch.id
                        ? 'ring-1 ring-offset-1 ring-slate-900 dark:ring-white'
                        : 'opacity-65 hover:opacity-100'
                    }`}
                  />
                ))}
                <button
                  type="button"
                  aria-label="Delete sticky note"
                  onClick={(e) => {
                    e.stopPropagation();
                    onDeleteMarkup(note.id);
                  }}
                  className="p-0.5 rounded hover:bg-black/10 dark:hover:bg-white/10 transition-colors ml-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            </div>

            {/* Editable Sticky Note Body */}
            <textarea
              data-testid={`markup-sticky-textarea-${note.id}`}
              aria-label="Design review sticky note"
              value={note.text}
              onFocus={() => onSelectMarkup(note.id)}
              onChange={(e) => onUpdateItem(note.id, { text: e.target.value })}
              placeholder="Write architecture review note..."
              rows={4}
              className="w-full flex-1 bg-transparent px-2.5 py-2 text-xs leading-relaxed resize-none focus:outline-none placeholder:opacity-55"
            />
          </div>
        );
      })}
    </>
  );
};
