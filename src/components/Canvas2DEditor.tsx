import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  ComponentCatalogItem,
  EdgeProtocol,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { resolveNodeEnvironmentStage } from '../engine/complianceEngine';
import {
  ConstraintEnforcementMode,
  NodeConstraintEvaluation,
  ResourceConstraintsReport,
} from '../engine/resourceConstraintsEngine';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import { evaluateCanvasHeatmap, HeatmapBand, HeatmapMode } from '../engine/heatmapEngine';
import {
  BlueprintDiffReport,
  BlueprintVersionSnapshot,
  DiffChangeStatus,
} from '../engine/blueprintDiff';
import {
  AlignmentGuide,
  buildConnectorPath,
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  chooseBestPorts,
  computeAlignmentGuides,
  computeFitTransform,
  computeProviderClusters,
  EdgeRoutingStyle,
  getPortPosition,
  Point2D,
  PortSide,
  snapToGrid,
} from '../engine/canvasGeometry';
import {
  CanvasMarkupItem,
  deserializeMarkupItems,
  FreehandArrowAnnotation,
  getMarkupStorageKey,
  HighlightAreaAnnotation,
  MARKUP_COLOR_LIST,
  MarkupColorId,
  normalizeRectBounds,
  pointDistance,
  serializeMarkupItems,
  simplifyStrokePoints,
  StickyNoteAnnotation,
} from '../engine/markupLayer';
import { ArchShapeGlyph } from './ArchShapeGlyph';
import { CanvasMarkupHighlights, CanvasMarkupOverlay } from './CanvasMarkupLayer';
import {
  SecurityHotspotsInspectorPanel,
  SecurityHotspotsSvgLayer,
} from './SecurityHotspotsOverlay';
import {
  analyzeSecurityHotspots,
  SecurityHotspot,
} from '../engine/complianceAndSecurityEngine';
import {
  CanvasSuggestionContext,
  clampPopoverScreenPosition,
  computeCanvasSuggestedResources,
  SuggestedNeighborLink,
} from '../engine/canvasResourceSuggestions';
import {
  CanvasBulkNodePatch,
  computeGroupMovePositions,
  computeGroupSelectionBounds,
  evaluateBlueprintTelemetryBadges,
  findNodesInSelectionBox,
  mergeSelectionIds,
  normalizeSelectionBox,
  toggleNodeInSelection,
} from '../engine/canvasSelectionAndTelemetry';
import { CanvasBulkSelectionBar } from './CanvasBulkSelectionBar';
import {
  AlertTriangle,
  BookmarkPlus,
  Check,
  Crosshair,
  Eraser,
  Eye,
  EyeOff,
  Flame,
  GitCompare,
  Hand,
  Highlighter,
  Layers,
  Link2,
  Magnet,
  Maximize2,
  Minimize2,
  Minus,
  MousePointer2,
  PanelLeft,
  PenTool,
  Plus,
  Radar,
  RotateCcw,
  Scan,
  ShieldAlert,
  ShieldCheck,
  Spline,
  StickyNote,
  Trash2,
  Waypoints,
  X,
} from 'lucide-react';

interface Canvas2DEditorProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  costSummary: BlueprintCostSummary;
  diffModeActive: boolean;
  onToggleDiffMode: () => void;
  diffReport: BlueprintDiffReport | null;
  comparableVersions: BlueprintVersionSnapshot[];
  selectedBaselineId: string;
  onSelectBaselineId: (id: string) => void;
  onSaveCheckpoint: () => void;
  onQuickSnapshot?: () => void;
  savedCheckpointsCount?: number;
  onRestoreRemovedNode: (node: ArchNode) => void;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string | null) => void;
  onMoveNode: (nodeId: string, x: number, y: number, dragSessionKey?: string) => void;
  onMoveNodes?: (
    updates: Array<{ id: string; x: number; y: number }>,
    dragSessionKey?: string,
  ) => void;
  onBulkConfigureNodes?: (nodeIds: string[], patch: CanvasBulkNodePatch) => void;
  onDeleteNodes?: (nodeIds: string[]) => void;
  onDropCatalogItem: (item: ComponentCatalogItem, x: number, y: number) => void;
  onAddSuggestedResource?: (
    item: ComponentCatalogItem,
    x: number,
    y: number,
    autoLink?: SuggestedNeighborLink | null,
  ) => void;
  onConnectNodes: (sourceId: string, targetId: string, protocol: EdgeProtocol) => void;
  onDeleteNode: (nodeId: string) => void;
  onDeleteEdge: (edgeId: string) => void;
  onAutoLayout: () => void;
  onSmartLayout?: () => void;
  onHardenHotspot?: (hotspot: SecurityHotspot) => void;
  onHardenAllHotspots?: () => void;
  onHardenDataCompliance?: () => void;
  onOpenCompliancePanel?: () => void;
  canvasExpanded?: boolean;
  onToggleCanvasExpanded?: () => void;
  networkScanOpen?: boolean;
  onToggleNetworkScan?: () => void;
  constraintsReport?: ResourceConstraintsReport;
  constraintMode?: ConstraintEnforcementMode;
  onChangeConstraintMode?: (mode: ConstraintEnforcementMode) => void;
  simulatedPayloadKb?: number;
  onChangeSimulatedPayloadKb?: (kb: number) => void;
  simulatedTransitionsPerSec?: number;
  onChangeSimulatedTransitionsPerSec?: (tps: number) => void;
  onApplyConstraintMitigation?: (evaluation: NodeConstraintEvaluation) => void;
  onWaiveConstraint?: (nodeId: string, ruleCode: string, reason: string) => void;
}

type CanvasTool =
  | 'select'
  | 'box-select'
  | 'pan'
  | 'connect'
  | 'markup-arrow'
  | 'markup-sticky'
  | 'markup-highlight';

const HEATMAP_SURFACE_CLASS: Record<HeatmapBand, string> = {
  cool: 'bg-emerald-50/95 dark:bg-emerald-950/80 border-emerald-500/80',
  moderate: 'bg-sky-50/95 dark:bg-sky-950/80 border-sky-500/80',
  warm: 'bg-amber-50/95 dark:bg-amber-950/85 border-amber-500 ring-1 ring-amber-500/35',
  hot: 'bg-red-50/95 dark:bg-red-950/90 border-red-500 ring-2 ring-red-500/45',
};

const HEATMAP_TEXT_CLASS: Record<HeatmapBand, string> = {
  cool: 'text-emerald-700 dark:text-emerald-300',
  moderate: 'text-sky-700 dark:text-sky-300',
  warm: 'text-amber-700 dark:text-amber-300 font-semibold',
  hot: 'text-red-700 dark:text-red-300 font-semibold',
};

const COMPLIANCE_HEAT_SURFACE_CLASS: Record<HeatmapBand, string> = {
  cool: 'bg-emerald-50/95 dark:bg-emerald-950/80 border-2 border-emerald-500/85',
  moderate: 'bg-emerald-50/95 dark:bg-emerald-950/80 border-2 border-emerald-500/85',
  warm: 'bg-yellow-50/95 dark:bg-yellow-950/85 border-2 border-yellow-400 dark:border-yellow-500 ring-1 ring-yellow-400/45',
  hot: 'bg-red-50/95 dark:bg-red-950/90 border-2 border-red-500 ring-2 ring-red-500/45',
};

const COMPLIANCE_HEAT_TEXT_CLASS: Record<HeatmapBand, string> = {
  cool: 'text-emerald-700 dark:text-emerald-300 font-semibold',
  moderate: 'text-emerald-700 dark:text-emerald-300 font-semibold',
  warm: 'text-yellow-800 dark:text-yellow-300 font-semibold',
  hot: 'text-red-700 dark:text-red-300 font-semibold',
};

const DIFF_SURFACE_CLASS: Record<DiffChangeStatus, string> = {
  added:
    'bg-emerald-50/95 dark:bg-emerald-950/85 border-2 border-emerald-500 ring-2 ring-emerald-500/35',
  modified:
    'bg-amber-50/95 dark:bg-amber-950/85 border-2 border-amber-500 ring-2 ring-amber-500/35',
  removed:
    'bg-red-50/90 dark:bg-red-950/75 border-2 border-dashed border-red-500 ring-1 ring-red-500/35',
  unchanged:
    'bg-white/80 dark:bg-slate-900/75 border border-slate-200 dark:border-slate-800 opacity-65',
};

const PORTS: Array<{ side: PortSide; posClass: string }> = [
  { side: 'top', posClass: '-top-1.5 left-1/2 -translate-x-1/2' },
  { side: 'right', posClass: 'top-1/2 -right-1.5 -translate-y-1/2' },
  { side: 'bottom', posClass: '-bottom-1.5 left-1/2 -translate-x-1/2' },
  { side: 'left', posClass: 'top-1/2 -left-1.5 -translate-y-1/2' },
];

export const Canvas2DEditor: React.FC<Canvas2DEditorProps> = ({
  blueprint,
  perfReport,
  complianceReport,
  costSummary,
  diffModeActive,
  onToggleDiffMode,
  diffReport,
  comparableVersions,
  selectedBaselineId,
  onSelectBaselineId,
  onSaveCheckpoint,
  onQuickSnapshot,
  savedCheckpointsCount = 0,
  onRestoreRemovedNode,
  selectedNodeId,
  onSelectNode,
  onMoveNode,
  onMoveNodes,
  onBulkConfigureNodes,
  onDeleteNodes,
  onDropCatalogItem,
  onAddSuggestedResource,
  onConnectNodes,
  onDeleteNode,
  onDeleteEdge,
  onAutoLayout,
  onSmartLayout,
  onHardenHotspot,
  onHardenAllHotspots,
  onHardenDataCompliance,
  onOpenCompliancePanel,
  canvasExpanded = false,
  onToggleCanvasExpanded,
  networkScanOpen = false,
  onToggleNetworkScan,
  constraintsReport,
  constraintMode = 'interactive',
  onChangeConstraintMode,
  simulatedPayloadKb = 280,
  onChangeSimulatedPayloadKb,
  simulatedTransitionsPerSec = 950,
  onChangeSimulatedTransitionsPerSec,
  onApplyConstraintMitigation,
  onWaiveConstraint,
}) => {
  const [focusedConstraintNodeId, setFocusedConstraintNodeId] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 960, h: 620 });
  const [zoom, setZoom] = useState<number>(0.92);
  const [pan, setPan] = useState<Point2D>({ x: 40, y: 40 });
  const [activeTool, setActiveTool] = useState<CanvasTool>('select');
  const [showClusters, setShowClusters] = useState<boolean>(true);
  const [snapEnabled, setSnapEnabled] = useState<boolean>(true);
  const [routingStyle, setRoutingStyle] = useState<EdgeRoutingStyle>('orthogonal');
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>('off');
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Multi-node selection box (marquee) & simultaneous group drag state
  const [selectedNodeIds, setSelectedNodeIds] = useState<string[]>([]);
  const [draftSelectionBox, setDraftSelectionBox] = useState<{
    start: Point2D;
    current: Point2D;
    additive: boolean;
  } | null>(null);
  const groupDragInitialRef = useRef<Map<string, Point2D> | null>(null);

  // Interactive drag / pan / wire states
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const dragOffsetRef = useRef<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const dragSessionIdRef = useRef<number>(0);
  const [alignmentGuides, setAlignmentGuides] = useState<AlignmentGuide[]>([]);

  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{ clientX: number; clientY: number; panX: number; panY: number }>({
    clientX: 0,
    clientY: 0,
    panX: 0,
    panY: 0,
  });

  // Connect via click-click OR Draw.io drag-from-port wire
  const [connectSourceId, setConnectSourceId] = useState<string | null>(null);
  const [connectProtocol, setConnectProtocol] = useState<EdgeProtocol>('gRPC');
  const [draftWire, setDraftWire] = useState<{
    sourceId: string;
    sourceSide: PortSide;
    cursor: Point2D;
    hoverTargetId: string | null;
  } | null>(null);

  // Collaborative Design Review Markup Layer state (persisted per blueprint)
  const [markupItems, setMarkupItems] = useState<CanvasMarkupItem[]>(() => {
    try {
      return deserializeMarkupItems(window.localStorage.getItem(getMarkupStorageKey(blueprint.id)));
    } catch {
      return [];
    }
  });
  const [markupVisible, setMarkupVisible] = useState<boolean>(true);
  const [markupBarOpen, setMarkupBarOpen] = useState<boolean>(false);
  const [markupColor, setMarkupColor] = useState<MarkupColorId>('amber');
  const [selectedMarkupId, setSelectedMarkupId] = useState<string | null>(null);
  const [draftArrow, setDraftArrow] = useState<{
    points: Point2D[];
    color: MarkupColorId;
  } | null>(null);
  const [draftHighlight, setDraftHighlight] = useState<{
    start: Point2D;
    current: Point2D;
    color: MarkupColorId;
  } | null>(null);
  const draggingMarkupRef = useRef<{
    id: string;
    startWorldX: number;
    startWorldY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const hydratedBlueprintIdRef = useRef<string>(blueprint.id);

  // Quick Snapshot confirmation state + Empty-Space Suggested Resources popover state
  const [quickSnapshotFlash, setQuickSnapshotFlash] = useState<boolean>(false);
  const quickSnapshotTimerRef = useRef<number | undefined>(undefined);
  const [suggestedPopover, setSuggestedPopover] = useState<{
    anchorX: number;
    anchorY: number;
    context: CanvasSuggestionContext;
  } | null>(null);
  const [autoLinkSuggested, setAutoLinkSuggested] = useState<boolean>(true);
  const backgroundPressRef = useRef<{
    clientX: number;
    clientY: number;
    world: Point2D;
    eligibleForSuggestions: boolean;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (quickSnapshotTimerRef.current !== undefined) {
        window.clearTimeout(quickSnapshotTimerRef.current);
      }
    };
  }, []);

  const handleTriggerQuickSnapshot = useCallback(() => {
    if (onQuickSnapshot) {
      onQuickSnapshot();
    } else {
      onSaveCheckpoint();
    }
    setQuickSnapshotFlash(true);
    if (quickSnapshotTimerRef.current !== undefined) {
      window.clearTimeout(quickSnapshotTimerRef.current);
    }
    quickSnapshotTimerRef.current = window.setTimeout(() => {
      setQuickSnapshotFlash(false);
    }, 1800);
  }, [onQuickSnapshot, onSaveCheckpoint]);

  // Reload persisted markup whenever switching blueprints
  useEffect(() => {
    hydratedBlueprintIdRef.current = blueprint.id;
    setSelectedMarkupId(null);
    setDraftArrow(null);
    setDraftHighlight(null);
    setSuggestedPopover(null);
    setSelectedNodeIds([]);
    setDraftSelectionBox(null);
    try {
      const saved = deserializeMarkupItems(
        window.localStorage.getItem(getMarkupStorageKey(blueprint.id)),
      );
      setMarkupItems(saved);
    } catch {
      setMarkupItems([]);
    }
  }, [blueprint.id]);

  // Prune multi-selection automatically if nodes are deleted externally
  useEffect(() => {
    setSelectedNodeIds((prev) => {
      if (prev.length === 0) return prev;
      const validIds = new Set(blueprint.nodes.map((n) => n.id));
      const next = prev.filter((id) => validIds.has(id));
      return next.length === prev.length ? prev : next;
    });
  }, [blueprint.nodes]);

  // Persist markup updates cleanly per blueprint
  useEffect(() => {
    if (hydratedBlueprintIdRef.current !== blueprint.id) return;
    try {
      window.localStorage.setItem(
        getMarkupStorageKey(blueprint.id),
        serializeMarkupItems(markupItems),
      );
    } catch {
      // Ignore storage quota errors in constrained environments
    }
  }, [blueprint.id, markupItems]);

  const isMarkupTool =
    activeTool === 'markup-arrow' ||
    activeTool === 'markup-sticky' ||
    activeTool === 'markup-highlight';

  const markupArrows = useMemo(
    () =>
      markupItems.filter((item): item is FreehandArrowAnnotation => item.kind === 'arrow'),
    [markupItems],
  );
  const markupStickies = useMemo(
    () =>
      markupItems.filter((item): item is StickyNoteAnnotation => item.kind === 'sticky'),
    [markupItems],
  );
  const markupHighlights = useMemo(
    () =>
      markupItems.filter((item): item is HighlightAreaAnnotation => item.kind === 'highlight'),
    [markupItems],
  );

  const handleUpdateMarkupItem = useCallback(
    (id: string, patch: Partial<CanvasMarkupItem>) => {
      setMarkupItems((prev) =>
        prev.map((item) => (item.id === id ? ({ ...item, ...patch } as CanvasMarkupItem) : item)),
      );
    },
    [],
  );

  const handleDeleteMarkupItem = useCallback((id: string) => {
    setMarkupItems((prev) => prev.filter((item) => item.id !== id));
    setSelectedMarkupId((prev) => (prev === id ? null : prev));
  }, []);

  const activateMarkupTool = useCallback(
    (tool: 'markup-arrow' | 'markup-sticky' | 'markup-highlight') => {
      setMarkupBarOpen(true);
      setMarkupVisible(true);
      setConnectSourceId(null);
      setSelectedEdgeId(null);
      setActiveTool((prev) => (prev === tool ? 'select' : tool));
    },
    [],
  );

  const metricByNodeId = useMemo(
    () => new Map(perfReport.nodeMetrics.map((m) => [m.nodeId, m])),
    [perfReport.nodeMetrics],
  );

  const telemetrySummary = useMemo(
    () => evaluateBlueprintTelemetryBadges(perfReport),
    [perfReport],
  );

  const normalizedDraftBox = useMemo(
    () =>
      draftSelectionBox
        ? normalizeSelectionBox(draftSelectionBox.start, draftSelectionBox.current)
        : null,
    [draftSelectionBox],
  );

  const previewBoxHitIds = useMemo(() => {
    if (!normalizedDraftBox || (normalizedDraftBox.width < 4 && normalizedDraftBox.height < 4)) {
      return [];
    }
    return findNodesInSelectionBox(
      blueprint.nodes,
      normalizedDraftBox,
      CANVAS_NODE_WIDTH,
      CANVAS_NODE_HEIGHT,
      'intersect',
    );
  }, [blueprint.nodes, normalizedDraftBox]);

  const multiSelectedIdSet = useMemo(() => {
    const ids =
      normalizedDraftBox && (normalizedDraftBox.width >= 4 || normalizedDraftBox.height >= 4)
        ? mergeSelectionIds(
            selectedNodeIds,
            previewBoxHitIds,
            Boolean(draftSelectionBox?.additive),
          )
        : selectedNodeIds;
    return new Set(ids);
  }, [selectedNodeIds, previewBoxHitIds, normalizedDraftBox, draftSelectionBox?.additive]);

  const selectedNodesList = useMemo(() => {
    if (selectedNodeIds.length === 0) return [];
    const idSet = new Set(selectedNodeIds);
    return blueprint.nodes.filter((n) => idSet.has(n.id));
  }, [blueprint.nodes, selectedNodeIds]);

  const groupSelectionBounds = useMemo(
    () =>
      !diffModeActive
        ? computeGroupSelectionBounds(
            blueprint.nodes,
            selectedNodeIds,
            CANVAS_NODE_WIDTH,
            CANVAS_NODE_HEIGHT,
            14,
          )
        : null,
    [blueprint.nodes, selectedNodeIds, diffModeActive],
  );

  const heatmap = useMemo(
    () =>
      evaluateCanvasHeatmap(
        blueprint,
        perfReport,
        diffModeActive ? 'off' : heatmapMode,
        complianceReport,
        costSummary,
      ),
    [blueprint, perfReport, heatmapMode, diffModeActive, complianceReport, costSummary],
  );

  const securityHotspotReport = useMemo(
    () => analyzeSecurityHotspots(blueprint, complianceReport),
    [blueprint, complianceReport],
  );
  const [hotspotsOpen, setHotspotsOpen] = useState<boolean>(false);
  const [focusedHotspotId, setFocusedHotspotId] = useState<string | null>(null);

  const renderedNodeEntries = useMemo(() => {
    if (diffModeActive && diffReport) {
      return diffReport.nodes.map((entry) => ({
        node: entry.renderNode,
        diffEntry: entry,
      }));
    }
    return blueprint.nodes.map((node) => ({
      node,
      diffEntry: null,
    }));
  }, [diffModeActive, diffReport, blueprint.nodes]);

  const renderedNodes = useMemo(
    () => renderedNodeEntries.map((item) => item.node),
    [renderedNodeEntries],
  );

  const renderedNodeById = useMemo(
    () => new Map(renderedNodeEntries.map((item) => [item.node.id, item.node])),
    [renderedNodeEntries],
  );

  const providerClusters = useMemo(
    () =>
      showClusters
        ? computeProviderClusters(renderedNodes, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT)
        : [],
    [showClusters, renderedNodes],
  );

  // Convert screen pointer coordinates into whiteboard world coordinates
  const screenToWorld = useCallback(
    (clientX: number, clientY: number): Point2D => {
      const rect = containerRef.current?.getBoundingClientRect();
      if (!rect) return { x: 0, y: 0 };
      return {
        x: (clientX - rect.left - pan.x) / zoom,
        y: (clientY - rect.top - pan.y) / zoom,
      };
    },
    [pan.x, pan.y, zoom],
  );

  const fitCanvasToNodes = useCallback(() => {
    const el = containerRef.current;
    if (!el || renderedNodes.length === 0) return;
    userTransformedRef.current = false;
    const { panX, panY, zoom: nextZoom } = computeFitTransform(
      renderedNodes,
      el.clientWidth,
      el.clientHeight,
      CANVAS_NODE_WIDTH,
      CANVAS_NODE_HEIGHT,
      44,
    );
    setZoom(nextZoom);
    setPan({ x: Math.max(panX, 56), y: panY });
  }, [renderedNodes]);

  const userTransformedRef = useRef<boolean>(false);
  const pendingFitAfterLayoutRef = useRef<boolean>(false);

  useEffect(() => {
    if (!pendingFitAfterLayoutRef.current) return;
    pendingFitAfterLayoutRef.current = false;
    fitCanvasToNodes();
  }, [renderedNodes, fitCanvasToNodes]);

  // Measure container dynamically and auto-frame on viewport resize until user manually pans/zooms
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateSize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setViewportSize({ w, h });
      if (!userTransformedRef.current && renderedNodes.length > 0 && w > 0 && h > 0) {
        const { panX, panY, zoom: nextZoom } = computeFitTransform(
          renderedNodes,
          w,
          h,
          CANVAS_NODE_WIDTH,
          CANVAS_NODE_HEIGHT,
          44,
        );
        setZoom(nextZoom);
        setPan({ x: Math.max(panX, 56), y: panY });
      }
    };
    updateSize();
    const ro = new ResizeObserver(updateSize);
    ro.observe(el);
    return () => ro.disconnect();
  }, [renderedNodes]);

  // Auto-frame diagram on blueprint switch, diff toggle, or expand toggle
  useEffect(() => {
    userTransformedRef.current = false;
    const raf = window.requestAnimationFrame(() => {
      fitCanvasToNodes();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [blueprint.id, diffModeActive, canvasExpanded]);

  // Keyboard shortcuts for Whiteboard & Markup tools (V=Select, H=Pan, C=Connect, A=Arrow, N=Note, R=Highlight, Esc=Cancel)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if ((e.metaKey || e.ctrlKey) && (e.key === 'a' || e.key === 'A') && !diffModeActive) {
        e.preventDefault();
        const allIds = blueprint.nodes.map((n) => n.id);
        setSelectedNodeIds(allIds);
        if (allIds[0]) onSelectNode(allIds[0]);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'v' || e.key === 'V') setActiveTool('select');
      else if (e.key === 'b' || e.key === 'B') setActiveTool('box-select');
      else if (e.key === 'h' || e.key === 'H') setActiveTool('pan');
      else if (e.key === 'c' || e.key === 'C') setActiveTool('connect');
      else if (e.key === 'a' || e.key === 'A') activateMarkupTool('markup-arrow');
      else if (e.key === 'n' || e.key === 'N') activateMarkupTool('markup-sticky');
      else if (e.key === 'r' || e.key === 'R') activateMarkupTool('markup-highlight');
      else if (e.key === 'Escape') {
        setConnectSourceId(null);
        setDraftWire(null);
        setDraftArrow(null);
        setDraftHighlight(null);
        setDraftSelectionBox(null);
        setSelectedNodeIds([]);
        setSelectedEdgeId(null);
        setSelectedMarkupId(null);
        setSuggestedPopover(null);
        setActiveTool('select');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activateMarkupTool, blueprint.nodes, diffModeActive, onSelectNode]);

  const zoomAtCenter = (delta: number) => {
    userTransformedRef.current = true;
    setZoom((prevZoom) => {
      const nextZoom = Math.max(0.35, Math.min(1.8, Number((prevZoom + delta).toFixed(2))));
      const cx = viewportSize.w / 2;
      const cy = viewportSize.h / 2;
      const ratio = nextZoom / prevZoom;
      setPan((prevPan) => ({
        x: Math.round(cx - (cx - prevPan.x) * ratio),
        y: Math.round(cy - (cy - prevPan.y) * ratio),
      }));
      return nextZoom;
    });
  };

  const handleWheelCanvas = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!containerRef.current) return;
    userTransformedRef.current = true;
    if (e.ctrlKey || e.metaKey) {
      e.preventDefault();
      const rect = containerRef.current.getBoundingClientRect();
      const mx = e.clientX - rect.left;
      const my = e.clientY - rect.top;
      const factor = e.deltaY < 0 ? 1.08 : 0.92;
      const nextZoom = Math.max(0.35, Math.min(1.8, Number((zoom * factor).toFixed(2))));
      const ratio = nextZoom / zoom;
      setZoom(nextZoom);
      setPan({
        x: Math.round(mx - (mx - pan.x) * ratio),
        y: Math.round(my - (my - pan.y) * ratio),
      });
    } else {
      // Smooth Miro-style trackpad / wheel panning
      setPan((prev) => ({
        x: prev.x - e.deltaX,
        y: prev.y - e.deltaY,
      }));
    }
  };

  const handleStartDragMarkup = useCallback(
    (e: React.PointerEvent, id: string, originX: number, originY: number) => {
      const world = screenToWorld(e.clientX, e.clientY);
      draggingMarkupRef.current = {
        id,
        startWorldX: world.x,
        startWorldY: world.y,
        originX,
        originY,
      };
      containerRef.current?.setPointerCapture(e.pointerId);
    },
    [screenToWorld],
  );

  const handlePointerDownBackground = (e: React.PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest('[data-canvas-ui="true"]')) return;
    setSelectedEdgeId(null);
    setSelectedMarkupId(null);
    onSelectNode(null);

    if (activeTool === 'markup-arrow') {
      setSuggestedPopover(null);
      setMarkupVisible(true);
      const world = screenToWorld(e.clientX, e.clientY);
      setDraftArrow({ points: [world], color: markupColor });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (activeTool === 'markup-highlight') {
      setSuggestedPopover(null);
      setMarkupVisible(true);
      const world = screenToWorld(e.clientX, e.clientY);
      setDraftHighlight({ start: world, current: world, color: markupColor });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    if (activeTool === 'markup-sticky') {
      setSuggestedPopover(null);
      setMarkupVisible(true);
      const world = screenToWorld(e.clientX, e.clientY);
      const newNote: StickyNoteAnnotation = {
        id: `mk-note-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'sticky',
        x: Math.round(world.x - 114),
        y: Math.round(world.y - 24),
        width: 228,
        height: 128,
        text: '',
        color: markupColor,
        author: 'Review Note',
        createdAt: new Date().toISOString(),
      };
      setMarkupItems((prev) => [...prev, newNote]);
      setSelectedMarkupId(newNote.id);
      setActiveTool('select');
      return;
    }

    if (activeTool === 'connect') {
      setConnectSourceId(null);
    }

    const clickWorld = screenToWorld(e.clientX, e.clientY);
    const additive = e.shiftKey || e.metaKey || e.ctrlKey;
    const shouldStartSelectionBox =
      (activeTool === 'select' || activeTool === 'box-select') &&
      e.button === 0 &&
      !e.altKey &&
      !diffModeActive;

    if (shouldStartSelectionBox) {
      const hadMultiSelection = selectedNodeIds.length > 1;
      backgroundPressRef.current = {
        clientX: e.clientX,
        clientY: e.clientY,
        world: clickWorld,
        eligibleForSuggestions: activeTool === 'select' && !additive && !hadMultiSelection,
      };
      setDraftSelectionBox({
        start: clickWorld,
        current: clickWorld,
        additive,
      });
      e.currentTarget.setPointerCapture(e.pointerId);
      return;
    }

    backgroundPressRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      world: clickWorld,
      eligibleForSuggestions: false,
    };

    setIsPanning(true);
    userTransformedRef.current = true;
    panStartRef.current = {
      clientX: e.clientX,
      clientY: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerDownNode = (
    e: React.PointerEvent,
    node: ArchNode,
    isRemovedGhost: boolean,
  ) => {
    if ((e.target as HTMLElement).closest('button')) return;
    if ((e.target as HTMLElement).closest('[data-port-handle="true"]')) return;

    // In Pan, Box-Select, or Markup drawing modes, allow pointerdown to bubble up to the whiteboard canvas
    if (activeTool === 'pan' || activeTool === 'box-select' || isMarkupTool) {
      return;
    }

    e.stopPropagation();
    setSelectedEdgeId(null);
    setSelectedMarkupId(null);
    setSuggestedPopover(null);

    if (activeTool === 'connect' && !isRemovedGhost) {
      handleNodeLinkClick(node.id);
      return;
    }

    if (!isRemovedGhost && (e.shiftKey || e.metaKey || e.ctrlKey)) {
      const seeded =
        selectedNodeIds.length === 0 && selectedNodeId && selectedNodeId !== node.id
          ? [selectedNodeId]
          : selectedNodeIds;
      const next = toggleNodeInSelection(seeded, node.id);
      setSelectedNodeIds(next);
      onSelectNode(node.id);
      return;
    }

    onSelectNode(node.id);
    if (isRemovedGhost) return;

    if (selectedNodeIds.includes(node.id) && selectedNodeIds.length > 1) {
      const initialMap = new Map<string, Point2D>();
      for (const n of blueprint.nodes) {
        if (selectedNodeIds.includes(n.id)) {
          initialMap.set(n.id, { x: n.x, y: n.y });
        }
      }
      groupDragInitialRef.current = initialMap;
    } else {
      setSelectedNodeIds([node.id]);
      groupDragInitialRef.current = null;
    }

    const world = screenToWorld(e.clientX, e.clientY);
    dragOffsetRef.current = {
      dx: world.x - node.x,
      dy: world.y - node.y,
    };
    dragSessionIdRef.current += 1;
    setDraggingNodeId(node.id);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };

  const handlePointerDownPort = (
    e: React.PointerEvent,
    node: ArchNode,
    side: PortSide,
  ) => {
    if (isMarkupTool) return;
    e.stopPropagation();
    const startPos = getPortPosition(node, side, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT);
    setDraftWire({
      sourceId: node.id,
      sourceSide: side,
      cursor: startPos,
      hoverTargetId: null,
    });
    containerRef.current?.setPointerCapture(e.pointerId);
  };

  const handlePointerMoveCanvas = (e: React.PointerEvent) => {
    if (draftSelectionBox) {
      const world = screenToWorld(e.clientX, e.clientY);
      const press = backgroundPressRef.current;
      if (press && Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) >= 6) {
        backgroundPressRef.current = null;
        setSuggestedPopover(null);
      }
      setDraftSelectionBox((prev) => (prev ? { ...prev, current: world } : null));
      return;
    }

    if (draftArrow) {
      const world = screenToWorld(e.clientX, e.clientY);
      setDraftArrow((prev) => {
        if (!prev) return null;
        const last = prev.points[prev.points.length - 1];
        if (last && pointDistance(last, world) < 3) return prev;
        return { ...prev, points: [...prev.points, world] };
      });
      return;
    }

    if (draftHighlight) {
      const world = screenToWorld(e.clientX, e.clientY);
      setDraftHighlight((prev) => (prev ? { ...prev, current: world } : null));
      return;
    }

    if (draggingMarkupRef.current) {
      const world = screenToWorld(e.clientX, e.clientY);
      const drag = draggingMarkupRef.current;
      const nextX = Math.round(drag.originX + (world.x - drag.startWorldX));
      const nextY = Math.round(drag.originY + (world.y - drag.startWorldY));
      setMarkupItems((prev) =>
        prev.map((item) =>
          item.id === drag.id && (item.kind === 'sticky' || item.kind === 'highlight')
            ? { ...item, x: nextX, y: nextY }
            : item,
        ),
      );
      return;
    }

    if (isPanning) {
      const dx = e.clientX - panStartRef.current.clientX;
      const dy = e.clientY - panStartRef.current.clientY;
      if (Math.hypot(dx, dy) >= 6) {
        backgroundPressRef.current = null;
        setSuggestedPopover(null);
      }
      setPan({
        x: Math.round(panStartRef.current.panX + dx),
        y: Math.round(panStartRef.current.panY + dy),
      });
      return;
    }

    if (draftWire) {
      const world = screenToWorld(e.clientX, e.clientY);
      const hitNode = blueprint.nodes.find(
        (n) =>
          n.id !== draftWire.sourceId &&
          world.x >= n.x - 14 &&
          world.x <= n.x + CANVAS_NODE_WIDTH + 14 &&
          world.y >= n.y - 14 &&
          world.y <= n.y + CANVAS_NODE_HEIGHT + 14,
      );
      setDraftWire((prev) =>
        prev
          ? {
              ...prev,
              cursor: world,
              hoverTargetId: hitNode ? hitNode.id : null,
            }
          : null,
      );
      return;
    }

    if (!draggingNodeId) return;
    const world = screenToWorld(e.clientX, e.clientY);
    const rawX = snapToGrid(world.x - dragOffsetRef.current.dx, snapEnabled);
    const rawY = snapToGrid(world.y - dragOffsetRef.current.dy, snapEnabled);

    const align = computeAlignmentGuides(
      draggingNodeId,
      rawX,
      rawY,
      blueprint.nodes,
      CANVAS_NODE_WIDTH,
      CANVAS_NODE_HEIGHT,
      7,
    );
    setAlignmentGuides(align.guides);

    if (
      groupDragInitialRef.current &&
      selectedNodeIds.length > 1 &&
      selectedNodeIds.includes(draggingNodeId)
    ) {
      const updates = computeGroupMovePositions(
        groupDragInitialRef.current,
        selectedNodeIds,
        draggingNodeId,
        align.snappedX,
        align.snappedY,
      );
      const sessionKey = `group-drag-${dragSessionIdRef.current}`;
      if (onMoveNodes) {
        onMoveNodes(updates, sessionKey);
      } else {
        for (const u of updates) {
          onMoveNode(u.id, u.x, u.y, sessionKey);
        }
      }
      return;
    }

    onMoveNode(
      draggingNodeId,
      Math.round(align.snappedX),
      Math.round(align.snappedY),
      `drag-${draggingNodeId}-${dragSessionIdRef.current}`,
    );
  };

  const handlePointerUpCanvas = (e: React.PointerEvent<HTMLDivElement>) => {
    if (draftSelectionBox) {
      const endWorld = screenToWorld(e.clientX, e.clientY);
      const finalBox = normalizeSelectionBox(draftSelectionBox.start, endWorld);
      const isMarqueeDrag = finalBox.width >= 6 || finalBox.height >= 6;

      if (isMarqueeDrag) {
        const hitIds = findNodesInSelectionBox(
          blueprint.nodes,
          finalBox,
          CANVAS_NODE_WIDTH,
          CANVAS_NODE_HEIGHT,
          'intersect',
        );
        const merged = mergeSelectionIds(selectedNodeIds, hitIds, draftSelectionBox.additive);
        setSelectedNodeIds(merged);
        onSelectNode(merged[0] ?? null);
        setSuggestedPopover(null);
        backgroundPressRef.current = null;
      } else if (!draftSelectionBox.additive) {
        setSelectedNodeIds([]);
      }
      setDraftSelectionBox(null);
    }

    if (draftArrow) {
      const simplified = simplifyStrokePoints(draftArrow.points, 4.5);
      if (
        simplified.length >= 2 &&
        pointDistance(simplified[0], simplified[simplified.length - 1]) >= 12
      ) {
        const newArrow: FreehandArrowAnnotation = {
          id: `mk-arrow-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
          kind: 'arrow',
          points: simplified,
          color: draftArrow.color,
          strokeWidth: 3,
          label: '',
          author: 'Design Review',
          createdAt: new Date().toISOString(),
        };
        setMarkupItems((prev) => [...prev, newArrow]);
        setSelectedMarkupId(newArrow.id);
      }
      setDraftArrow(null);
    }

    if (draftHighlight) {
      const bounds = normalizeRectBounds(draftHighlight.start, draftHighlight.current, 110, 68);
      const newArea: HighlightAreaAnnotation = {
        id: `mk-area-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
        kind: 'highlight',
        x: bounds.x,
        y: bounds.y,
        width: bounds.width,
        height: bounds.height,
        label: 'Review Focus',
        color: draftHighlight.color,
        author: 'Design Review',
        createdAt: new Date().toISOString(),
      };
      setMarkupItems((prev) => [...prev, newArea]);
      setSelectedMarkupId(newArea.id);
      setDraftHighlight(null);
      setActiveTool('select');
    }

    if (draggingMarkupRef.current) {
      draggingMarkupRef.current = null;
    }

    if (isPanning) {
      setIsPanning(false);
    }

    const press = backgroundPressRef.current;
    backgroundPressRef.current = null;
    if (
      press &&
      press.eligibleForSuggestions &&
      Math.hypot(e.clientX - press.clientX, e.clientY - press.clientY) < 6 &&
      containerRef.current
    ) {
      const rect = containerRef.current.getBoundingClientRect();
      const localX = e.clientX - rect.left;
      const localY = e.clientY - rect.top;
      const context = computeCanvasSuggestedResources(blueprint, press.world);
      setSuggestedPopover({
        anchorX: localX,
        anchorY: localY,
        context,
      });
    }

    if (draftWire) {
      if (draftWire.hoverTargetId && draftWire.hoverTargetId !== draftWire.sourceId) {
        onConnectNodes(draftWire.sourceId, draftWire.hoverTargetId, connectProtocol);
      }
      setDraftWire(null);
    }
    if (draggingNodeId) {
      setDraggingNodeId(null);
      groupDragInitialRef.current = null;
      setAlignmentGuides([]);
    }
  };

  const handleDrop = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    const raw = e.dataTransfer.getData('application/x-strata-component');
    if (!raw || !containerRef.current) return;
    try {
      const item = JSON.parse(raw) as ComponentCatalogItem;
      const world = screenToWorld(e.clientX, e.clientY);
      const x = snapToGrid(world.x - CANVAS_NODE_WIDTH / 2, snapEnabled);
      const y = snapToGrid(world.y - CANVAS_NODE_HEIGHT / 2, snapEnabled);
      onDropCatalogItem(item, x, y);
    } catch {
      // Ignore malformed drag payload
    }
  };

  const handleNodeLinkClick = (nodeId: string) => {
    if (!connectSourceId) {
      setConnectSourceId(nodeId);
      return;
    }
    if (connectSourceId !== nodeId) {
      onConnectNodes(connectSourceId, nodeId, connectProtocol);
    }
    setConnectSourceId(null);
  };

  const selectedDiffEntry =
    diffModeActive && diffReport && selectedNodeId
      ? diffReport.nodesById[selectedNodeId] ?? null
      : null;

  const selectedEdge = useMemo(
    () => (selectedEdgeId ? blueprint.edges.find((e) => e.id === selectedEdgeId) ?? null : null),
    [blueprint.edges, selectedEdgeId],
  );

  // Minimap coordinate bounds
  const minimapBounds = useMemo(() => {
    if (renderedNodes.length === 0) {
      return { minX: 0, minY: 0, width: 1200, height: 600 };
    }
    const minX = Math.min(...renderedNodes.map((n) => n.x)) - 80;
    const minY = Math.min(...renderedNodes.map((n) => n.y)) - 80;
    const maxX = Math.max(...renderedNodes.map((n) => n.x + CANVAS_NODE_WIDTH)) + 80;
    const maxY = Math.max(...renderedNodes.map((n) => n.y + CANVAS_NODE_HEIGHT)) + 80;
    return {
      minX,
      minY,
      width: Math.max(400, maxX - minX),
      height: Math.max(260, maxY - minY),
    };
  }, [renderedNodes]);

  const minimapW = 164;
  const minimapH = 98;
  const minimapScale = Math.min(minimapW / minimapBounds.width, minimapH / minimapBounds.height);

  const handleMinimapClick = (e: React.MouseEvent<SVGSVGElement>) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const localX = e.clientX - rect.left;
    const localY = e.clientY - rect.top;
    const worldX = minimapBounds.minX + localX / minimapScale;
    const worldY = minimapBounds.minY + localY / minimapScale;
    setPan({
      x: Math.round(viewportSize.w / 2 - worldX * zoom),
      y: Math.round(viewportSize.h / 2 - worldY * zoom),
    });
  };

  // Current viewport box in world coordinates (for minimap indicator)
  const vpWorldX = -pan.x / zoom;
  const vpWorldY = -pan.y / zoom;
  const vpWorldW = viewportSize.w / zoom;
  const vpWorldH = viewportSize.h / zoom;

  const dotStep = Math.max(12, Math.round(24 * zoom));

  return (
    <div className="relative flex flex-col w-full h-full bg-slate-50 dark:bg-slate-950 select-none overflow-hidden">
      {/* Compact Single-Line Canvas Status & Overlay Bar */}
      <div className="flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 text-xs shrink-0 z-20">
        <div className="flex items-center gap-1.5 text-slate-600 dark:text-slate-400 min-w-0 overflow-hidden">
          <span className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums whitespace-nowrap shrink-0">
            {blueprint.nodes.length}n/{blueprint.edges.length}e
          </span>
          {complianceReport.violations.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                onClick={onOpenCompliancePanel}
                className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-semibold font-mono tabular-nums hover:underline whitespace-nowrap shrink-0"
              >
                <ShieldAlert className="w-3 h-3" />
                {complianceReport.violations.length} policy
              </button>
            </>
          )}
          {costSummary.overBudgetNodeIds.length > 0 && (
            <>
              <span aria-hidden="true">·</span>
              <button
                type="button"
                data-testid="canvas-budget-alert-btn"
                onClick={() => onSelectNode(costSummary.overBudgetNodeIds[0])}
                className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold font-mono tabular-nums hover:underline whitespace-nowrap shrink-0"
              >
                <AlertTriangle className="w-3 h-3" />
                {costSummary.overBudgetNodeIds.length} over cap
              </button>
            </>
          )}
          {(connectSourceId || activeTool === 'connect') && (
            <>
              <span aria-hidden="true">·</span>
              <span className="text-sky-600 dark:text-sky-400 font-medium truncate">
                {connectSourceId
                  ? `Click target node to connect (${connectProtocol})`
                  : `Connect mode: click source node or drag any node port`}
              </span>
              {connectSourceId && (
                <button
                  type="button"
                  onClick={() => setConnectSourceId(null)}
                  className="underline text-slate-500 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                >
                  Cancel
                </button>
              )}
            </>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {/* Collaborative Design Review Markup Layer Toggle */}
          <button
            type="button"
            data-testid="canvas-toggle-markup-btn"
            aria-pressed={markupBarOpen || isMarkupTool}
            onClick={() => {
              setMarkupBarOpen((prev) => {
                const next = !prev;
                if (next) {
                  setMarkupVisible(true);
                } else if (isMarkupTool) {
                  setActiveTool('select');
                }
                return next;
              });
            }}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              markupBarOpen || isMarkupTool
                ? 'bg-amber-600 border-amber-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <PenTool className="w-3 h-3" />
            <span>
              Markup{markupItems.length > 0 ? ` (${markupItems.length})` : ''}
            </span>
          </button>

          {/* 2D Blueprint Diff Mode Toggle */}
          <button
            type="button"
            data-testid="canvas-toggle-diff-btn"
            aria-pressed={diffModeActive}
            onClick={onToggleDiffMode}
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              diffModeActive
                ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            <GitCompare className="w-3 h-3" />
            <span>Diff</span>
          </button>

          {/* 2D Visual Heatmap Overlay Mode Switcher (Latency | Throughput | Compliance | Data) */}
          <div
            role="group"
            aria-label="2D Heatmap Overlay"
            className={`inline-flex items-center gap-0.5 p-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 ${
              diffModeActive ? 'opacity-50' : ''
            }`}
          >
            <Flame
              aria-hidden="true"
              className={`w-3 h-3 ml-1 mr-0.5 shrink-0 ${
                heatmap.active ? 'text-amber-500' : 'text-slate-400 dark:text-slate-500'
              }`}
            />
            {(
              [
                { id: 'off', label: 'Off', tip: 'Turn off 2D heatmap overlay' },
                {
                  id: 'intensity',
                  label: 'Intensity',
                  tip: 'Performance Intensity Heatmap - real-time latency contribution & traffic volume',
                },
                { id: 'latency', label: 'Latency', tip: 'P99 tail latency heatmap' },
                { id: 'throughput', label: 'Throughput', tip: 'Queue saturation heatmap' },
                { id: 'compliance', label: 'Compliance', tip: 'Security & budget policy heatmap' },
                {
                  id: 'data-compliance',
                  label: 'Data',
                  tip: 'Data Compliance Heatmap - cross-border data flows, encryption & residency risks',
                },
              ] as const
            ).map((opt) => {
              const active = !diffModeActive && heatmapMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`heatmap-mode-${opt.id}`}
                  title={opt.tip}
                  aria-pressed={active}
                  onClick={() => {
                    if (diffModeActive) onToggleDiffMode();
                    setHeatmapMode(opt.id);
                  }}
                  className={`px-1.5 py-0.5 rounded text-[11px] font-medium whitespace-nowrap shrink-0 ${
                    active
                      ? opt.id === 'off'
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'bg-sky-600 text-white font-semibold shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          {(activeTool === 'connect' || Boolean(connectSourceId) || Boolean(draftWire)) && (
            <>
              <label htmlFor="edge-proto-select" className="sr-only">
                Link Protocol
              </label>
              <select
                id="edge-proto-select"
                aria-label="Link Protocol"
                value={connectProtocol}
                onChange={(e) => setConnectProtocol(e.target.value as EdgeProtocol)}
                className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-[11px] max-w-[82px]"
              >
                <option value="gRPC">gRPC</option>
                <option value="HTTP/2">HTTP/2</option>
                <option value="EventStream">EventStream</option>
                <option value="WireGuard">WireGuard</option>
                <option value="SQL/TLS">SQL/TLS</option>
                <option value="OTLP">OTLP</option>
              </select>
            </>
          )}

          <button
            type="button"
            data-testid="canvas-smart-layout-btn"
            aria-label="Smart Layout Engine - organize nodes by tier and reduce edge crossings"
            title="Force-directed Smart Layout Engine: organize nodes by functional tier and minimize edge crossings"
            onClick={() => {
              pendingFitAfterLayoutRef.current = true;
              if (onSmartLayout) {
                onSmartLayout();
              } else {
                onAutoLayout();
              }
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Crosshair className="w-3 h-3 text-sky-500" />
            <span>Smart Layout</span>
          </button>

          {onToggleNetworkScan && (
            <button
              type="button"
              data-testid="canvas-network-scan-btn"
              aria-pressed={networkScanOpen}
              onClick={onToggleNetworkScan}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                networkScanOpen
                  ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <Radar className="w-3 h-3" />
              <span>Network Scan</span>
            </button>
          )}

          {onToggleCanvasExpanded && (
            <button
              type="button"
              data-testid="canvas-toggle-panels-btn"
              aria-label={canvasExpanded ? 'Show side panels' : 'Hide side panels'}
              aria-pressed={!canvasExpanded}
              onClick={onToggleCanvasExpanded}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                !canvasExpanded
                  ? 'bg-slate-900 dark:bg-sky-600 border-slate-900 dark:border-sky-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              <PanelLeft className="w-3 h-3" />
              <span>Panels</span>
            </button>
          )}
        </div>
      </div>

      {/* Live Resource Constraint & Step Functions Quota HUD Bar */}
      {constraintsReport && (
        <div
          data-testid="canvas-resource-constraints-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-900/95 text-[11px] shrink-0 z-20"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span
              data-testid="canvas-constraint-summary-pill"
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full font-mono font-semibold border ${
                constraintsReport.exceededCount > 0
                  ? 'bg-red-500/15 border-red-500/45 text-red-600 dark:text-red-300'
                  : constraintsReport.nearLimitCount > 0
                    ? 'bg-amber-500/15 border-amber-500/45 text-amber-700 dark:text-amber-300'
                    : 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
              }`}
            >
              {constraintsReport.exceededCount > 0
                ? `! ${constraintsReport.exceededCount} Quota Exceeded`
                : constraintsReport.nearLimitCount > 0
                  ? `~ ${constraintsReport.nearLimitCount} Near Limit`
                  : 'Cloud Quotas Healthy'}
              {constraintsReport.waivedCount > 0 ? ` (${constraintsReport.waivedCount} waived)` : ''}
            </span>

            {onChangeConstraintMode && (
              <div className="inline-flex items-center gap-0.5 p-0.5 rounded bg-slate-200/80 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700">
                {(
                  [
                    { id: 'interactive', label: 'Interactive' },
                    { id: 'diagnostics-only', label: 'Diagnostics Only' },
                    { id: 'strict-gate', label: 'Strict Gate' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    data-testid={`constraint-mode-${m.id}`}
                    aria-pressed={constraintMode === m.id}
                    onClick={() => onChangeConstraintMode(m.id)}
                    className={`px-1.5 py-0.5 rounded text-[10px] font-medium transition-colors whitespace-nowrap ${
                      constraintMode === m.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {onChangeSimulatedPayloadKb && (
              <label className="inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-700 dark:text-slate-300">
                <span>Payload:</span>
                <input
                  type="range"
                  aria-label="Simulated Payload KB"
                  data-testid="constraint-payload-slider"
                  min={32}
                  max={1024}
                  step={16}
                  value={simulatedPayloadKb}
                  onChange={(e) => onChangeSimulatedPayloadKb(Number(e.target.value))}
                  className="w-24 accent-sky-500"
                />
                <span className="tabular-nums font-semibold">{simulatedPayloadKb}KB</span>
              </label>
            )}

            {onChangeSimulatedTransitionsPerSec && (
              <label className="inline-flex items-center gap-1.5 font-mono text-[10px] text-slate-700 dark:text-slate-300">
                <span>StepFn TPS:</span>
                <input
                  type="range"
                  aria-label="Simulated Transitions Per Second"
                  data-testid="constraint-tps-slider"
                  min={100}
                  max={6000}
                  step={100}
                  value={simulatedTransitionsPerSec}
                  onChange={(e) => onChangeSimulatedTransitionsPerSec(Number(e.target.value))}
                  className="w-24 accent-sky-500"
                />
                <span className="tabular-nums font-semibold">{simulatedTransitionsPerSec}/s</span>
              </label>
            )}
          </div>
        </div>
      )}

      {/* Contextual Blueprint Diff Comparison Sub-Bar */}
      {diffModeActive && diffReport && (
        <div
          data-testid="blueprint-diff-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-sky-500/30 bg-sky-500/10 dark:bg-slate-900/95 text-xs shrink-0 z-20"
        >
          <div className="flex items-center gap-1.5 min-w-0">
            <label
              htmlFor="diff-baseline-select"
              className="font-semibold text-slate-800 dark:text-slate-200 text-[11px] whitespace-nowrap shrink-0"
            >
              Baseline:
            </label>
            <select
              id="diff-baseline-select"
              data-testid="diff-baseline-select"
              aria-label="Diff Baseline Version"
              value={selectedBaselineId}
              onChange={(e) => onSelectBaselineId(e.target.value)}
              className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono text-[11px] max-w-[190px] truncate"
            >
              {comparableVersions.map((ver) => (
                <option key={ver.id} value={ver.id}>
                  {ver.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              data-testid="save-diff-checkpoint-btn"
              onClick={onSaveCheckpoint}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-500 text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              <BookmarkPlus className="w-3 h-3 text-sky-500" />
              Snapshot
            </button>
          </div>

          <div
            data-testid="diff-summary-counts"
            className="flex items-center gap-1.5 font-mono tabular-nums text-[11px] whitespace-nowrap shrink-0"
          >
            <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
              +{diffReport.addedCount} added
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 dark:text-amber-400 font-semibold">
              ~{diffReport.modifiedCount} modified
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-red-700 dark:text-red-400 font-semibold">
              -{diffReport.removedCount} removed
            </span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-700 dark:text-slate-300">
              Δ {diffReport.monthlyCostDeltaUsd >= 0 ? '+' : '-'}
              {formatUsd(Math.abs(diffReport.monthlyCostDeltaUsd))}/mo
            </span>
          </div>
        </div>
      )}

      {/* Contextual Collaborative Design Review Markup Sub-Bar */}
      {(markupBarOpen || isMarkupTool) && (
        <div
          data-testid="canvas-markup-bar"
          className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-amber-500/30 bg-amber-50/85 dark:bg-slate-900/95 text-xs shrink-0 z-20"
        >
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-slate-800 dark:text-slate-100 text-[11px] whitespace-nowrap mr-1">
              Review Markup:
            </span>
            <button
              type="button"
              data-testid="markup-tool-arrow"
              aria-pressed={activeTool === 'markup-arrow'}
              onClick={() => activateMarkupTool('markup-arrow')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTool === 'markup-arrow'
                  ? 'bg-amber-600 border-amber-600 text-white font-semibold'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
              }`}
            >
              <PenTool className="w-3 h-3" />
              <span>Freehand Arrow (A)</span>
            </button>
            <button
              type="button"
              data-testid="markup-tool-sticky"
              aria-pressed={activeTool === 'markup-sticky'}
              onClick={() => activateMarkupTool('markup-sticky')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTool === 'markup-sticky'
                  ? 'bg-amber-600 border-amber-600 text-white font-semibold'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
              }`}
            >
              <StickyNote className="w-3 h-3" />
              <span>Sticky Note (N)</span>
            </button>
            <button
              type="button"
              data-testid="markup-tool-highlight"
              aria-pressed={activeTool === 'markup-highlight'}
              onClick={() => activateMarkupTool('markup-highlight')}
              className={`inline-flex items-center gap-1 px-2 py-0.5 rounded border text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                activeTool === 'markup-highlight'
                  ? 'bg-amber-600 border-amber-600 text-white font-semibold'
                  : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-amber-500'
              }`}
            >
              <Highlighter className="w-3 h-3" />
              <span>Highlight Area (R)</span>
            </button>

            <div className="w-px h-4 bg-slate-300 dark:bg-slate-700 mx-1" />

            <div
              role="group"
              aria-label="Markup ink color"
              className="inline-flex items-center gap-1.5"
            >
              {MARKUP_COLOR_LIST.map((swatch) => (
                <button
                  key={swatch.id}
                  type="button"
                  data-testid={`markup-color-${swatch.id}`}
                  aria-label={`Markup color ${swatch.label}`}
                  aria-pressed={markupColor === swatch.id}
                  onClick={() => setMarkupColor(swatch.id)}
                  className={`w-4 h-4 rounded-full ${swatch.swatchClass} transition-transform ${
                    markupColor === swatch.id
                      ? 'ring-2 ring-offset-1 ring-slate-900 dark:ring-white scale-110'
                      : 'opacity-70 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <span className="hidden xl:inline text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {markupArrows.length} arrow{markupArrows.length === 1 ? '' : 's'} ·{' '}
              {markupStickies.length} note{markupStickies.length === 1 ? '' : 's'} ·{' '}
              {markupHighlights.length} highlight{markupHighlights.length === 1 ? '' : 's'}
            </span>

            <button
              type="button"
              data-testid="markup-visibility-btn"
              aria-pressed={markupVisible}
              onClick={() => setMarkupVisible((v) => !v)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-sky-500 text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              {markupVisible ? <Eye className="w-3 h-3" /> : <EyeOff className="w-3 h-3" />}
              <span>{markupVisible ? 'Layer Visible' : 'Layer Hidden'}</span>
            </button>

            <button
              type="button"
              data-testid="markup-clear-btn"
              disabled={markupItems.length === 0}
              onClick={() => {
                setMarkupItems([]);
                setSelectedMarkupId(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 disabled:opacity-40 disabled:pointer-events-none text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              <Eraser className="w-3 h-3" />
              <span>Clear Markup</span>
            </button>
          </div>
        </div>
      )}

      {/* Contextual Multi-Node Bulk Configuration Sub-Bar (Zero Overlap with Canvas Nodes) */}
      {!diffModeActive && selectedNodesList.length >= 2 && (
        <CanvasBulkSelectionBar
          selectedNodes={selectedNodesList}
          totalNodeCount={blueprint.nodes.length}
          onApplyBulkPatch={(patch) => {
            if (onBulkConfigureNodes) {
              onBulkConfigureNodes(selectedNodeIds, patch);
            }
          }}
          onDeleteSelected={() => {
            const idsToRemove = [...selectedNodeIds];
            setSelectedNodeIds([]);
            onSelectNode(null);
            if (onDeleteNodes) {
              onDeleteNodes(idsToRemove);
            } else {
              for (const id of idsToRemove) {
                onDeleteNode(id);
              }
            }
          }}
          onSelectAll={() => {
            const allIds = blueprint.nodes.map((n) => n.id);
            setSelectedNodeIds(allIds);
            if (allIds[0]) onSelectNode(allIds[0]);
          }}
          onClearSelection={() => {
            setSelectedNodeIds([]);
          }}
        />
      )}

      {/* Infinite Miro / Draw.io Whiteboard Viewport */}
      <div
        ref={containerRef}
        data-testid="canvas-2d"
        data-node-count={blueprint.nodes.length}
        data-edge-count={blueprint.edges.length}
        data-heatmap-mode={diffModeActive ? 'off' : heatmapMode}
        data-diff-mode={diffModeActive ? 'active' : 'off'}
        data-over-budget-nodes={costSummary.overBudgetNodeIds.length}
        data-routing-style={routingStyle}
        data-clusters-visible={showClusters ? 'true' : 'false'}
        data-markup-count={markupItems.length}
        data-markup-visible={markupVisible ? 'true' : 'false'}
        data-security-hotspots={securityHotspotReport.totalCount}
        data-hotspots-open={hotspotsOpen ? 'true' : 'false'}
        data-selected-count={selectedNodeIds.length}
        data-telemetry-healthy={telemetrySummary.healthyCount}
        data-telemetry-degraded={telemetrySummary.degradedCount}
        data-telemetry-critical={telemetrySummary.criticalCount}
        data-active-tool={activeTool}
        onPointerDown={handlePointerDownBackground}
        onPointerMove={handlePointerMoveCanvas}
        onPointerUp={handlePointerUpCanvas}
        onWheel={handleWheelCanvas}
        onDragOver={(e) => e.preventDefault()}
        onDrop={handleDrop}
        className={`relative flex-1 w-full h-full overflow-hidden bg-slate-50 dark:bg-slate-950 ${
          isPanning
            ? 'cursor-grabbing'
            : activeTool === 'pan'
              ? 'cursor-grab'
              : activeTool === 'box-select' || activeTool === 'connect' || isMarkupTool
                ? 'cursor-crosshair'
                : 'cursor-default'
        }`}
        style={{
          backgroundImage:
            'radial-gradient(rgba(100, 116, 139, 0.28) 1.15px, transparent 1.15px)',
          backgroundSize: `${dotStep}px ${dotStep}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
        }}
      >
        {/* Floating Left Miro/Draw.io Tool Rail */}
        <div
          data-canvas-ui="true"
          data-testid="whiteboard-tool-rail"
          role="toolbar"
          aria-label="Diagram Whiteboard Tools"
          className="absolute top-3 left-3 z-20 flex flex-col gap-1 p-1 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-md backdrop-blur-xs"
        >
          <button
            type="button"
            aria-label="Select and drag nodes (V)"
            title="Select & Move (V) - drag empty space to draw selection box"
            aria-pressed={activeTool === 'select'}
            onClick={() => {
              setActiveTool('select');
              setConnectSourceId(null);
            }}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'select'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <MousePointer2 className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="rail-box-select-btn"
            aria-label="Selection box marquee tool (B)"
            title="Selection Box (B) - draw rectangle over multiple nodes"
            aria-pressed={activeTool === 'box-select'}
            onClick={() => {
              setActiveTool((prev) => (prev === 'box-select' ? 'select' : 'box-select'));
              setConnectSourceId(null);
            }}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'box-select'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 16 16"
              className="w-4 h-4"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
            >
              <rect x="2" y="2" width="12" height="12" rx="2" strokeDasharray="2.5 2" />
              <path
                d="M9.2 9.2L13.5 10.8L11.2 11.7L10.3 14L9.2 9.2Z"
                fill="currentColor"
                stroke="none"
              />
            </svg>
          </button>

          <button
            type="button"
            aria-label="Pan canvas hand tool (H)"
            title="Pan Canvas (H)"
            aria-pressed={activeTool === 'pan'}
            onClick={() => {
              setActiveTool('pan');
              setConnectSourceId(null);
            }}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'pan'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Hand className="w-4 h-4" />
          </button>

          <button
            type="button"
            aria-label="Connect nodes tool (C)"
            title="Connect Nodes (C)"
            aria-pressed={activeTool === 'connect'}
            onClick={() => setActiveTool('connect')}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'connect'
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Spline className="w-4 h-4" />
          </button>

          <div className="h-px bg-slate-200 dark:bg-slate-800 my-0.5" />

          <button
            type="button"
            data-testid="rail-markup-arrow-btn"
            aria-label="Draw freehand review arrow (A)"
            title="Draw Freehand Arrow (A)"
            aria-pressed={activeTool === 'markup-arrow'}
            onClick={() => activateMarkupTool('markup-arrow')}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'markup-arrow'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <PenTool className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="rail-markup-sticky-btn"
            aria-label="Place review sticky note (N)"
            title="Place Sticky Note (N)"
            aria-pressed={activeTool === 'markup-sticky'}
            onClick={() => activateMarkupTool('markup-sticky')}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'markup-sticky'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <StickyNote className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="rail-markup-highlight-btn"
            aria-label="Draw labeled highlight area (R)"
            title="Draw Highlight Area (R)"
            aria-pressed={activeTool === 'markup-highlight'}
            onClick={() => activateMarkupTool('markup-highlight')}
            className={`p-2 rounded-md transition-colors ${
              activeTool === 'markup-highlight'
                ? 'bg-amber-600 text-white'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Highlighter className="w-4 h-4" />
          </button>

          <div className="h-px bg-slate-200 dark:bg-slate-800 my-0.5" />

          <button
            type="button"
            data-testid="toggle-cloud-zones-btn"
            aria-label="Toggle cloud provider boundaries"
            title={showClusters ? 'Hide Cloud Provider Zones' : 'Show Cloud Provider Zones'}
            aria-pressed={showClusters}
            onClick={() => setShowClusters((v) => !v)}
            className={`p-2 rounded-md transition-colors ${
              showClusters
                ? 'bg-slate-900 dark:bg-sky-500/20 text-white dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Layers className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="toggle-routing-style-btn"
            aria-label={`Switch connector routing (current: ${routingStyle})`}
            title={
              routingStyle === 'orthogonal'
                ? 'Connectors: Orthogonal Elbows (Click for Curved)'
                : 'Connectors: Smooth Curved (Click for Orthogonal)'
            }
            aria-pressed={routingStyle === 'orthogonal'}
            onClick={() =>
              setRoutingStyle((prev) => (prev === 'orthogonal' ? 'curved' : 'orthogonal'))
            }
            className={`p-2 rounded-md transition-colors ${
              routingStyle === 'orthogonal'
                ? 'bg-slate-900 dark:bg-sky-500/20 text-white dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Waypoints className="w-4 h-4" />
          </button>

          <button
            type="button"
            data-testid="toggle-snap-grid-btn"
            aria-label="Toggle magnetic snap to grid"
            title={snapEnabled ? 'Snap to Grid: On' : 'Snap to Grid: Off'}
            aria-pressed={snapEnabled}
            onClick={() => setSnapEnabled((v) => !v)}
            className={`p-2 rounded-md transition-colors ${
              snapEnabled
                ? 'bg-slate-900 dark:bg-sky-500/20 text-white dark:text-sky-300'
                : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
            }`}
          >
            <Magnet className="w-4 h-4" />
          </button>

          {onToggleCanvasExpanded && (
            <>
              <div className="h-px bg-slate-200 dark:bg-slate-800 my-0.5" />
              <button
                type="button"
                data-testid="toggle-expand-canvas-btn"
                aria-label={
                  canvasExpanded ? 'Show palette and inspector panels' : 'Expand canvas full width'
                }
                title={canvasExpanded ? 'Restore Side Panels' : 'Focus Full Whiteboard'}
                aria-pressed={canvasExpanded}
                onClick={onToggleCanvasExpanded}
                className={`p-2 rounded-md transition-colors ${
                  canvasExpanded
                    ? 'bg-sky-600 text-white'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                {canvasExpanded ? (
                  <Minimize2 className="w-4 h-4" />
                ) : (
                  <Maximize2 className="w-4 h-4" />
                )}
              </button>
            </>
          )}
        </div>

        {/* Transformed Infinite World Layer */}
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
          }}
          className="absolute top-0 left-0 w-0 h-0 overflow-visible"
        >
          {/* SVG Layer: Cloud Provider Zones + Heatmap Halos + Smart Alignment Guides + Connectors */}
          <svg
            className="overflow-visible pointer-events-none"
            width="1"
            height="1"
            style={{ position: 'absolute', top: 0, left: 0 }}
          >
            <defs>
              <marker
                id="arrow-nominal"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
              </marker>
              <marker
                id="arrow-selected"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="7"
                markerHeight="7"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
              </marker>
              <marker
                id="arrow-critical"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#ef4444" />
              </marker>
              <marker
                id="arrow-policy"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#f43f5e" />
              </marker>
              <marker
                id="arrow-heat-cool"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
              </marker>
              <marker
                id="arrow-heat-moderate"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#0284c7" />
              </marker>
              <marker
                id="arrow-heat-warm"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
              </marker>
              <marker
                id="arrow-heat-hot"
                viewBox="0 0 10 10"
                refX="9"
                refY="5"
                markerWidth="6.5"
                markerHeight="6.5"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
              </marker>
              <radialGradient id="heat-halo-cool" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#10b981" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#10b981" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="heat-halo-moderate" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.34" />
                <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="heat-halo-warm" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#f59e0b" stopOpacity="0.44" />
                <stop offset="100%" stopColor="#f59e0b" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="heat-halo-compliance-warm" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#eab308" stopOpacity="0.48" />
                <stop offset="100%" stopColor="#eab308" stopOpacity="0" />
              </radialGradient>
              <radialGradient id="heat-halo-hot" cx="50%" cy="50%" r="50%">
                <stop offset="0%" stopColor="#ef4444" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#ef4444" stopOpacity="0" />
              </radialGradient>
            </defs>

            {/* Cloud Provider VPC / Architectural Boundary Swimlanes */}
            {providerClusters.map((cluster) => {
              const regionSummary =
                cluster.regions.length > 1
                  ? `${cluster.regions[0]} +${cluster.regions.length - 1}`
                  : cluster.regions[0] ?? 'global';
              const headerText = `${cluster.shortLabel} · ${regionSummary} (${cluster.nodeCount})`;
              const headerRectW = Math.min(
                cluster.width - 24,
                Math.max(120, headerText.length * 6.6 + 18),
              );
              return (
                <g key={`cluster-${cluster.provider}`} data-testid={`cloud-zone-${cluster.provider}`}>
                  <rect
                    x={cluster.x}
                    y={cluster.y}
                    width={cluster.width}
                    height={cluster.height}
                    rx={14}
                    fill={cluster.accentHex}
                    fillOpacity={0.055}
                    stroke={cluster.accentHex}
                    strokeOpacity={0.55}
                    strokeWidth={1.6}
                    strokeDasharray="7 5"
                  />
                  <rect
                    x={cluster.x + 12}
                    y={cluster.y + 8}
                    width={headerRectW}
                    height={22}
                    rx={5}
                    fill={cluster.accentHex}
                    fillOpacity={0.14}
                  />
                  <text
                    x={cluster.x + 20}
                    y={cluster.y + 22.5}
                    fill={cluster.accentHex}
                    className="text-[11px] font-semibold font-mono select-none"
                  >
                    {headerText}
                  </text>
                </g>
              );
            })}

            {/* Radial Thermal & Compliance Heatmap Halos */}
            {heatmap.active &&
              blueprint.nodes.map((node) => {
                const nodeHeat = heatmap.nodesById[node.id];
                if (!nodeHeat) return null;
                const haloGradId =
                  nodeHeat.mode === 'compliance' && nodeHeat.band === 'warm'
                    ? 'heat-halo-compliance-warm'
                    : `heat-halo-${nodeHeat.band}`;
                return (
                  <ellipse
                    key={`halo-${node.id}`}
                    cx={node.x + CANVAS_NODE_WIDTH / 2}
                    cy={node.y + CANVAS_NODE_HEIGHT / 2}
                    rx={CANVAS_NODE_WIDTH * (nodeHeat.band === 'hot' ? 0.82 : 0.7)}
                    ry={CANVAS_NODE_HEIGHT * (nodeHeat.band === 'hot' ? 1.12 : 0.9)}
                    fill={`url(#${haloGradId})`}
                  />
                );
              })}

            {/* Security Hotspots Vector Perimeter Reticles & Exposed Connector Highlights */}
            {!diffModeActive && (
              <SecurityHotspotsSvgLayer
                nodes={blueprint.nodes}
                edges={blueprint.edges}
                report={securityHotspotReport}
                routingStyle={routingStyle}
                active={hotspotsOpen}
                focusedHotspotId={focusedHotspotId}
              />
            )}

            {/* Smart Magnetic Alignment Guides while dragging */}
            {alignmentGuides.map((guide, idx) =>
              guide.axis === 'x' ? (
                <line
                  key={`guide-x-${idx}`}
                  x1={guide.position}
                  y1={guide.start}
                  x2={guide.position}
                  y2={guide.end}
                  stroke="#0ea5e9"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
              ) : (
                <line
                  key={`guide-y-${idx}`}
                  x1={guide.start}
                  y1={guide.position}
                  x2={guide.end}
                  y2={guide.position}
                  stroke="#0ea5e9"
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
              ),
            )}

            {/* Architecture Connectors (Orthogonal Draw.io Elbows or Curved Miro Bezier) */}
            {diffModeActive && diffReport
              ? diffReport.edges.map((edgeEntry) => {
                  const edge = edgeEntry.renderEdge;
                  const src = renderedNodeById.get(edge.source);
                  const dst = renderedNodeById.get(edge.target);
                  if (!src || !dst) return null;

                  const { sourceSide, targetSide } = chooseBestPorts(
                    src,
                    dst,
                    CANVAS_NODE_WIDTH,
                    CANVAS_NODE_HEIGHT,
                  );
                  const routed = buildConnectorPath(
                    getPortPosition(src, sourceSide, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT),
                    getPortPosition(dst, targetSide, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT),
                    sourceSide,
                    targetSide,
                    routingStyle,
                  );

                  const stroke =
                    edgeEntry.status === 'added'
                      ? '#10b981'
                      : edgeEntry.status === 'removed'
                        ? '#ef4444'
                        : edgeEntry.status === 'modified'
                          ? '#f59e0b'
                          : '#64748b';

                  const marker =
                    edgeEntry.status === 'added'
                      ? 'url(#arrow-heat-cool)'
                      : edgeEntry.status === 'removed'
                        ? 'url(#arrow-heat-hot)'
                        : edgeEntry.status === 'modified'
                          ? 'url(#arrow-heat-warm)'
                          : 'url(#arrow-nominal)';

                  const label =
                    edgeEntry.status === 'added'
                      ? `+ ${edge.protocol}`
                      : edgeEntry.status === 'removed'
                        ? `- ${edge.protocol}`
                        : edgeEntry.status === 'modified'
                          ? `~ ${edgeEntry.beforeProtocol}→${edgeEntry.afterProtocol}`
                          : edge.protocol;

                  const plateW = Math.max(46, label.length * 6.5 + 14);

                  return (
                    <g key={edgeEntry.key} opacity={edgeEntry.status === 'unchanged' ? 0.45 : 1}>
                      <path
                        d={routed.pathD}
                        fill="none"
                        stroke={stroke}
                        strokeWidth={edgeEntry.status === 'unchanged' ? 1.5 : 2.5}
                        strokeDasharray={
                          edgeEntry.status === 'removed'
                            ? '6 4'
                            : edge.sync
                              ? undefined
                              : '5 4'
                        }
                        markerEnd={marker}
                      />
                      <rect
                        x={routed.labelX - plateW / 2}
                        y={routed.labelY - 10}
                        width={plateW}
                        height={18}
                        rx={4}
                        className="fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700"
                        strokeWidth={1}
                      />
                      <text
                        x={routed.labelX}
                        y={routed.labelY + 2.5}
                        textAnchor="middle"
                        className="fill-slate-700 dark:fill-slate-200 text-[10px] font-mono select-none"
                      >
                        {label}
                      </text>
                    </g>
                  );
                })
              : blueprint.edges.map((edge: ArchEdge) => {
                  const src = blueprint.nodes.find((n) => n.id === edge.source);
                  const dst = blueprint.nodes.find((n) => n.id === edge.target);
                  if (!src || !dst) return null;

                  const { sourceSide, targetSide } = chooseBestPorts(
                    src,
                    dst,
                    CANVAS_NODE_WIDTH,
                    CANVAS_NODE_HEIGHT,
                  );
                  const routed = buildConnectorPath(
                    getPortPosition(src, sourceSide, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT),
                    getPortPosition(dst, targetSide, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT),
                    sourceSide,
                    targetSide,
                    routingStyle,
                  );

                  const isSelectedEdge = selectedEdgeId === edge.id;
                  const edgeHeat = heatmap.active ? heatmap.edgesById[edge.id] : undefined;
                  const isPolicyViolatingEdge = complianceReport.violatingEdgeIds.includes(
                    edge.id,
                  );
                  const isCritPath =
                    perfReport.criticalPathNodeIds.includes(edge.source) &&
                    perfReport.criticalPathNodeIds.includes(edge.target);

                  const edgeStroke = isSelectedEdge
                    ? '#0284c7'
                    : edgeHeat
                      ? edgeHeat.strokeHex
                      : isPolicyViolatingEdge
                        ? '#f43f5e'
                        : isCritPath
                          ? '#ef4444'
                          : '#64748b';

                  const edgeStrokeWidth = isSelectedEdge
                    ? 3
                    : edgeHeat
                      ? edgeHeat.band === 'hot'
                        ? 2.8
                        : edgeHeat.band === 'warm'
                          ? 2.3
                          : 1.9
                      : isPolicyViolatingEdge
                        ? 2.6
                        : isCritPath
                          ? 2.2
                          : 1.75;

                  const edgeMarker = isSelectedEdge
                    ? 'url(#arrow-selected)'
                    : edgeHeat
                      ? `url(#arrow-heat-${edgeHeat.band})`
                      : isPolicyViolatingEdge
                        ? 'url(#arrow-policy)'
                        : isCritPath
                          ? 'url(#arrow-critical)'
                          : 'url(#arrow-nominal)';

                  const labelText = edgeHeat?.routeBadge
                    ? edgeHeat.routeBadge
                    : isPolicyViolatingEdge
                      ? `${edge.protocol} !`
                      : edge.protocol;
                  const plateW = Math.max(46, labelText.length * 6.2 + 16);

                  const edgePlateClass = isSelectedEdge
                    ? 'fill-sky-600 stroke-sky-500'
                    : edgeHeat
                      ? edgeHeat.band === 'hot'
                        ? 'fill-red-50 dark:fill-red-950/95 stroke-red-500'
                        : edgeHeat.band === 'warm'
                          ? 'fill-amber-50 dark:fill-amber-950/95 stroke-amber-500'
                          : edgeHeat.band === 'moderate'
                            ? 'fill-sky-50 dark:fill-sky-950/95 stroke-sky-500'
                            : 'fill-emerald-50 dark:fill-emerald-950/95 stroke-emerald-500'
                      : isPolicyViolatingEdge
                        ? 'fill-rose-50 dark:fill-rose-950 stroke-rose-400'
                        : 'fill-white dark:fill-slate-900 stroke-slate-300 dark:stroke-slate-700';

                  const edgeTextClass = isSelectedEdge
                    ? 'fill-white text-[10px] font-mono font-semibold select-none'
                    : edgeHeat
                      ? edgeHeat.band === 'hot'
                        ? 'fill-red-700 dark:fill-red-300 text-[10px] font-mono font-semibold select-none'
                        : edgeHeat.band === 'warm'
                          ? 'fill-amber-800 dark:fill-amber-300 text-[10px] font-mono font-semibold select-none'
                          : edgeHeat.band === 'moderate'
                            ? 'fill-sky-700 dark:fill-sky-300 text-[10px] font-mono font-semibold select-none'
                            : 'fill-emerald-700 dark:fill-emerald-300 text-[10px] font-mono font-semibold select-none'
                      : isPolicyViolatingEdge
                        ? 'fill-rose-600 dark:fill-rose-300 text-[10px] font-mono font-semibold select-none'
                        : 'fill-slate-700 dark:fill-slate-300 text-[10px] font-mono select-none';

                  return (
                    <g
                      key={edge.id}
                      data-testid={`canvas-edge-${edge.id}`}
                      data-heatmap-band={edgeHeat ? edgeHeat.band : 'none'}
                      data-crosses-border={edgeHeat?.crossesCountryBorder ? 'true' : 'false'}
                      data-unencrypted-transit={edgeHeat?.isUnencryptedTransit ? 'true' : 'false'}
                    >
                      {/* Wide invisible click hit target for selecting edges directly on canvas */}
                      <path
                        d={routed.pathD}
                        fill="none"
                        stroke="transparent"
                        strokeWidth={14}
                        style={{ pointerEvents: 'stroke', cursor: 'pointer' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          onSelectNode(null);
                        }}
                      />
                      <path
                        d={routed.pathD}
                        fill="none"
                        stroke={edgeStroke}
                        strokeWidth={edgeStrokeWidth}
                        strokeDasharray={
                          edgeHeat?.crossesCountryBorder && edgeHeat.band === 'hot'
                            ? '7 4'
                            : isPolicyViolatingEdge
                              ? '6 3'
                              : edge.sync
                                ? undefined
                                : '6 4'
                        }
                        markerEnd={edgeMarker}
                      />
                      <rect
                        data-testid={`canvas-edge-badge-${edge.id}`}
                        x={routed.labelX - plateW / 2}
                        y={routed.labelY - 10}
                        width={plateW}
                        height={18}
                        rx={4}
                        className={edgePlateClass}
                        strokeWidth={edgeHeat ? 1.3 : 1}
                        style={{ pointerEvents: 'all', cursor: 'pointer' }}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedEdgeId(edge.id);
                          onSelectNode(null);
                        }}
                      />
                      <text
                        x={routed.labelX}
                        y={routed.labelY + 2.5}
                        textAnchor="middle"
                        className={edgeTextClass}
                      >
                        {labelText}
                      </text>
                    </g>
                  );
                })}

            {/* Live Rubber-Band Draft Connector when dragging from a node port */}
            {draftWire &&
              (() => {
                const src = blueprint.nodes.find((n) => n.id === draftWire.sourceId);
                if (!src) return null;
                const startPt = getPortPosition(
                  src,
                  draftWire.sourceSide,
                  CANVAS_NODE_WIDTH,
                  CANVAS_NODE_HEIGHT,
                );
                const endTarget = draftWire.hoverTargetId
                  ? blueprint.nodes.find((n) => n.id === draftWire.hoverTargetId)
                  : null;
                const endSide: PortSide = endTarget
                  ? chooseBestPorts(src, endTarget, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT)
                      .targetSide
                  : 'left';
                const endPt = endTarget
                  ? getPortPosition(endTarget, endSide, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT)
                  : draftWire.cursor;
                const preview = buildConnectorPath(
                  startPt,
                  endPt,
                  draftWire.sourceSide,
                  endSide,
                  routingStyle,
                );
                return (
                  <path
                    d={preview.pathD}
                    fill="none"
                    stroke="#0284c7"
                    strokeWidth={2.4}
                    strokeDasharray="6 4"
                    markerEnd="url(#arrow-selected)"
                  />
                );
              })()}

            {/* Multi-Node Group Selection Bounding Frame */}
            {groupSelectionBounds && (
              <rect
                data-testid="canvas-multi-selection-bounds"
                x={groupSelectionBounds.x}
                y={groupSelectionBounds.y}
                width={groupSelectionBounds.width}
                height={groupSelectionBounds.height}
                rx={14}
                fill="#0ea5e9"
                fillOpacity={0.045}
                stroke="#0284c7"
                strokeWidth={1.6}
                strokeDasharray="6 4"
              />
            )}

            {/* Live Selection-Box Marquee Rectangle */}
            {normalizedDraftBox &&
              (normalizedDraftBox.width >= 3 || normalizedDraftBox.height >= 3) && (
                <rect
                  data-testid="canvas-selection-box"
                  x={normalizedDraftBox.x}
                  y={normalizedDraftBox.y}
                  width={normalizedDraftBox.width}
                  height={normalizedDraftBox.height}
                  rx={4}
                  fill="#0ea5e9"
                  fillOpacity={0.12}
                  stroke="#0284c7"
                  strokeWidth={1.6}
                  strokeDasharray="5 3"
                />
              )}
          </svg>

          {/* Markup Layer Backplane: Translucent Labeled Highlight Regions */}
          {markupVisible && (
            <CanvasMarkupHighlights
              items={markupHighlights}
              draftHighlight={draftHighlight}
              selectedMarkupId={selectedMarkupId}
              markupToolActive={isMarkupTool}
              onSelectMarkup={(id) => {
                setSelectedMarkupId(id);
                setSelectedEdgeId(null);
                onSelectNode(null);
              }}
              onStartDragMarkup={handleStartDragMarkup}
              onUpdateHighlight={(id, patch) => handleUpdateMarkupItem(id, patch)}
              onDeleteMarkup={handleDeleteMarkupItem}
            />
          )}

          {/* Visual Architecture Diagram Nodes */}
          {renderedNodeEntries.map(({ node, diffEntry }) => {
            const isRemovedGhost = diffEntry?.status === 'removed';
            const prov = PROVIDER_META[node.provider];
            const metric = metricByNodeId.get(node.id);
            const nodeHeat = heatmap.active ? heatmap.nodesById[node.id] : undefined;
            const budgetAlert = !isRemovedGhost ? costSummary.alertsByNodeId[node.id] ?? null : null;
            const isOverBudget = Boolean(budgetAlert);
            const nodeViolations = !isRemovedGhost
              ? complianceReport.violationsByNodeId[node.id] ?? []
              : [];
            const hasCriticalViolation = nodeViolations.some((v) => v.severity === 'critical');
            const hasAnyViolation = nodeViolations.length > 0;
            const stage = resolveNodeEnvironmentStage(node);
            const isSelected = selectedNodeId === node.id;
            const isMultiSelected = !isRemovedGhost && multiSelectedIdSet.has(node.id);
            const isVisuallySelected = isSelected || isMultiSelected;
            const isConnectOrigin = connectSourceId === node.id;
            const isDraftTarget = draftWire?.hoverTargetId === node.id;
            const telBadge = !isRemovedGhost
              ? telemetrySummary.badgesByNodeId[node.id] ?? null
              : null;
            const topConstraint =
              !isRemovedGhost && constraintsReport
                ? constraintsReport.topConstraintByNodeId[node.id] ?? null
                : null;
            const hasConstraintWarning =
              Boolean(topConstraint) &&
              !topConstraint!.waived &&
              (topConstraint!.status === 'exceeded' || topConstraint!.status === 'near-limit');

            const nodeHotspots = !isRemovedGhost
              ? securityHotspotReport.hotspotsByNodeId[node.id] ?? []
              : [];
            const topNodeHotspot = nodeHotspots[0] ?? null;
            const isPolicyOrDataHeatMode =
              nodeHeat?.mode === 'compliance' || nodeHeat?.mode === 'data-compliance';
            const complianceHeatState =
              nodeHeat?.mode === 'compliance'
                ? nodeHeat.band === 'hot'
                  ? 'violation'
                  : nodeHeat.band === 'warm'
                    ? 'warning'
                    : 'compliant'
                : 'off';
            const dataComplianceHeatState =
              nodeHeat?.mode === 'data-compliance'
                ? nodeHeat.band === 'hot'
                  ? 'violation'
                  : nodeHeat.band === 'warm'
                    ? 'warning'
                    : 'compliant'
                : 'off';

            const activeHeatSurfaceClass = nodeHeat
              ? isPolicyOrDataHeatMode
                ? COMPLIANCE_HEAT_SURFACE_CLASS[nodeHeat.band]
                : HEATMAP_SURFACE_CLASS[nodeHeat.band]
              : '';

            const surfaceAndBorderClass = isDraftTarget
              ? 'bg-sky-50 dark:bg-sky-950/70 border-2 border-sky-500 ring-4 ring-sky-500/25 shadow-md'
              : diffEntry
                ? `${DIFF_SURFACE_CLASS[diffEntry.status]} ${
                    isVisuallySelected ? 'ring-2 ring-sky-500' : ''
                  }`
                : nodeHeat
                  ? `${activeHeatSurfaceClass} ${
                      isVisuallySelected ? 'ring-2 ring-sky-500' : ''
                    }`
                  : hasConstraintWarning && topConstraint!.status === 'exceeded'
                    ? `bg-red-50/95 dark:bg-red-950/65 border-2 border-red-500 constraint-exceeded-pulse ${
                        isVisuallySelected ? 'ring-2 ring-sky-500' : 'ring-2 ring-red-500/40'
                      }`
                    : hasConstraintWarning && topConstraint!.status === 'near-limit'
                      ? `bg-amber-50/95 dark:bg-amber-950/60 border-2 border-amber-500 ${
                          isVisuallySelected ? 'ring-2 ring-sky-500' : 'ring-1 ring-amber-500/35'
                        }`
                      : isOverBudget
                        ? `bg-red-50/95 dark:bg-red-950/65 border-2 border-red-500 ${
                            isVisuallySelected ? 'ring-2 ring-sky-500' : 'ring-2 ring-red-500/30'
                          }`
                    : `bg-white dark:bg-slate-900 border ${
                        isVisuallySelected
                          ? 'border-sky-500 ring-2 ring-sky-500/35 shadow-md'
                          : hasCriticalViolation
                            ? 'border-rose-500 ring-2 ring-rose-500/30 shadow-xs'
                            : hasAnyViolation
                              ? 'border-amber-500 ring-2 ring-amber-500/25 shadow-xs'
                              : metric?.status === 'bottleneck'
                                ? 'border-red-500/80 shadow-xs'
                                : metric?.status === 'elevated'
                                  ? 'border-amber-500/70 shadow-xs'
                                  : 'border-slate-200 dark:border-slate-700/90 hover:border-sky-400 dark:hover:border-sky-500/70 shadow-xs'
                      }`;

            const replicaPips = Math.min(6, Math.max(1, node.replicas));

            return (
              <div
                key={node.id}
                data-testid={`canvas-node-${node.id}`}
                data-multi-selected={isMultiSelected ? 'true' : 'false'}
                data-telemetry-status={telBadge ? telBadge.level : 'none'}
                data-compliance-flagged={hasAnyViolation ? 'true' : 'false'}
                data-budget-exceeded={isOverBudget ? 'true' : 'false'}
                data-heatmap-band={nodeHeat ? nodeHeat.band : 'none'}
                data-compliance-heat={complianceHeatState}
                data-data-compliance-heat={dataComplianceHeatState}
                data-security-hotspot-count={nodeHotspots.length}
                data-constraint-status={topConstraint ? (topConstraint.waived ? 'waived' : topConstraint.status) : 'none'}
                data-constraint-rule={topConstraint?.ruleCode ?? 'none'}
                data-diff-status={diffEntry ? diffEntry.status : 'off'}
                onPointerDown={(e) => handlePointerDownNode(e, node, Boolean(isRemovedGhost))}
                onClick={(e) => {
                  if (isMarkupTool || activeTool === 'box-select') return;
                  e.stopPropagation();
                  if (activeTool === 'connect' && !isRemovedGhost) return;
                  setSelectedEdgeId(null);
                  setSelectedMarkupId(null);
                  onSelectNode(node.id);
                }}
                style={{
                  transform: `translate(${node.x}px, ${node.y}px)`,
                  width: `${CANVAS_NODE_WIDTH}px`,
                  height: `${CANVAS_NODE_HEIGHT}px`,
                }}
                className={`group absolute top-0 left-0 rounded-xl ${surfaceAndBorderClass} p-2.5 flex items-center gap-2.5 ${
                  isRemovedGhost
                    ? 'cursor-pointer'
                    : activeTool === 'pan'
                      ? 'cursor-grab'
                      : activeTool === 'box-select' || activeTool === 'connect' || isMarkupTool
                        ? 'cursor-crosshair'
                        : 'cursor-grab active:cursor-grabbing'
                } transition-shadow`}
              >
                {/* Dynamic Performance Telemetry Status Badge ('Healthy' | 'Degraded' | 'Critical') */}
                {telBadge && !diffEntry && (
                  <span
                    data-testid={`node-telemetry-badge-${node.id}`}
                    data-telemetry-level={telBadge.level}
                    title={telBadge.summary}
                    className={`absolute -top-2.5 left-3 z-20 inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono tabular-nums font-semibold shadow-xs select-none whitespace-nowrap ${
                      telBadge.level === 'critical'
                        ? 'bg-red-600 border-red-700 text-white'
                        : telBadge.level === 'degraded'
                          ? 'bg-amber-50 dark:bg-amber-950/95 border-amber-300 dark:border-amber-700/85 text-amber-800 dark:text-amber-300'
                          : 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-300 dark:border-emerald-700/85 text-emerald-800 dark:text-emerald-300'
                    }`}
                  >
                    {telBadge.label}
                  </span>
                )}

                {/* Color-Coded Performance Intensity / Data Compliance Marker OR Security Hotspot Badge */}
                {nodeHeat && nodeHeat.markerBadge && !diffEntry && !hotspotsOpen ? (
                  <span
                    data-testid={
                      nodeHeat.mode === 'data-compliance'
                        ? `node-data-compliance-marker-${node.id}`
                        : `node-performance-marker-${node.id}`
                    }
                    data-marker-band={nodeHeat.band}
                    title={
                      nodeHeat.reasons?.length
                        ? nodeHeat.reasons.join(' • ')
                        : `${node.name}: ${nodeHeat.markerBadge}`
                    }
                    className={`absolute -top-2.5 right-3 z-20 inline-flex items-center px-1.5 py-0.5 rounded border text-[9px] font-mono tabular-nums font-semibold shadow-xs select-none whitespace-nowrap ${
                      nodeHeat.band === 'hot'
                        ? 'bg-red-600 border-red-700 text-white'
                        : nodeHeat.band === 'warm'
                          ? 'bg-amber-50 dark:bg-amber-950/95 border-amber-400 dark:border-amber-700 text-amber-900 dark:text-amber-200'
                          : nodeHeat.band === 'moderate'
                            ? 'bg-sky-50 dark:bg-sky-950/95 border-sky-400 dark:border-sky-700 text-sky-900 dark:text-sky-200'
                            : 'bg-emerald-50 dark:bg-emerald-950/95 border-emerald-400 dark:border-emerald-700 text-emerald-900 dark:text-emerald-200'
                    }`}
                  >
                    {nodeHeat.markerBadge}
                  </span>
                ) : (
                  topNodeHotspot &&
                  !diffEntry &&
                  (hotspotsOpen || topNodeHotspot.severity !== 'medium') && (
                    <button
                      type="button"
                      data-testid={`node-hotspot-badge-${node.id}`}
                      aria-label={`${nodeHotspots.length} security hotspot${nodeHotspots.length === 1 ? '' : 's'} on ${node.name} - click to inspect`}
                      title={`${topNodeHotspot.code}: ${topNodeHotspot.title} (Risk ${topNodeHotspot.riskScore})`}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setHotspotsOpen(true);
                        setFocusedHotspotId(topNodeHotspot.id);
                        onSelectNode(node.id);
                      }}
                      className={`absolute -top-2.5 right-3 z-20 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono tabular-nums font-bold shadow-xs transition-transform hover:scale-105 whitespace-nowrap ${
                        topNodeHotspot.severity === 'critical'
                          ? 'bg-red-600 border-red-700 text-white'
                          : topNodeHotspot.severity === 'high'
                            ? 'bg-orange-600 border-orange-700 text-white'
                            : 'bg-yellow-400 border-yellow-500 text-slate-950'
                      }`}
                    >
                      <Flame className="w-2.5 h-2.5 shrink-0" />
                      <span>
                        {nodeHotspots.length > 1
                          ? `${nodeHotspots.length} HS`
                          : topNodeHotspot.code}
                      </span>
                    </button>
                  )
                )}

                {/* Live Resource Constraint / Step Functions Quota Badge */}
                {topConstraint && !diffEntry && (hasConstraintWarning || topConstraint.waived) && (
                  <button
                    type="button"
                    data-testid={`node-constraint-badge-${node.id}`}
                    title={`${topConstraint.explanation} (${topConstraint.mitigationLabel})`}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectNode(node.id);
                      setFocusedConstraintNodeId((prev) => (prev === node.id ? null : node.id));
                    }}
                    className={`absolute -bottom-2.5 right-3 z-20 inline-flex items-center gap-1 px-1.5 py-0.5 rounded border text-[9px] font-mono tabular-nums font-bold shadow-xs transition-transform hover:scale-105 whitespace-nowrap ${
                      topConstraint.waived
                        ? 'bg-slate-700 border-slate-500 text-slate-200'
                        : topConstraint.status === 'exceeded'
                          ? 'bg-red-600 border-red-700 text-white'
                          : 'bg-amber-400 border-amber-500 text-slate-950'
                    }`}
                  >
                    <span>{topConstraint.waived ? `${topConstraint.ruleCode} Waived` : topConstraint.shortBadge}</span>
                  </button>
                )}

                {/* Draw.io Interactive 4-Side Connection Ports */}
                {!isRemovedGhost &&
                  PORTS.map((port) => (
                    <button
                      key={port.side}
                      type="button"
                      data-port-handle="true"
                      data-testid={`node-port-${node.id}-${port.side}`}
                      aria-label={`Drag connector from ${node.name} ${port.side} port`}
                      title="Drag to connect to another service"
                      onPointerDown={(e) => handlePointerDownPort(e, node, port.side)}
                      className={`absolute ${port.posClass} w-3 h-3 rounded-full bg-white dark:bg-slate-900 border-2 border-sky-500 hover:scale-125 hover:bg-sky-500 transition-all z-10 cursor-crosshair ${
                        isSelected || activeTool === 'connect' || Boolean(draftWire)
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    />
                  ))}

                {/* Prominent Architectural Vector Symbol Tile */}
                <div
                  className="w-11 h-11 rounded-lg flex items-center justify-center shrink-0 border"
                  style={{
                    backgroundColor: `${prov.accentHex}18`,
                    borderColor: `${prov.accentHex}45`,
                  }}
                >
                  <ArchShapeGlyph category={node.category} color={prov.accentHex} size={26} />
                </div>

                {/* Clean Diagram Node Body */}
                <div className="flex-1 min-w-0 flex flex-col justify-between h-full py-0.5">
                  <div className="flex items-center justify-between gap-1">
                    {diffEntry ? (
                      <span
                        className={`font-mono font-bold text-[10px] truncate ${
                          diffEntry.status === 'added'
                            ? 'text-emerald-700 dark:text-emerald-300'
                            : diffEntry.status === 'modified'
                              ? 'text-amber-700 dark:text-amber-300'
                              : diffEntry.status === 'removed'
                                ? 'text-red-700 dark:text-red-300'
                                : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {diffEntry.status === 'added'
                          ? `+ ADDED · ${prov.shortLabel}`
                          : diffEntry.status === 'modified'
                            ? `~ MODIFIED (${diffEntry.changes.length})`
                            : diffEntry.status === 'removed'
                              ? `- REMOVED · ${prov.shortLabel}`
                              : `${prov.shortLabel} · ${node.category}`}
                      </span>
                    ) : (
                      <div className="truncate font-mono text-[10px] text-slate-500 dark:text-slate-400">
                        <span style={{ color: prov.accentHex }} className="font-bold">
                          {prov.shortLabel}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{node.runtime === 'managed' ? node.category : node.runtime}</span>
                      </div>
                    )}

                    {/* Subtle hover/selected quick actions */}
                    <div
                      className={`flex items-center gap-0.5 shrink-0 transition-opacity ${
                        isSelected || isConnectOrigin || isRemovedGhost
                          ? 'opacity-100'
                          : 'opacity-0 group-hover:opacity-100'
                      }`}
                    >
                      {isRemovedGhost ? (
                        <button
                          type="button"
                          data-testid={`restore-node-${node.id}`}
                          aria-label={`Restore removed node ${node.name}`}
                          onClick={(e) => {
                            e.stopPropagation();
                            onRestoreRemovedNode(node);
                          }}
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-red-600 hover:bg-red-500 text-white text-[10px] font-mono font-semibold"
                        >
                          <RotateCcw className="w-2.5 h-2.5" />
                          Restore
                        </button>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label={
                              connectSourceId
                                ? `Complete link to ${node.name}`
                                : `Start link from ${node.name}`
                            }
                            onClick={(e) => {
                              e.stopPropagation();
                              handleNodeLinkClick(node.id);
                            }}
                            className={`p-0.5 rounded transition-colors ${
                              isConnectOrigin
                                ? 'bg-sky-500 text-white'
                                : 'text-slate-400 hover:text-sky-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                            }`}
                          >
                            {connectSourceId && connectSourceId !== node.id ? (
                              <Plus className="w-3 h-3" />
                            ) : (
                              <Link2 className="w-3 h-3" />
                            )}
                          </button>
                          <button
                            type="button"
                            aria-label={`Delete ${node.name}`}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNode(node.id);
                            }}
                            className="p-0.5 rounded text-slate-400 hover:text-red-500 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Primary Diagram Label */}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onSelectNode(node.id);
                    }}
                    className={`block w-full text-left text-xs font-semibold truncate leading-snug focus-visible:outline-none focus-visible:underline ${
                      isRemovedGhost
                        ? 'line-through text-red-800 dark:text-red-200'
                        : isOverBudget && !nodeHeat && !diffEntry
                          ? 'text-red-800 dark:text-red-200'
                          : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {node.name}
                  </button>

                  {/* Bottom Visual Indicator: Replica Stack + Telemetry / Overlay State */}
                  {diffEntry ? (
                    <div className="text-[10px] font-mono tabular-nums truncate">
                      <span
                        className={
                          diffEntry.status === 'added'
                            ? 'text-emerald-700 dark:text-emerald-300 font-semibold'
                            : diffEntry.status === 'modified'
                              ? 'text-amber-700 dark:text-amber-300 font-semibold'
                              : diffEntry.status === 'removed'
                                ? 'text-red-700 dark:text-red-300'
                                : 'text-slate-500 dark:text-slate-400'
                        }
                      >
                        {diffEntry.summaryLabel}
                      </span>
                    </div>
                  ) : nodeHeat ? (
                    <div
                      className="space-y-1"
                      title={nodeHeat.reasons?.length ? nodeHeat.reasons.join(' • ') : undefined}
                    >
                      <svg
                        aria-hidden="true"
                        viewBox="0 0 100 3"
                        preserveAspectRatio="none"
                        className="h-1 w-full overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800/90 block"
                      >
                        <rect
                          x={0}
                          y={0}
                          width={Math.max(6, Math.round(nodeHeat.intensity * 100))}
                          height={3}
                          fill={nodeHeat.fillHex}
                        />
                      </svg>
                      <div className="flex items-center justify-between gap-1 text-[10px] font-mono tabular-nums">
                        <span
                          className={`truncate ${
                            isPolicyOrDataHeatMode
                              ? COMPLIANCE_HEAT_TEXT_CLASS[nodeHeat.band]
                              : HEATMAP_TEXT_CLASS[nodeHeat.band]
                          }`}
                        >
                          {nodeHeat.primaryLabel}
                        </span>
                        <span
                          className={`shrink-0 ${
                            isPolicyOrDataHeatMode
                              ? nodeHeat.band === 'hot'
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : nodeHeat.band === 'warm'
                                  ? 'text-yellow-800 dark:text-yellow-300 font-medium'
                                  : 'text-emerald-700 dark:text-emerald-400'
                              : isOverBudget
                                ? 'text-red-600 dark:text-red-400 font-semibold'
                                : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {isPolicyOrDataHeatMode
                            ? nodeHeat.secondaryLabel
                            : isOverBudget
                              ? '$ OVER CAP'
                              : nodeHeat.secondaryLabel}
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between gap-1.5 text-[10px] font-mono tabular-nums">
                      {isOverBudget ? (
                        <span className="text-red-600 dark:text-red-400 font-semibold truncate">
                          OVER {formatUsd(budgetAlert!.budgetLimitUsd)}
                        </span>
                      ) : hasAnyViolation ? (
                        <span className="text-rose-600 dark:text-rose-400 font-semibold truncate">
                          {nodeViolations[0].ruleCode} · {stage}
                        </span>
                      ) : (
                        <div
                          className="flex items-center gap-1 min-w-0"
                          title={`${node.replicas} replicas in ${node.region}`}
                        >
                          <div className="flex items-center gap-0.5 shrink-0" aria-hidden="true">
                            {Array.from({ length: replicaPips }).map((_, idx) => (
                              <span
                                key={idx}
                                className="inline-block w-1.5 h-2.5 rounded-[2px]"
                                style={{ backgroundColor: prov.accentHex, opacity: 0.78 }}
                              />
                            ))}
                          </div>
                          <span className="text-slate-500 dark:text-slate-400 truncate">
                            {node.replicas}x
                          </span>
                        </div>
                      )}

                      <span
                        className={`shrink-0 ${
                          metric?.status === 'bottleneck'
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : metric?.status === 'elevated'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      >
                        {metric ? `${metric.p99Ms}ms` : node.region}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Markup Layer Foreground: Freehand Review Arrows & Draggable Sticky Notes */}
          {markupVisible && (
            <CanvasMarkupOverlay
              arrows={markupArrows}
              stickies={markupStickies}
              draftArrow={draftArrow}
              selectedMarkupId={selectedMarkupId}
              markupToolActive={isMarkupTool}
              onSelectMarkup={(id) => {
                setSelectedMarkupId(id);
                setSelectedEdgeId(null);
                onSelectNode(null);
              }}
              onStartDragMarkup={handleStartDragMarkup}
              onUpdateItem={handleUpdateMarkupItem}
              onDeleteMarkup={handleDeleteMarkupItem}
            />
          )}
        </div>

        {/* Floating Top-Right Quick Snapshot Action Button (Instant Checkpoint without opening Export Dialog) */}
        <div data-canvas-ui="true" className="absolute top-3 right-3 z-20 flex items-center gap-2">
          {!diffModeActive && (
            <button
              type="button"
              data-testid="canvas-security-hotspots-btn"
              aria-pressed={hotspotsOpen}
              aria-label={`Security Hotspots (${securityHotspotReport.totalCount} detected)`}
              title="Inspect architectural Security Hotspots and apply 1-click hardening"
              onClick={() => {
                setHotspotsOpen((prev) => {
                  const next = !prev;
                  if (next && securityHotspotReport.hotspots[0]) {
                    setFocusedHotspotId(securityHotspotReport.hotspots[0].id);
                  }
                  return next;
                });
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium shadow-md backdrop-blur-xs transition-colors whitespace-nowrap shrink-0 ${
                hotspotsOpen
                  ? 'bg-slate-900 dark:bg-sky-600 border-slate-900 dark:border-sky-600 text-white'
                  : securityHotspotReport.totalCount > 0
                    ? 'bg-white/95 dark:bg-slate-900/95 border-red-300 dark:border-red-800/80 text-slate-900 dark:text-slate-100 hover:border-red-500'
                    : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-emerald-500'
              }`}
            >
              {securityHotspotReport.totalCount > 0 ? (
                <Flame
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hotspotsOpen ? 'text-amber-300' : 'text-red-500'
                  }`}
                />
              ) : (
                <ShieldCheck
                  className={`w-3.5 h-3.5 shrink-0 ${
                    hotspotsOpen ? 'text-emerald-200' : 'text-emerald-500'
                  }`}
                />
              )}
              <span>Security Hotspots</span>
              <span
                data-testid="canvas-security-hotspots-count"
                className={`font-mono tabular-nums text-[11px] ${
                  hotspotsOpen
                    ? 'text-slate-200 dark:text-sky-100'
                    : securityHotspotReport.totalCount > 0
                      ? 'text-red-600 dark:text-red-400 font-semibold'
                      : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                · {securityHotspotReport.totalCount}
              </span>
            </button>
          )}

          <button
            type="button"
            data-testid="canvas-quick-snapshot-btn"
            aria-label="Quick Snapshot - save current architecture state as checkpoint"
            title="Save current architecture state as a checkpoint without opening the export dialog"
            onClick={handleTriggerQuickSnapshot}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium shadow-md backdrop-blur-xs transition-colors whitespace-nowrap shrink-0 ${
              quickSnapshotFlash
                ? 'bg-emerald-600 border-emerald-600 text-white'
                : 'bg-white/95 dark:bg-slate-900/95 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-sky-500/70 hover:text-sky-700 dark:hover:text-sky-300'
            }`}
          >
            {quickSnapshotFlash ? (
              <>
                <Check className="w-3.5 h-3.5 shrink-0" />
                <span>Snapshot Saved</span>
              </>
            ) : (
              <>
                <BookmarkPlus className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                <span>Quick Snapshot</span>
              </>
            )}
            {savedCheckpointsCount > 0 && (
              <span
                data-testid="canvas-quick-snapshot-count"
                className={`font-mono tabular-nums text-[11px] ${
                  quickSnapshotFlash
                    ? 'text-emerald-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                · {savedCheckpointsCount}
              </span>
            )}
          </button>
        </div>

        {/* Interactive Resource Constraint Inspector Popover */}
        {focusedConstraintNodeId && constraintsReport && !diffModeActive && (
          <div
            data-canvas-ui="true"
            data-testid="canvas-constraint-popover"
            className="absolute bottom-4 left-4 z-30 w-[380px] max-w-[92vw] rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-300 dark:border-slate-700 shadow-2xl p-3 space-y-2 backdrop-blur-md"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Resource Constraints ({blueprint.nodes.find((n) => n.id === focusedConstraintNodeId)?.name ?? focusedConstraintNodeId})
              </span>
              <button
                type="button"
                aria-label="Close constraint diagnostics"
                onClick={() => setFocusedConstraintNodeId(null)}
                className="p-0.5 rounded text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
            <div className="space-y-1.5 max-h-56 overflow-y-auto">
              {constraintsReport.evaluations
                .filter((e) => e.nodeId === focusedConstraintNodeId)
                .map((ev) => (
                  <div
                    key={ev.id}
                    className={`p-2 rounded-lg border text-[11px] space-y-1 ${
                      ev.waived
                        ? 'bg-slate-100/80 dark:bg-slate-800/70 border-slate-300 dark:border-slate-700'
                        : ev.status === 'exceeded'
                          ? 'bg-red-500/10 border-red-500/40'
                          : ev.status === 'near-limit'
                            ? 'bg-amber-500/10 border-amber-500/40'
                            : 'bg-emerald-500/10 border-emerald-500/30'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 font-mono font-semibold">
                      <span>{ev.ruleCode}</span>
                      <span>{ev.waived ? 'WAIVED' : ev.badgeLabel}</span>
                    </div>
                    <p className="text-slate-600 dark:text-slate-300">{ev.explanation}</p>
                    <div className="flex items-center gap-2 pt-0.5">
                      {!ev.waived && ev.status !== 'ok' && constraintMode === 'interactive' && onApplyConstraintMitigation && (
                        <button
                          type="button"
                          data-testid={`mitigate-${ev.nodeId}-${ev.ruleCode}`}
                          onClick={() => onApplyConstraintMitigation(ev)}
                          className="px-2 py-0.5 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium text-[10px]"
                        >
                          {ev.mitigationLabel}
                        </button>
                      )}
                      {!ev.waived && ev.status === 'exceeded' && onWaiveConstraint && (
                        <button
                          type="button"
                          data-testid={`waive-${ev.nodeId}-${ev.ruleCode}`}
                          onClick={() => onWaiveConstraint(ev.nodeId, ev.ruleCode, 'Architect override on canvas')}
                          className="px-2 py-0.5 rounded border border-slate-400 dark:border-slate-600 text-[10px] text-slate-700 dark:text-slate-200 hover:bg-slate-200 dark:hover:bg-slate-800"
                        >
                          Waive
                        </button>
                      )}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        )}

        {/* Interactive Security Hotspots Inspector Panel */}
        {hotspotsOpen && !diffModeActive && (
          <SecurityHotspotsInspectorPanel
            report={securityHotspotReport}
            focusedHotspotId={focusedHotspotId}
            onFocusHotspot={(hs) => {
              setFocusedHotspotId(hs.id);
              onSelectNode(hs.nodeId);
              const target = blueprint.nodes.find((n) => n.id === hs.nodeId);
              const el = containerRef.current;
              if (target && el) {
                setPan({
                  x: el.clientWidth / 2 - (target.x + CANVAS_NODE_WIDTH / 2) * zoom,
                  y: el.clientHeight / 2 - (target.y + CANVAS_NODE_HEIGHT / 2) * zoom,
                });
              }
            }}
            onHardenHotspot={(hs) => {
              if (onHardenHotspot) {
                onHardenHotspot(hs);
              }
            }}
            onHardenAllHotspots={() => {
              if (onHardenAllHotspots) {
                onHardenAllHotspots();
              }
            }}
            onClose={() => setHotspotsOpen(false)}
          />
        )}

        {/* Empty-Canvas Suggested Resources Contextual Popover */}
        {suggestedPopover &&
          !diffModeActive &&
          (() => {
            const clamped = clampPopoverScreenPosition(
              suggestedPopover.anchorX,
              suggestedPopover.anchorY,
              viewportSize.w,
              viewportSize.h,
              344,
              384,
            );
            return (
              <div
                data-canvas-ui="true"
                data-testid="canvas-suggested-resources-popover"
                role="dialog"
                aria-label="Suggested Resources based on neighboring components"
                style={{ left: `${clamped.left}px`, top: `${clamped.top}px` }}
                className="absolute z-30 w-[344px] rounded-lg bg-white/98 dark:bg-slate-900/98 border border-slate-200 dark:border-slate-800 shadow-lg backdrop-blur-xs overflow-hidden"
              >
                <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Suggested Resources
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                      {suggestedPopover.context.contextSummary}
                    </div>
                  </div>
                  <button
                    type="button"
                    aria-label="Close Suggested Resources popover"
                    data-testid="close-suggested-resources-btn"
                    onClick={() => setSuggestedPopover(null)}
                    className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 max-h-[304px] overflow-y-auto">
                  {suggestedPopover.context.suggestions.map((entry) => {
                    const provMeta = PROVIDER_META[entry.catalogItem.provider];
                    return (
                      <button
                        key={entry.catalogItem.key}
                        type="button"
                        data-testid={`suggested-resource-item-${entry.catalogItem.key}`}
                        onClick={() => {
                          const linkToApply = autoLinkSuggested ? entry.suggestedLink : null;
                          if (onAddSuggestedResource) {
                            onAddSuggestedResource(
                              entry.catalogItem,
                              entry.placementX,
                              entry.placementY,
                              linkToApply,
                            );
                          } else {
                            onDropCatalogItem(
                              entry.catalogItem,
                              entry.placementX,
                              entry.placementY,
                            );
                          }
                          setSuggestedPopover(null);
                        }}
                        className="w-full text-left px-3.5 py-2.5 hover:bg-sky-50/70 dark:hover:bg-slate-800/70 transition-colors flex items-start justify-between gap-2.5 group"
                      >
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="mt-0.5 shrink-0">
                            <ArchShapeGlyph
                              category={entry.catalogItem.category}
                              color={provMeta.accentHex}
                              size={16}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 group-hover:text-sky-600 dark:group-hover:text-sky-400 truncate">
                              {entry.catalogItem.name}
                            </div>
                            <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                              {provMeta.shortLabel} · {entry.catalogItem.serviceType}
                            </div>
                            <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate">
                              {entry.reason}
                            </div>
                          </div>
                        </div>

                        <div className="text-right font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400 shrink-0">
                          <div>
                            {formatUsd(
                              entry.catalogItem.replicas * entry.catalogItem.monthlyCostPerReplica,
                            )}
                            /mo
                          </div>
                          {autoLinkSuggested && entry.suggestedLink && (
                            <div className="text-sky-600 dark:text-sky-400 flex items-center justify-end gap-0.5 mt-0.5">
                              <Link2 className="w-2.5 h-2.5" />
                              <span>{entry.suggestedLink.protocol}</span>
                            </div>
                          )}
                        </div>
                      </button>
                    );
                  })}
                </div>

                {suggestedPopover.context.neighborNodes.length > 0 && (
                  <div className="px-3.5 py-2 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        data-testid="suggested-resource-autolink-toggle"
                        checked={autoLinkSuggested}
                        onChange={(e) => setAutoLinkSuggested(e.target.checked)}
                        className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                      />
                      <span>Auto-link to nearest neighbor</span>
                    </label>
                    <span className="font-mono text-[10px] text-slate-400">Esc to close</span>
                  </div>
                )}
              </div>
            );
          })()}

        {/* Selected Connector Floating Action Pill (Bottom-Left) */}
        {selectedEdge && !diffModeActive && (
          <div
            data-canvas-ui="true"
            className="absolute bottom-3 left-3 z-20 inline-flex items-center gap-2.5 px-3 py-1.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-md text-xs font-mono"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {blueprint.nodes.find((n) => n.id === selectedEdge.source)?.name ??
                selectedEdge.source}{' '}
              →{' '}
              {blueprint.nodes.find((n) => n.id === selectedEdge.target)?.name ??
                selectedEdge.target}
            </span>
            <span aria-hidden="true" className="text-slate-400">
              ·
            </span>
            <span className="text-sky-600 dark:text-sky-400">{selectedEdge.protocol}</span>
            <button
              type="button"
              onClick={() => {
                onDeleteEdge(selectedEdge.id);
                setSelectedEdgeId(null);
              }}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-red-50 hover:bg-red-100 dark:bg-red-950/60 dark:hover:bg-red-900/60 text-red-600 dark:text-red-300 font-sans font-medium"
            >
              <Trash2 className="w-3 h-3" />
              Delete Link
            </button>
          </div>
        )}

        {/* Blueprint Diff Legend Overlay */}
        {diffModeActive && diffReport && (
          <div
            data-canvas-ui="true"
            data-testid="canvas-diff-legend"
            className="absolute bottom-3 left-3 z-20 inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 shadow-md max-w-[62%]"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              2D Diff Overlay
            </span>
            <span aria-hidden="true">·</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                <rect width="8" height="8" rx="1.5" fill="#10b981" />
              </svg>
              +Added ({diffReport.addedCount})
            </span>
            <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
              <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                <rect width="8" height="8" rx="1.5" fill="#f59e0b" />
              </svg>
              ~Modified ({diffReport.modifiedCount})
            </span>
            <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400">
              <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                <rect width="8" height="8" rx="1.5" fill="#ef4444" />
              </svg>
              -Removed ({diffReport.removedCount})
            </span>
            {selectedDiffEntry && selectedDiffEntry.changes.length > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-700 dark:text-amber-300 font-semibold truncate">
                  {selectedDiffEntry.nodeName}:{' '}
                  {selectedDiffEntry.changes
                    .map((c) => `${c.label} ${c.before}→${c.after}`)
                    .join(', ')}
                </span>
              </>
            )}
          </div>
        )}

        {/* Heatmap Scale & Peak Bottleneck / Policy / Data Compliance Legend Overlay */}
        {heatmap.active && (
          <div
            data-canvas-ui="true"
            data-testid="canvas-heatmap-legend"
            className="absolute bottom-3 left-3 z-20 inline-flex flex-wrap items-center gap-2.5 px-3 py-1.5 rounded-md bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 text-[11px] font-mono tabular-nums text-slate-700 dark:text-slate-300 shadow-md max-w-[76%]"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {heatmapMode === 'data-compliance'
                ? 'Data Compliance Heatmap'
                : heatmapMode === 'compliance'
                  ? 'Compliance Heatmap'
                  : heatmapMode === 'intensity'
                    ? 'Performance Intensity Heatmap'
                    : heatmapMode === 'latency'
                      ? 'Latency Heatmap'
                      : 'Throughput Heatmap'}
            </span>
            <span aria-hidden="true">·</span>
            {heatmapMode === 'data-compliance' ? (
              <>
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#10b981" />
                  </svg>
                  Residency &amp; KMS OK ({heatmap.coolNodeCount})
                </span>
                <span className="inline-flex items-center gap-1 text-yellow-800 dark:text-yellow-300 font-medium">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#eab308" />
                  </svg>
                  KMS / Border Advisory ({heatmap.warmNodeCount})
                </span>
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#ef4444" />
                  </svg>
                  Cross-Border / Unenc Risk ({heatmap.hotNodeCount})
                </span>
                {heatmap.dataComplianceSummary && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-600 dark:text-slate-400">
                      Cross-Border Flows: {heatmap.dataComplianceSummary.crossBorderTransferCount} ·
                      Encrypted Links: {heatmap.dataComplianceSummary.encryptedTransitCount}/
                      {blueprint.edges.length}
                    </span>
                  </>
                )}
              </>
            ) : heatmapMode === 'compliance' ? (
              <>
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#10b981" />
                  </svg>
                  Compliant ({heatmap.coolNodeCount})
                </span>
                <span className="inline-flex items-center gap-1 text-yellow-800 dark:text-yellow-300 font-medium">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#eab308" />
                  </svg>
                  Warning ({heatmap.warmNodeCount})
                </span>
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#ef4444" />
                  </svg>
                  Policy / Budget Violation ({heatmap.hotNodeCount})
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#10b981" />
                  </svg>
                  {heatmapMode === 'intensity'
                    ? `Low (${heatmap.coolNodeCount})`
                    : heatmapMode === 'latency'
                      ? '<18ms'
                      : '<32%'}
                </span>
                <span className="inline-flex items-center gap-1 text-sky-700 dark:text-sky-400">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#0ea5e9" />
                  </svg>
                  {heatmapMode === 'intensity'
                    ? `Moderate (${heatmap.moderateNodeCount})`
                    : heatmapMode === 'latency'
                      ? '18-37ms'
                      : '32-57%'}
                </span>
                <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-400">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#f59e0b" />
                  </svg>
                  {heatmapMode === 'intensity'
                    ? `Elevated (${heatmap.warmNodeCount})`
                    : heatmapMode === 'latency'
                      ? '38-64ms'
                      : '58-79%'}
                </span>
                <span className="inline-flex items-center gap-1 text-red-700 dark:text-red-400 font-semibold">
                  <svg aria-hidden="true" viewBox="0 0 8 8" className="w-2 h-2 shrink-0">
                    <rect width="8" height="8" rx="1.5" fill="#ef4444" />
                  </svg>
                  {heatmapMode === 'intensity'
                    ? `Hotspot (${heatmap.hotNodeCount})`
                    : heatmapMode === 'latency'
                      ? '≥65ms Hot'
                      : '≥80% Hot'}
                </span>
              </>
            )}
            {heatmap.peakNode && (
              <>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => onSelectNode(heatmap.peakNode!.nodeId)}
                  className="text-red-600 dark:text-red-400 font-semibold hover:underline"
                >
                  {heatmapMode === 'data-compliance'
                    ? 'Top Data Risk'
                    : heatmapMode === 'compliance'
                      ? 'Top Issue'
                      : heatmapMode === 'intensity'
                        ? 'Top Latency & Volume Contributor'
                        : 'Peak'}
                  : {heatmap.peakNode.nodeName} (
                  {heatmap.peakNode.markerBadge ?? heatmap.peakNode.primaryLabel})
                </button>
              </>
            )}
            {heatmapMode === 'data-compliance' &&
              onHardenDataCompliance &&
              (heatmap.hotNodeCount > 0 || heatmap.warmNodeCount > 0) && (
                <>
                  <span aria-hidden="true">·</span>
                  <button
                    type="button"
                    data-testid="canvas-harden-data-compliance-btn"
                    onClick={onHardenDataCompliance}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShieldCheck className="w-3 h-3" />
                    <span>Harden Data</span>
                  </button>
                </>
              )}
          </div>
        )}

        {/* Miro-style Bottom-Right Interactive Minimap & Zoom Controls */}
        <div
          data-canvas-ui="true"
          className="absolute bottom-3 right-3 z-20 flex flex-col items-end gap-2"
        >
          {/* Interactive Minimap */}
          <div
            data-testid="canvas-minimap"
            className="hidden sm:block rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-md p-1.5 backdrop-blur-xs"
          >
            <svg
              width={minimapW}
              height={minimapH}
              onClick={handleMinimapClick}
              role="img"
              aria-label="Architecture diagram minimap - click to pan"
              className="block rounded bg-slate-50 dark:bg-slate-950 cursor-pointer"
            >
              {providerClusters.map((c) => (
                <rect
                  key={`mm-c-${c.provider}`}
                  x={(c.x - minimapBounds.minX) * minimapScale}
                  y={(c.y - minimapBounds.minY) * minimapScale}
                  width={c.width * minimapScale}
                  height={c.height * minimapScale}
                  rx={2}
                  fill={c.accentHex}
                  fillOpacity={0.12}
                  stroke={c.accentHex}
                  strokeOpacity={0.5}
                  strokeWidth={0.8}
                />
              ))}
              {renderedNodes.map((n) => {
                const prov = PROVIDER_META[n.provider];
                const mmHeat = heatmap.active ? heatmap.nodesById[n.id] : undefined;
                return (
                  <rect
                    key={`mm-n-${n.id}`}
                    x={(n.x - minimapBounds.minX) * minimapScale}
                    y={(n.y - minimapBounds.minY) * minimapScale}
                    width={Math.max(6, CANVAS_NODE_WIDTH * minimapScale)}
                    height={Math.max(4, CANVAS_NODE_HEIGHT * minimapScale)}
                    rx={1.5}
                     fill={
                      n.id === selectedNodeId || multiSelectedIdSet.has(n.id)
                        ? '#0284c7'
                        : mmHeat
                          ? mmHeat.fillHex
                          : prov.accentHex
                    }
                  />
                );
              })}
              {/* Live viewport frame indicator */}
              <rect
                x={(vpWorldX - minimapBounds.minX) * minimapScale}
                y={(vpWorldY - minimapBounds.minY) * minimapScale}
                width={Math.max(12, vpWorldW * minimapScale)}
                height={Math.max(10, vpWorldH * minimapScale)}
                fill="#0ea5e9"
                fillOpacity={0.1}
                stroke="#0284c7"
                strokeWidth={1.2}
                rx={2}
              />
            </svg>
          </div>

          {/* Floating Zoom & Fit Bar */}
          <div className="flex items-center gap-0.5 rounded-lg bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-800 shadow-md px-1.5 py-1 backdrop-blur-xs">
            <button
              type="button"
              aria-label="Zoom out 2D canvas"
              onClick={() => zoomAtCenter(-0.12)}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset zoom and fit diagram"
              onClick={fitCanvasToNodes}
              className="px-2 py-0.5 rounded text-[11px] font-mono tabular-nums font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              {Math.round(zoom * 100)}%
            </button>
            <button
              type="button"
              aria-label="Zoom in 2D canvas"
              onClick={() => zoomAtCenter(0.12)}
              className="p-1 rounded text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
            <div className="w-px h-3.5 bg-slate-200 dark:bg-slate-700 mx-0.5" />
            <button
              type="button"
              data-testid="canvas-fit-view-btn"
              aria-label="Fit entire architecture to viewport"
              title="Fit to Screen"
              onClick={fitCanvasToNodes}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Scan className="w-3 h-3" />
              <span>Fit</span>
            </button>
          </div>
        </div>
      </div>

      {/* Selected Node Connections Bar */}
      {selectedNodeId && blueprint.nodes.some((n) => n.id === selectedNodeId) && (
        <div className="px-4 py-1.5 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3 overflow-x-auto text-xs shrink-0 z-10">
          <span className="text-slate-500 dark:text-slate-400 shrink-0">Links:</span>
          {blueprint.edges
            .filter((e) => e.source === selectedNodeId || e.target === selectedNodeId)
            .map((e) => {
              const s = blueprint.nodes.find((n) => n.id === e.source)?.name ?? e.source;
              const t = blueprint.nodes.find((n) => n.id === e.target)?.name ?? e.target;
              return (
                <div
                  key={e.id}
                  className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-mono shrink-0"
                >
                  <span>
                    {s} → {t} ({e.protocol})
                  </span>
                  <button
                    type="button"
                    aria-label={`Remove link ${s} to ${t}`}
                    onClick={() => onDeleteEdge(e.id)}
                    className="text-slate-400 hover:text-red-500 px-1"
                  >
                    ×
                  </button>
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                    ·
                  </span>
                </div>
              );
            })}
          {blueprint.edges.filter(
            (e) => e.source === selectedNodeId || e.target === selectedNodeId,
          ).length === 0 && (
            <span className="text-slate-400 dark:text-slate-500">
              Drag from any port handle on this node to wire a connection.
            </span>
          )}
        </div>
      )}
    </div>
  );
};
