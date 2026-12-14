import React, { useMemo, useState } from 'react';
import { ArchEdge, ArchNode } from '../types/architecture';
import {
  buildConnectorPath,
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  chooseBestPorts,
  EdgeRoutingStyle,
  getPortPosition,
} from '../engine/canvasGeometry';
import {
  SecurityHotspot,
  SecurityHotspotReport,
  SecurityHotspotSeverity,
} from '../engine/complianceAndSecurityEngine';
import { CheckCircle2, Crosshair, Flame, ShieldAlert, ShieldCheck, Wrench, X } from 'lucide-react';

interface SecurityHotspotsSvgLayerProps {
  nodes: readonly ArchNode[];
  edges: readonly ArchEdge[];
  report: SecurityHotspotReport;
  routingStyle: EdgeRoutingStyle;
  active: boolean;
  focusedHotspotId: string | null;
}

const SEVERITY_STROKE: Record<SecurityHotspotSeverity, string> = {
  critical: '#ef4444',
  high: '#f97316',
  medium: '#eab308',
};

const CATEGORY_LABEL: Record<SecurityHotspot['category'], string> = {
  'environment-isolation': 'Env Isolation',
  'tier-segmentation': 'Tier Segmentation',
  'trust-boundary': 'Trust Boundary',
  'edge-exposure': 'Edge Exposure',
  'data-protection': 'Data Protection',
  'audit-coverage': 'Audit Coverage',
};

/**
 * Vector CAD-style Security Hotspot perimeter brackets and exposed-link callouts
 * rendered inside the Canvas2DEditor SVG layer when Security Hotspots mode is active.
 */
export const SecurityHotspotsSvgLayer: React.FC<SecurityHotspotsSvgLayerProps> = ({
  nodes,
  edges,
  report,
  routingStyle,
  active,
  focusedHotspotId,
}) => {
  if (!active || report.totalCount === 0) return null;

  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const edgeHotspotById = new Map<string, SecurityHotspot>();
  for (const hs of report.hotspots) {
    if (hs.edgeId && !edgeHotspotById.has(hs.edgeId)) {
      edgeHotspotById.set(hs.edgeId, hs);
    }
  }

  return (
    <g data-testid="security-hotspots-svg-layer" className="pointer-events-none">
      {/* Exposed Trust-Boundary Connector Highlights */}
      {edges.map((edge) => {
        const hs = edgeHotspotById.get(edge.id);
        if (!hs) return null;
        const src = nodeById.get(edge.source);
        const dst = nodeById.get(edge.target);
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
        const color = SEVERITY_STROKE[hs.severity];
        const isFocused = focusedHotspotId === hs.id;

        return (
          <g key={`hs-edge-${edge.id}`}>
            <path
              d={routed.pathD}
              fill="none"
              stroke={color}
              strokeOpacity={isFocused ? 0.55 : 0.3}
              strokeWidth={isFocused ? 8 : 6}
              strokeLinecap="round"
            />
          </g>
        );
      })}

      {/* Node Technical Perimeter Reticles */}
      {nodes.map((node) => {
        const list = report.hotspotsByNodeId[node.id];
        if (!list || list.length === 0) return null;

        const top = list[0];
        const stroke = SEVERITY_STROKE[top.severity];
        const isFocused = list.some((h) => h.id === focusedHotspotId);
        const pad = isFocused ? 9 : 6;
        const x = node.x - pad;
        const y = node.y - pad;
        const w = CANVAS_NODE_WIDTH + pad * 2;
        const h = CANVAS_NODE_HEIGHT + pad * 2;
        const corner = 12;

        return (
          <g key={`hs-ring-${node.id}`} data-testid={`security-hotspot-ring-${node.id}`}>
            <rect
              x={x}
              y={y}
              width={w}
              height={h}
              rx={15}
              fill={stroke}
              fillOpacity={isFocused ? 0.09 : 0.045}
              stroke={stroke}
              strokeOpacity={isFocused ? 0.92 : 0.65}
              strokeWidth={isFocused ? 2 : 1.4}
              strokeDasharray="6 4"
            />
            {/* Corner CAD registration ticks */}
            <path
              d={`M ${x} ${y + corner} L ${x} ${y + 3} Q ${x} ${y} ${x + 3} ${y} L ${x + corner} ${y}
                  M ${x + w - corner} ${y} L ${x + w - 3} ${y} Q ${x + w} ${y} ${x + w} ${y + 3} L ${x + w} ${y + corner}
                  M ${x} ${y + h - corner} L ${x} ${y + h - 3} Q ${x} ${y + h} ${x + 3} ${y + h} L ${x + corner} ${y + h}
                  M ${x + w - corner} ${y + h} L ${x + w - 3} ${y + h} Q ${x + w} ${y + h} ${x + w} ${y + h - 3} L ${x + w} ${y + h - corner}`}
              fill="none"
              stroke={stroke}
              strokeWidth={2.2}
            />
          </g>
        );
      })}
    </g>
  );
};

interface SecurityHotspotsInspectorPanelProps {
  report: SecurityHotspotReport;
  focusedHotspotId: string | null;
  onFocusHotspot: (hotspot: SecurityHotspot) => void;
  onHardenHotspot: (hotspot: SecurityHotspot) => void;
  onHardenAllHotspots: () => void;
  onClose: () => void;
}

type HotspotFilterTab = 'all' | 'high' | 'medium';

export const SecurityHotspotsInspectorPanel: React.FC<SecurityHotspotsInspectorPanelProps> = ({
  report,
  focusedHotspotId,
  onFocusHotspot,
  onHardenHotspot,
  onHardenAllHotspots,
  onClose,
}) => {
  const [filterTab, setFilterTab] = useState<HotspotFilterTab>('all');

  const filteredHotspots = useMemo(() => {
    if (filterTab === 'high') {
      return report.hotspots.filter((h) => h.severity === 'critical' || h.severity === 'high');
    }
    if (filterTab === 'medium') {
      return report.hotspots.filter((h) => h.severity === 'medium');
    }
    return report.hotspots;
  }, [report.hotspots, filterTab]);

  const highAndCritCount = report.criticalCount + report.highCount;

  return (
    <aside
      data-canvas-ui="true"
      data-testid="security-hotspots-panel"
      aria-label="Security Hotspots Inspector"
      className="absolute top-14 right-3 z-20 w-[356px] max-w-[calc(100%-24px)] rounded-lg bg-white/98 dark:bg-slate-900/98 border border-slate-200 dark:border-slate-800 shadow-lg backdrop-blur-xs overflow-hidden"
    >
      {/* Header */}
      <div className="px-3.5 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
            {report.totalCount > 0 ? (
              <Flame className="w-3.5 h-3.5 text-red-500 shrink-0" />
            ) : (
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            )}
            <span className="truncate">Security Hotspots</span>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {report.totalCount === 0 ? (
              <span className="text-emerald-700 dark:text-emerald-400">
                0 active hotspots · Posture hardened
              </span>
            ) : (
              <>
                <span>{report.totalCount} detected</span>
                <span aria-hidden="true"> · </span>
                <span>Peak risk {report.maxRiskScore}/99</span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {report.totalCount > 0 && (
            <button
              type="button"
              data-testid="harden-all-hotspots-btn"
              onClick={onHardenAllHotspots}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-900 hover:bg-slate-800 dark:bg-sky-600 dark:hover:bg-sky-500 text-white text-[11px] font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Wrench className="w-3 h-3" />
              <span>Harden All</span>
            </button>
          )}
          <button
            type="button"
            data-testid="close-security-hotspots-btn"
            aria-label="Close Security Hotspots panel"
            onClick={onClose}
            className="p-1 rounded text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Filter Bar */}
      {report.totalCount > 0 && (
        <div className="px-3.5 py-2 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 bg-white dark:bg-slate-900">
          <div
            role="tablist"
            aria-label="Filter security hotspots by severity"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: 'all', label: `All (${report.totalCount})` },
                { id: 'high', label: `Crit / High (${highAndCritCount})` },
                { id: 'medium', label: `Medium (${report.mediumCount})` },
              ] as const
            ).map((tab) => {
              const active = filterTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  data-testid={`hotspot-filter-${tab.id}`}
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2 py-0.5 rounded text-[11px] font-medium font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs font-semibold'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Hotspot Items or Hardened Empty State */}
      {report.totalCount === 0 ? (
        <div
          data-testid="security-hotspots-empty"
          className="px-4 py-6 text-center space-y-1.5"
        >
          <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
          <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
            Zero Security Hotspots Detected
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            All edge ingress shields, cross-cloud transit tunnels, KMS encryption-at-rest policies,
            and OTLP audit trails pass verification.
          </p>
        </div>
      ) : filteredHotspots.length === 0 ? (
        <div className="px-4 py-5 text-center text-xs text-slate-500 dark:text-slate-400">
          No hotspots match this severity filter.
        </div>
      ) : (
        <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[328px] overflow-y-auto">
          {filteredHotspots.map((hs) => {
            const isFocused = focusedHotspotId === hs.id;
            const sevTextClass =
              hs.severity === 'critical'
                ? 'text-red-600 dark:text-red-400 font-semibold'
                : hs.severity === 'high'
                  ? 'text-orange-600 dark:text-orange-400 font-semibold'
                  : 'text-yellow-700 dark:text-yellow-400 font-semibold';
            const sevLabel =
              hs.severity === 'critical'
                ? 'Critical'
                : hs.severity === 'high'
                  ? 'High'
                  : 'Medium';

            return (
              <div
                key={hs.id}
                data-testid={`security-hotspot-item-${hs.id}`}
                className={`px-3.5 py-2.5 transition-colors ${
                  isFocused
                    ? 'bg-sky-50/75 dark:bg-slate-800/80'
                    : 'hover:bg-slate-50/90 dark:hover:bg-slate-800/45'
                }`}
              >
                {/* Unboxed Metadata Line */}
                <div className="flex items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <div className="flex items-center gap-1.5 min-w-0 truncate">
                    <span className={sevTextClass}>{sevLabel}</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700 dark:text-slate-300">{hs.code}</span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{CATEGORY_LABEL[hs.category]}</span>
                  </div>
                  <span className="shrink-0 text-slate-700 dark:text-slate-300 font-semibold">
                    Risk {hs.riskScore}
                  </span>
                </div>

                {/* Title & Threat Vector */}
                <div className="mt-1 text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                  {hs.title}
                </div>
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {hs.threatVector}
                </p>

                {/* Actions Row */}
                <div className="mt-2 flex items-center justify-between gap-2">
                  <button
                    type="button"
                    data-testid={`focus-hotspot-btn-${hs.id}`}
                    onClick={() => onFocusHotspot(hs)}
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-600 hover:text-sky-600 dark:text-slate-400 dark:hover:text-sky-400 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Crosshair className="w-3 h-3" />
                    <span>Locate {hs.nodeName}</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`harden-hotspot-btn-${hs.id}`}
                    title={hs.remediationLabel}
                    onClick={() => onHardenHotspot(hs)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-slate-100 hover:bg-emerald-600 hover:text-white dark:bg-slate-800 dark:hover:bg-emerald-600 text-slate-800 dark:text-slate-200 border border-slate-200 dark:border-slate-700 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <ShieldAlert className="w-3 h-3" />
                    <span>Harden</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </aside>
  );
};
