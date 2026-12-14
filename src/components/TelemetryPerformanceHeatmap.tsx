import React, { useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import {
  evaluateTelemetryResourceHeatmap,
  TelemetryHeatmapBand,
  TelemetryHeatmapMetricMode,
} from '../engine/telemetryHeatmap';
import { Cpu, Flame, HardDrive } from 'lucide-react';

interface TelemetryPerformanceHeatmapProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
}

const BAND_SURFACE_CLASS: Record<TelemetryHeatmapBand, string> = {
  cool: 'bg-emerald-50/45 dark:bg-emerald-950/20 hover:bg-emerald-50/80 dark:hover:bg-emerald-950/30',
  moderate: 'bg-sky-50/50 dark:bg-sky-950/20 hover:bg-sky-50/85 dark:hover:bg-sky-950/35',
  warm: 'bg-amber-50/65 dark:bg-amber-950/25 hover:bg-amber-50/95 dark:hover:bg-amber-950/40',
  hot: 'bg-red-50/75 dark:bg-red-950/35 hover:bg-red-100/75 dark:hover:bg-red-950/50',
};

const BAND_TEXT_CLASS: Record<TelemetryHeatmapBand, string> = {
  cool: 'text-emerald-700 dark:text-emerald-400',
  moderate: 'text-sky-700 dark:text-sky-400',
  warm: 'text-amber-700 dark:text-amber-400',
  hot: 'text-red-700 dark:text-red-400',
};

const PROVIDER_SHORT_TEXT: Record<DeploymentEnvironment, string> = {
  aws: 'text-amber-600 dark:text-amber-400',
  azure: 'text-sky-600 dark:text-sky-400',
  gcp: 'text-emerald-600 dark:text-emerald-400',
  'on-prem': 'text-slate-600 dark:text-slate-300',
  hybrid: 'text-teal-600 dark:text-teal-400',
};

export const TelemetryPerformanceHeatmap: React.FC<TelemetryPerformanceHeatmapProps> = ({
  blueprint,
  perfReport,
}) => {
  const [metricMode, setMetricMode] = useState<TelemetryHeatmapMetricMode>('combined');
  const [sortBy, setSortBy] = useState<'load-desc' | 'tier-asc'>('load-desc');

  const report = useMemo(
    () => evaluateTelemetryResourceHeatmap(blueprint, perfReport, metricMode, sortBy),
    [blueprint, perfReport, metricMode, sortBy],
  );

  return (
    <section
      aria-label="Real-Time CPU and Memory Performance Heatmap"
      data-testid="telemetry-performance-heatmap"
      data-heatmap-mode={metricMode}
      data-hot-count={report.hotCount}
      className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Header & Controls */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Flame className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Real-Time CPU &amp; Memory Performance Heatmap
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Color-scales deployed components by live vCPU saturation and resident working-set memory under{' '}
            <span className="font-mono tabular-nums font-medium text-slate-700 dark:text-slate-300">
              {perfReport.targetRps.toLocaleString()} RPS
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Metric Mode Selector */}
          <div
            role="group"
            aria-label="Heatmap Resource Metric"
            className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: 'combined', label: 'Combined Peak' },
                { id: 'cpu', label: 'CPU %' },
                { id: 'memory', label: 'Memory %' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`heatmap-mode-${opt.id}`}
                aria-pressed={metricMode === opt.id}
                onClick={() => setMetricMode(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  metricMode === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Sort Order Selector */}
          <div
            role="group"
            aria-label="Heatmap Sort Order"
            className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              data-testid="heatmap-sort-load"
              aria-pressed={sortBy === 'load-desc'}
              onClick={() => setSortBy('load-desc')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'load-desc'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Peak Load
            </button>
            <button
              type="button"
              data-testid="heatmap-sort-tier"
              aria-pressed={sortBy === 'tier-asc'}
              onClick={() => setSortBy('tier-asc')}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                sortBy === 'tier-asc'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Tier Order
            </button>
          </div>
        </div>
      </div>

      {/* Summary & Thermal Scale Legend Strip */}
      <div className="px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div
          data-testid="telemetry-heatmap-summary"
          className="flex flex-wrap items-center gap-2 font-mono tabular-nums text-slate-700 dark:text-slate-300"
        >
          <span>
            Avg CPU: <strong className="text-slate-900 dark:text-slate-100">{report.averageCpuPct}%</strong>
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span>
            Avg Mem: <strong className="text-slate-900 dark:text-slate-100">{report.averageMemoryPct}%</strong>
          </span>
          <span aria-hidden="true" className="text-slate-400">·</span>
          <span>
            Peak CPU:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {report.peakCpuPct}%{report.peakCpuNodeName ? ` (${report.peakCpuNodeName})` : ''}
            </strong>
          </span>
          <span aria-hidden="true" className="text-slate-400 hidden lg:inline">·</span>
          <span className="hidden lg:inline text-slate-500 dark:text-slate-400">
            Fleet: {report.totalProvisionedCpuCores} vCPU / {report.totalProvisionedMemoryGb} GB RAM
          </span>
        </div>

        {/* Accessible Thermal Band Scale (Explicit labels + swatches, never color alone) */}
        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-emerald-500 inline-block" aria-hidden="true" />
            <span>Cool &lt;42% ({report.coolCount})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-sky-500 inline-block" aria-hidden="true" />
            <span>Moderate 42-67% ({report.moderateCount})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-amber-500 inline-block" aria-hidden="true" />
            <span>Elevated 68-84% ({report.warmCount})</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-xs bg-red-500 inline-block" aria-hidden="true" />
            <span>Hot &ge;85% ({report.hotCount})</span>
          </span>
        </div>
      </div>

      {/* Color-Scaled Heatmap Matrix (1px hairline grid - zero nested cards) */}
      {report.entries.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-px bg-slate-200 dark:bg-slate-800">
          {report.entries.map((entry) => {
            const prov = PROVIDER_META[entry.provider];
            return (
              <div
                key={entry.nodeId}
                data-testid={`telemetry-heatmap-tile-${entry.nodeId}`}
                data-band={entry.band}
                data-cpu-pct={entry.cpuUtilizationPct}
                data-memory-pct={entry.memoryUtilizationPct}
                className={`p-4 transition-colors flex flex-col justify-between gap-3 ${BAND_SURFACE_CLASS[entry.band]}`}
              >
                <div className="space-y-1">
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-xs text-slate-900 dark:text-slate-100 truncate">
                      {entry.nodeName}
                    </div>
                    <span
                      className={`font-mono tabular-nums text-[11px] font-semibold whitespace-nowrap shrink-0 ${BAND_TEXT_CLASS[entry.band]}`}
                    >
                      {entry.bandLabel} · {entry.activeMetricPct}%
                    </span>
                  </div>

                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    <span className={`font-semibold ${PROVIDER_SHORT_TEXT[entry.provider]}`}>
                      {prov.shortLabel}
                    </span>
                    <span aria-hidden="true"> · </span>
                    <span>{entry.region}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{entry.runtime}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{entry.replicas}x</span>
                  </div>
                </div>

                {/* Dual CPU & Memory Utilization Bars */}
                <div className="space-y-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <Cpu className="w-3 h-3 text-slate-400" />
                        <span>CPU ({entry.totalCpuCores} vCPU)</span>
                      </span>
                      <span
                        className={`font-semibold ${
                          metricMode === 'cpu'
                            ? 'text-slate-950 dark:text-white underline decoration-sky-500/60 underline-offset-2'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {entry.cpuUtilizationPct}%
                      </span>
                    </div>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 100 6"
                      preserveAspectRatio="none"
                      className="w-full h-1.5 rounded bg-slate-200/80 dark:bg-slate-800 overflow-hidden block"
                    >
                      <rect
                        x={0}
                        y={0}
                        width={Math.max(3, entry.cpuUtilizationPct)}
                        height={6}
                        rx={2}
                        fill={entry.cpuBarHex}
                      />
                    </svg>
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                      <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-300">
                        <HardDrive className="w-3 h-3 text-slate-400" />
                        <span>Memory ({entry.totalMemoryGb} GB)</span>
                      </span>
                      <span
                        className={`font-semibold ${
                          metricMode === 'memory'
                            ? 'text-slate-950 dark:text-white underline decoration-sky-500/60 underline-offset-2'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {entry.memoryUtilizationPct}%
                      </span>
                    </div>
                    <svg
                      aria-hidden="true"
                      viewBox="0 0 100 6"
                      preserveAspectRatio="none"
                      className="w-full h-1.5 rounded bg-slate-200/80 dark:bg-slate-800 overflow-hidden block"
                    >
                      <rect
                        x={0}
                        y={0}
                        width={Math.max(3, entry.memoryUtilizationPct)}
                        height={6}
                        rx={2}
                        fill={entry.memoryBarHex}
                      />
                    </svg>
                  </div>
                </div>

                {/* Footer Telemetry Line */}
                <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  <span>{entry.incomingRps.toLocaleString()} RPS</span>
                  <span>P99 {entry.p99Ms}ms</span>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          No deployed nodes available to visualize in the performance heatmap.
        </div>
      )}
    </section>
  );
};
