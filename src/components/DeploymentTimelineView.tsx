import React, { useEffect, useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
  TimelineEventKind,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { formatUsd } from '../engine/costCalculator';
import {
  evaluateDeploymentTimeline,
  formatShortTimelineDate,
  formatTimelineTimestamp,
} from '../engine/deploymentTimeline';
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Pause,
  Play,
  RotateCcw,
  Search,
} from 'lucide-react';

interface DeploymentTimelineViewProps {
  blueprint: ArchitectureBlueprint;
  selectedNodeId: string | null;
  onInspectNodeInStudio: (nodeId: string) => void;
}

type EventFilterMode = 'all' | TimelineEventKind;

export const DeploymentTimelineView: React.FC<DeploymentTimelineViewProps> = ({
  blueprint,
  selectedNodeId,
  onInspectNodeInStudio,
}) => {
  // Baseline report without cutoff to obtain min/max bounds & milestone steps
  const fullReport = useMemo(() => evaluateDeploymentTimeline(blueprint), [blueprint]);

  // `null` means pinned to Latest (`fullReport.maxTimestampMs`), so live edits immediately show at the head
  const [scrubTimestampMs, setScrubTimestampMs] = useState<number | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [eventFilter, setEventFilter] = useState<EventFilterMode>('all');
  const [providerFilter, setProviderFilter] = useState<'all' | DeploymentEnvironment>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Reset scrubber to latest when switching to a different blueprint
  useEffect(() => {
    setScrubTimestampMs(null);
    setIsPlaying(false);
  }, [blueprint.id]);

  const effectiveCutoffMs =
    scrubTimestampMs === null
      ? fullReport.maxTimestampMs
      : Math.min(
          fullReport.maxTimestampMs,
          Math.max(fullReport.minTimestampMs, scrubTimestampMs),
        );

  const report = useMemo(
    () => evaluateDeploymentTimeline(blueprint, effectiveCutoffMs),
    [blueprint, effectiveCutoffMs],
  );

  // Automatic playback stepping across milestones
  useEffect(() => {
    if (!isPlaying || fullReport.milestones.length <= 1) return;
    const timer = window.setInterval(() => {
      setScrubTimestampMs((prev) => {
        const current = prev ?? fullReport.minTimestampMs;
        const nextMilestone = fullReport.milestones.find((m) => m.timestampMs > current);
        if (!nextMilestone) {
          setIsPlaying(false);
          return null;
        }
        if (nextMilestone.timestampMs >= fullReport.maxTimestampMs) {
          setIsPlaying(false);
          return null;
        }
        return nextMilestone.timestampMs;
      });
    }, 850);
    return () => window.clearInterval(timer);
  }, [isPlaying, fullReport.milestones, fullReport.minTimestampMs, fullReport.maxTimestampMs]);

  const scrubProgressRatio =
    fullReport.spanDurationMs > 0
      ? (effectiveCutoffMs - fullReport.minTimestampMs) / fullReport.spanDurationMs
      : 1;
  const scrubPct = Math.max(0, Math.min(100, scrubProgressRatio * 100));

  const handleStepMilestone = (direction: -1 | 1) => {
    setIsPlaying(false);
    const milestones = fullReport.milestones;
    if (milestones.length === 0) return;

    if (direction === -1) {
      const earlier = [...milestones]
        .reverse()
        .find((m) => m.timestampMs < effectiveCutoffMs - 1);
      if (earlier) {
        setScrubTimestampMs(earlier.timestampMs);
      } else {
        setScrubTimestampMs(fullReport.minTimestampMs);
      }
    } else {
      const later = milestones.find((m) => m.timestampMs > effectiveCutoffMs + 1);
      if (!later || later.timestampMs >= fullReport.maxTimestampMs) {
        setScrubTimestampMs(null);
      } else {
        setScrubTimestampMs(later.timestampMs);
      }
    }
  };

  const filteredEvents = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return [...report.events]
      .reverse()
      .filter((evt) => {
        if (eventFilter !== 'all' && evt.kind !== eventFilter) return false;
        if (providerFilter !== 'all' && evt.provider !== providerFilter) return false;
        if (
          q &&
          !evt.nodeName.toLowerCase().includes(q) &&
          !evt.region.toLowerCase().includes(q) &&
          !evt.serviceType.toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      });
  }, [report.events, eventFilter, providerFilter, searchQuery]);

  // SVG step curve geometry for cumulative monthly infrastructure cost over time
  const stepChartPath = useMemo(() => {
    const pts = fullReport.milestones;
    if (pts.length === 0) return { linePath: '', areaPath: '', maxCost: 0 };
    const maxCost = Math.max(1, ...pts.map((p) => p.cumulativeMonthlyCostUsd));
    const width = 640;
    const height = 104;
    const padY = 12;
    const usableH = height - padY * 2;
    const span = Math.max(1, fullReport.spanDurationMs);

    const coords = pts.map((p) => {
      const x =
        fullReport.spanDurationMs === 0
          ? width / 2
          : ((p.timestampMs - fullReport.minTimestampMs) / span) * width;
      const y = height - padY - (p.cumulativeMonthlyCostUsd / maxCost) * usableH;
      return { x, y };
    });

    let line = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`;
    for (let i = 1; i < coords.length; i++) {
      // Step-horizontal then vertical for discrete provisioning steps
      line += ` L ${coords[i].x.toFixed(1)} ${coords[i - 1].y.toFixed(1)} L ${coords[i].x.toFixed(1)} ${coords[i].y.toFixed(1)}`;
    }
    line += ` L ${width} ${coords[coords.length - 1].y.toFixed(1)}`;

    const area = `${line} L ${width} ${height - padY} L ${coords[0].x.toFixed(1)} ${height - padY} Z`;
    return { linePath: line, areaPath: area, maxCost };
  }, [fullReport.milestones, fullReport.minTimestampMs, fullReport.spanDurationMs]);

  if (blueprint.nodes.length === 0) {
    return (
      <div
        data-testid="deployment-timeline-view"
        className="h-full w-full flex items-center justify-center p-8 bg-slate-50 dark:bg-slate-950"
      >
        <div className="max-w-md text-center space-y-2">
          <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
            No Infrastructure Components in Blueprint
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Add cloud or on-premises components in Studio to track their{' '}
            <code className="font-mono">created_at</code> provisioning and{' '}
            <code className="font-mono">last_updated</code> configuration history over time.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="deployment-timeline-view"
      className="h-full w-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6"
    >
      <div className="max-w-[1360px] mx-auto space-y-6">
        {/* Header & Horizon Summary */}
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="space-y-1">
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              {blueprint.name} · {formatShortTimelineDate(fullReport.minTimestampMs)} -{' '}
              {formatShortTimelineDate(fullReport.maxTimestampMs)} · {fullReport.events.length}{' '}
              lifecycle events
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-slate-100">
              Deployment & Configuration Timeline
            </h1>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-2xl">
              Tracks infrastructure rollout and drift over time via per-node{' '}
              <code className="font-mono text-slate-800 dark:text-slate-200">created_at</code> and{' '}
              <code className="font-mono text-slate-800 dark:text-slate-200">last_updated</code>{' '}
              metadata. Scrub the horizon below to inspect active topology state at any point in time.
            </p>
          </div>

          <div className="text-left lg:text-right font-mono tabular-nums">
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              Inspected Horizon Timestamp
            </div>
            <div
              data-testid="timeline-cutoff-readout"
              className="text-sm font-semibold text-sky-600 dark:text-sky-400"
            >
              {formatTimelineTimestamp(report.cutoffTimestampIso)}
              {scrubTimestampMs === null ? ' · Latest' : ' · Historical Snapshot'}
            </div>
          </div>
        </div>

        {/* Interactive Time-Scrub Control Bar + 4-Column Horizon KPIs */}
        <section
          aria-label="Timeline Horizon Controls"
          className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Step to previous milestone"
                onClick={() => handleStepMilestone(-1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
                <span>Prev</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  if (!isPlaying && scrubTimestampMs === null) {
                    setScrubTimestampMs(fullReport.minTimestampMs);
                  }
                  setIsPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pause Replay' : 'Replay Rollout'}</span>
              </button>

              <button
                type="button"
                aria-label="Step to next milestone"
                onClick={() => handleStepMilestone(1)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
              >
                <span>Next</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                disabled={scrubTimestampMs === null && !isPlaying}
                onClick={() => {
                  setIsPlaying(false);
                  setScrubTimestampMs(null);
                }}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Latest Horizon</span>
              </button>
            </div>

            <div className="flex items-center gap-4 text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              <span>Start: {formatTimelineTimestamp(new Date(fullReport.minTimestampMs).toISOString())}</span>
              <span aria-hidden="true">·</span>
              <span>Head: {formatTimelineTimestamp(new Date(fullReport.maxTimestampMs).toISOString())}</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="timeline-horizon-slider" className="sr-only">
              Scrub Deployment Timeline Horizon
            </label>
            <input
              id="timeline-horizon-slider"
              data-testid="timeline-horizon-slider"
              type="range"
              min={0}
              max={1000}
              step={1}
              value={Math.round(scrubProgressRatio * 1000)}
              onChange={(e) => {
                setIsPlaying(false);
                const ratio = Number(e.target.value) / 1000;
                if (ratio >= 0.999) {
                  setScrubTimestampMs(null);
                } else {
                  setScrubTimestampMs(
                    Math.round(fullReport.minTimestampMs + ratio * fullReport.spanDurationMs),
                  );
                }
              }}
              className="w-full accent-sky-500 cursor-pointer"
            />
          </div>

          {/* 4-Column Horizon Metrics Strip */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 pt-3 border-t border-slate-200 dark:border-slate-800">
            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Provisioned Components
              </div>
              <div
                data-testid="timeline-provisioned-count"
                className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
              >
                {report.totalProvisionedAtCutoff} / {blueprint.nodes.length}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {report.pendingFutureNodesCount === 0
                  ? 'All blueprint nodes active'
                  : `${report.pendingFutureNodesCount} scheduled after horizon`}
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Modified Since Creation
              </div>
              <div
                data-testid="timeline-updated-count"
                className="text-lg font-semibold font-mono tabular-nums text-amber-600 dark:text-amber-400 mt-0.5"
              >
                {report.totalUpdatedAtCutoff}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                last_updated &gt; created_at
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Active Fleet Replicas
              </div>
              <div className="text-lg font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5">
                {report.activeReplicasAtCutoff} replicas
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {report.eventsUpToCutoff.length} events elapsed
              </div>
            </div>

            <div>
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Projected Monthly Burn at Horizon
              </div>
              <div className="text-lg font-semibold font-mono tabular-nums text-emerald-600 dark:text-emerald-400 mt-0.5">
                {formatUsd(report.monthlyCostAtCutoffUsd)}/mo
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                {formatUsd(report.monthlyCostAtCutoffUsd * 12)}/yr run-rate
              </div>
            </div>
          </div>
        </section>

        {/* Main 2-Column Analytical Split: Swimlane Lifespan Matrix + Cumulative Capacity Chart */}
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
          {/* Left 8 cols: Component Lifespan & Update Swimlanes */}
          <section
            aria-label="Component Lifespan Swimlanes"
            className="xl:col-span-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Component Provisioning & Mutation Swimlanes
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Ordered by initial <code className="font-mono">created_at</code> provisioning timestamp across cloud & on-prem tiers
                </p>
              </div>
              <div className="flex items-center gap-4 text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rotate-45 bg-sky-500" />
                  created_at
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="inline-block w-2.5 h-2.5 rounded-full border-2 border-amber-400 bg-slate-900" />
                  last_updated
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
              {report.nodeSpans.map((span) => {
                const prov = PROVIDER_META[span.provider];
                const isSelected = span.nodeId === selectedNodeId;
                const activeBarEndPct = Math.max(span.createdOffsetPct, scrubPct);

                return (
                  <div
                    key={span.nodeId}
                    data-testid={`timeline-node-row-${span.nodeId}`}
                    className={`py-3 flex flex-col sm:flex-row sm:items-center gap-3 transition-opacity ${
                      span.isProvisionedAtCutoff ? 'opacity-100' : 'opacity-45'
                    } ${isSelected ? 'bg-sky-500/5 -mx-2 px-2 rounded' : ''}`}
                  >
                    <div className="sm:w-56 shrink-0 min-w-0">
                      <div className="flex items-center justify-between gap-2">
                        <button
                          type="button"
                          onClick={() => onInspectNodeInStudio(span.nodeId)}
                          className="text-xs font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 truncate text-left"
                        >
                          {span.nodeName}
                        </button>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                        {prov.shortLabel} · T{span.tier} · {span.replicas}x · {span.region}
                      </div>
                    </div>

                    {/* Horizontal Timeline Track (Pure SVG - zero inline CSS styles) */}
                    <div className="flex-1 h-7 rounded bg-slate-100/80 dark:bg-slate-950/70 px-2 flex items-center">
                      <svg
                        viewBox="0 0 400 28"
                        preserveAspectRatio="none"
                        className="w-full h-7 overflow-visible"
                        aria-hidden="true"
                      >
                        <rect
                          x={(span.createdOffsetPct / 100) * 400}
                          y={12.5}
                          width={Math.max(4, ((100 - span.createdOffsetPct) / 100) * 400)}
                          height={3}
                          rx={1.5}
                          className="fill-slate-300/70 dark:fill-slate-800"
                        />
                        {span.isProvisionedAtCutoff && (
                          <rect
                            x={(span.createdOffsetPct / 100) * 400}
                            y={11.5}
                            width={Math.max(
                              5,
                              ((activeBarEndPct - span.createdOffsetPct) / 100) * 400,
                            )}
                            height={5}
                            rx={2}
                            fill={prov.accentHex}
                            fillOpacity={0.82}
                          />
                        )}
                        <line
                          x1={(scrubPct / 100) * 400}
                          y1={0}
                          x2={(scrubPct / 100) * 400}
                          y2={28}
                          stroke="#0ea5e9"
                          strokeOpacity={0.7}
                          strokeWidth={1}
                        />
                        <circle
                          cx={(span.createdOffsetPct / 100) * 400}
                          cy={14}
                          r={4.2}
                          fill="#0ea5e9"
                        >
                          <title>created_at: {span.createdAtIso}</title>
                        </circle>
                        {span.wasUpdatedAfterCreation && (
                          <circle
                            cx={(span.updatedOffsetPct / 100) * 400}
                            cy={14}
                            r={5}
                            fill={span.isUpdatedAtCutoff ? '#f59e0b' : '#0f172a'}
                            fillOpacity={span.isUpdatedAtCutoff ? 0.35 : 0.9}
                            stroke={span.isUpdatedAtCutoff ? '#fbbf24' : '#64748b'}
                            strokeWidth={2}
                          >
                            <title>last_updated: {span.lastUpdatedIso}</title>
                          </circle>
                        )}
                      </svg>
                    </div>

                    {/* Exact Timestamp Readouts */}
                    <div className="sm:w-44 shrink-0 text-right font-mono tabular-nums text-[11px] leading-tight">
                      <div className="text-slate-700 dark:text-slate-300">
                        C: {formatTimelineTimestamp(span.createdAtIso).slice(0, 16)}
                      </div>
                      <div
                        className={
                          span.wasUpdatedAfterCreation
                            ? 'text-amber-600 dark:text-amber-400'
                            : 'text-slate-400 dark:text-slate-500'
                        }
                      >
                        U: {formatTimelineTimestamp(span.lastUpdatedIso).slice(0, 16)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* Right 4 cols: Cumulative Infrastructure Cost & Capacity Curve */}
          <section
            aria-label="Cumulative Infrastructure Rollout Curve"
            className="xl:col-span-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cumulative Monthly Burn Trajectory
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Step-wise cost accumulation as nodes reach <code className="font-mono">created_at</code>
              </p>
            </div>

            <div className="relative rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-3">
              <svg
                viewBox="0 0 640 104"
                className="w-full h-28 overflow-visible"
                role="img"
                aria-label="Cumulative monthly infrastructure cost step chart"
              >
                <defs>
                  <linearGradient id="timelineCostFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#0ea5e9" stopOpacity="0.28" />
                    <stop offset="100%" stopColor="#0ea5e9" stopOpacity="0.02" />
                  </linearGradient>
                </defs>
                {stepChartPath.areaPath && (
                  <path d={stepChartPath.areaPath} fill="url(#timelineCostFill)" />
                )}
                {stepChartPath.linePath && (
                  <path
                    d={stepChartPath.linePath}
                    fill="none"
                    stroke="#0ea5e9"
                    strokeWidth="2.2"
                  />
                )}
                <line
                  x1={(scrubPct / 100) * 640}
                  y1={4}
                  x2={(scrubPct / 100) * 640}
                  y2={100}
                  stroke="#f59e0b"
                  strokeWidth="1.5"
                  strokeDasharray="4 3"
                />
              </svg>
              <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-1">
                <span>{formatShortTimelineDate(fullReport.minTimestampMs)}</span>
                <span>Peak: {formatUsd(stepChartPath.maxCost)}/mo</span>
                <span>{formatShortTimelineDate(fullReport.maxTimestampMs)}</span>
              </div>
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                Rollout Milestones ({fullReport.milestones.length})
              </div>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 text-xs font-mono tabular-nums">
                {[...fullReport.milestones].reverse().map((m) => {
                  const isActiveMilestone = Math.abs(m.timestampMs - effectiveCutoffMs) < 1000;
                  return (
                    <button
                      key={m.timestampIso}
                      type="button"
                      onClick={() => {
                        setIsPlaying(false);
                        setScrubTimestampMs(
                          m.timestampMs >= fullReport.maxTimestampMs ? null : m.timestampMs,
                        );
                      }}
                      className={`w-full py-2 px-2 flex items-center justify-between text-left rounded transition-colors ${
                        isActiveMilestone
                          ? 'bg-sky-500/10 text-sky-600 dark:text-sky-300 font-semibold'
                          : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <span>{formatTimelineTimestamp(m.timestampIso)}</span>
                      <span>
                        {m.activeNodeCount}n · {formatUsd(m.cumulativeMonthlyCostUsd)}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </section>
        </div>

        {/* Chronological Change Event Audit Table */}
        <section
          aria-label="Infrastructure Lifecycle Audit Log"
          className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
        >
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Chronological Infrastructure Change Log
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Full <code className="font-mono">created_at</code> and{' '}
                <code className="font-mono">last_updated</code> ledger across all blueprint components
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {/* Segmented Event Kind Filter */}
              <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                {(
                  [
                    { id: 'all', label: `All (${report.events.length})` },
                    {
                      id: 'created',
                      label: `Created (${report.events.filter((e) => e.kind === 'created').length})`,
                    },
                    {
                      id: 'updated',
                      label: `Updated (${report.events.filter((e) => e.kind === 'updated').length})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setEventFilter(tab.id)}
                    className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      eventFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <label htmlFor="timeline-provider-filter" className="sr-only">
                Filter by Cloud Provider
              </label>
              <select
                id="timeline-provider-filter"
                value={providerFilter}
                onChange={(e) =>
                  setProviderFilter(e.target.value as 'all' | DeploymentEnvironment)
                }
                className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="all">All Providers</option>
                <option value="aws">AWS</option>
                <option value="gcp">GCP</option>
                <option value="azure">Azure</option>
                <option value="on-prem">On-Premises</option>
                <option value="hybrid">Hybrid</option>
              </select>

              <div className="relative">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="search"
                  aria-label="Search timeline events"
                  placeholder="Filter component or region..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 w-48"
                />
              </div>
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/50 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-2.5 px-4">Event Timestamp</th>
                  <th className="py-2.5 px-4">Lifecycle Change</th>
                  <th className="py-2.5 px-4">Component</th>
                  <th className="py-2.5 px-4">created_at</th>
                  <th className="py-2.5 px-4">last_updated</th>
                  <th className="py-2.5 px-4 text-right">Monthly Cost</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredEvents.length === 0 ? (
                  <tr>
                    <td
                      colSpan={7}
                      className="py-8 text-center text-slate-500 dark:text-slate-400"
                    >
                      No timeline events match the current filter criteria.
                    </td>
                  </tr>
                ) : (
                  filteredEvents.map((evt) => {
                    const isAfterHorizon = evt.timestampMs > effectiveCutoffMs;
                    return (
                      <tr
                        key={evt.id}
                        data-testid={`timeline-event-row-${evt.id}`}
                        className={`hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors ${
                          isAfterHorizon ? 'opacity-45' : ''
                        }`}
                      >
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-800 dark:text-slate-200 whitespace-nowrap">
                          {formatTimelineTimestamp(evt.timestampIso)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-mono font-medium ${
                              evt.kind === 'updated'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-sky-600 dark:text-sky-400'
                            }`}
                          >
                            {evt.kind === 'updated' ? 'Updated' : 'Provisioned'}
                          </span>
                          <span className="text-slate-400 dark:text-slate-500">
                            {' · '}
                            {evt.summary}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {evt.nodeName}{' '}
                          <span className="text-slate-500 dark:text-slate-400 font-normal font-mono">
                            · {PROVIDER_META[evt.provider].shortLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {evt.createdAtIso}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                          {evt.lastUpdatedIso}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100 whitespace-nowrap">
                          {formatUsd(evt.monthlyCostUsd)}/mo
                        </td>
                        <td className="py-2.5 px-4 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onInspectNodeInStudio(evt.nodeId)}
                            className="inline-flex items-center gap-1 text-sky-600 dark:text-sky-400 hover:underline font-medium"
                          >
                            <span>Inspect</span>
                            <ArrowUpRight className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>
    </div>
  );
};
