import React, { useState } from 'react';
import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
  OptimizationSuggestion,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { AutoScalingSimulationReport } from '../engine/autoScaler';
import {
  ChaosPresetId,
  NetworkLatencySimulationReport,
} from '../engine/networkLatencySimulator';
import {
  BlueprintCostSummary,
  formatUsd,
  getTopCostConsumingNodes,
} from '../engine/costCalculator';
import { NetworkLatencySimulatorPanel } from './NetworkLatencySimulatorPanel';
import { TelemetryPerformanceHeatmap } from './TelemetryPerformanceHeatmap';
import { TelemetryCostTrendChart } from './TelemetryCostTrendChart';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  DollarSign,
  Flame,
  Sliders,
  Zap,
} from 'lucide-react';

interface TelemetryLabViewProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  costSummary: BlueprintCostSummary;
  latencySimReport: NetworkLatencySimulationReport;
  onChangeEdgeFault: (
    edgeId: string,
    patch: { addedLatencyMs?: number; packetLossPct?: number },
  ) => void;
  onApplyChaosPreset: (preset: ChaosPresetId) => void;
  onResetEdgeFaults: () => void;
  targetRps: number;
  onChangeRps: (rps: number) => void;
  onApplyOptimization: (suggestion: OptimizationSuggestion) => void;
  autoScaleReport: AutoScalingSimulationReport;
  autoScaleTargetUtilPct: number;
  onChangeAutoScaleTargetUtilPct: (pct: number) => void;
  liveAutoScaleEnabled: boolean;
  onToggleLiveAutoScale: () => void;
  onApplyAllAutoScaling: () => void;
  onApplySingleNodeAutoScale: (nodeId: string) => void;
}

const PROVIDER_TEXT_CLASS: Record<DeploymentEnvironment, string> = {
  aws: 'text-amber-600 dark:text-amber-400',
  azure: 'text-sky-600 dark:text-sky-400',
  gcp: 'text-emerald-600 dark:text-emerald-400',
  'on-prem': 'text-slate-600 dark:text-slate-300',
  hybrid: 'text-teal-600 dark:text-teal-400',
};

export const TelemetryLabView: React.FC<TelemetryLabViewProps> = ({
  blueprint,
  perfReport,
  costSummary,
  latencySimReport,
  onChangeEdgeFault,
  onApplyChaosPreset,
  onResetEdgeFaults,
  targetRps,
  onChangeRps,
  onApplyOptimization,
  autoScaleReport,
  autoScaleTargetUtilPct,
  onChangeAutoScaleTargetUtilPct,
  liveAutoScaleEnabled,
  onToggleLiveAutoScale,
  onApplyAllAutoScaling,
  onApplySingleNodeAutoScale,
}) => {
  const [showPerformanceHeatmap, setShowPerformanceHeatmap] = useState<boolean>(true);
  const maxSpanEnd = Math.max(
    10,
    ...perfReport.traceSpans.map((s) => s.startOffsetMs + s.durationMs),
  );

  const hasPendingReplicaChanges = autoScaleReport.recommendations.some(
    (r) => r.replicaDelta !== 0,
  );
  const hasNetworkFaults = latencySimReport.activeFaultCount > 0;
  const topCostSummary = getTopCostConsumingNodes(costSummary, 5);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 space-y-6">
      {/* Header & Interactive Traffic Load Simulator */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="min-w-0 flex-1">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
            02. Queueing Performance, Network Fault Injection &amp; Auto-Scaling Lab
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Simulates M/M/c saturation, per-edge network latency &amp; packet loss, and replica sizing across{' '}
            {blueprint.nodes.length} components.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-3 shrink-0">
          <button
            type="button"
            data-testid="toggle-telemetry-heatmap"
            aria-pressed={showPerformanceHeatmap}
            onClick={() => setShowPerformanceHeatmap((prev) => !prev)}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showPerformanceHeatmap
                ? 'bg-sky-600 border-sky-600 text-white font-semibold'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-sky-500'
            }`}
          >
            <Flame className="w-3.5 h-3.5" />
            <span>
              {showPerformanceHeatmap ? 'Performance Heatmap: ON' : 'Performance Heatmap: OFF'}
            </span>
          </button>

          <button
            type="button"
            data-testid="toggle-live-autoscale"
            aria-pressed={liveAutoScaleEnabled}
            onClick={onToggleLiveAutoScale}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              liveAutoScaleEnabled
                ? 'bg-emerald-600 border-emerald-600 text-white font-semibold'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-sky-500'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>
              {liveAutoScaleEnabled ? 'Live Auto-Scale: ON' : 'Live Auto-Scale: OFF'}
            </span>
          </button>

          <div className="flex items-center gap-4 bg-white dark:bg-slate-900 px-4 py-2 rounded-lg border border-slate-200 dark:border-slate-800">
            <label
              htmlFor="telemetry-rps-slider"
              className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap shrink-0"
            >
              Simulated Ingress Load
            </label>
            <input
              id="telemetry-rps-slider"
              data-testid="telemetry-rps-slider"
              type="range"
              min={400}
              max={12000}
              step={200}
              value={targetRps}
              onChange={(e) => onChangeRps(Number(e.target.value))}
              className="w-40 accent-sky-500"
            />
            <span
              data-testid="telemetry-rps-readout"
              className="text-sm font-mono font-semibold tabular-nums text-sky-600 dark:text-sky-400 w-24 text-right"
            >
              {targetRps.toLocaleString()} RPS
            </span>
          </div>
        </div>
      </div>

      {/* Top KPI Strip (Single-level flat surface, tabular numerals) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">Critical Path P50 / P95</div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            {perfReport.endToEndP50Ms}ms / {perfReport.endToEndP95Ms}ms
          </div>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            End-to-End Tail P99{hasNetworkFaults ? ' (Fault Active)' : ''}
          </div>
          <div
            data-testid="telemetry-p99-value"
            className={`text-xl font-semibold font-mono tabular-nums mt-1 ${
              perfReport.bottleneckCount > 0 || latencySimReport.p99DeltaMs > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {perfReport.endToEndP99Ms} ms
            {latencySimReport.p99DeltaMs > 0 && (
              <span className="ml-2 text-xs font-medium text-red-600 dark:text-red-400">
                (+{latencySimReport.p99DeltaMs}ms)
              </span>
            )}
          </div>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Active Bottlenecks · Availability
          </div>
          <div
            data-testid="telemetry-availability-value"
            className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1"
          >
            {perfReport.bottleneckCount} · {perfReport.availabilityPct}%
          </div>
        </div>

        <div className="p-4 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
          <div className="text-xs text-slate-500 dark:text-slate-400">
            Multi-Cloud Monthly Run Rate
          </div>
          <div className="text-xl font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-1">
            ${perfReport.totalMonthlyCostUsd.toLocaleString()}/mo
          </div>
        </div>
      </div>

      {/* Toggleable Real-Time CPU & Memory Performance Heatmap */}
      {showPerformanceHeatmap && (
        <TelemetryPerformanceHeatmap blueprint={blueprint} perfReport={perfReport} />
      )}

      {/* 6-Month Monthly Cost Trend & Budget Burn Forecast Chart */}
      <TelemetryCostTrendChart
        blueprint={blueprint}
        costSummary={costSummary}
        autoScaleReport={autoScaleReport}
      />

      {/* Top 5 Cost-Consuming Nodes Summary View */}
      <section
        aria-label="Top 5 Cost-Consuming Nodes"
        data-testid="telemetry-top-cost-nodes"
        data-top-cost-count={topCostSummary.topNodes.length}
        data-top-cost-share={topCostSummary.topShareOfBlueprintPct}
        className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <DollarSign className="w-4 h-4 text-amber-600 dark:text-amber-400 shrink-0" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Top 5 Cost-Consuming Nodes
              </h3>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Ranked by monthly infrastructure spend (replicas × monthly cost per unit) across {topCostSummary.totalBlueprintNodes} deployed components.
            </p>
          </div>

          <div
            data-testid="top-cost-summary-totals"
            className="flex flex-wrap items-center gap-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 shrink-0"
          >
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              Top {topCostSummary.topNodes.length}: {formatUsd(topCostSummary.topTotalMonthlyUsd)}/mo
            </span>
            <span aria-hidden="true" className="text-slate-400">·</span>
            <span className="text-amber-700 dark:text-amber-400 font-semibold">
              {topCostSummary.topShareOfBlueprintPct}% of total spend
            </span>
            {topCostSummary.remainingNodeCount > 0 && (
              <>
                <span aria-hidden="true" className="text-slate-400 hidden md:inline">·</span>
                <span className="text-slate-500 dark:text-slate-400 hidden md:inline">
                  {topCostSummary.remainingNodeCount} other node
                  {topCostSummary.remainingNodeCount === 1 ? '' : 's'}:{' '}
                  {formatUsd(topCostSummary.remainingMonthlyUsd)}/mo
                </span>
              </>
            )}
          </div>
        </div>

        {topCostSummary.topNodes.length > 0 ? (
          <div className="overflow-x-auto">
            <table
              data-testid="top-cost-nodes-table"
              className="w-full text-left border-collapse text-xs"
            >
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium w-12">Rank</th>
                  <th className="py-2.5 px-3 font-medium">Component &amp; Region</th>
                  <th className="py-2.5 px-3 font-medium text-right">Replicas × Unit Cost</th>
                  <th className="py-2.5 px-3 font-medium">Share of Blueprint Spend</th>
                  <th className="py-2.5 px-3 font-medium text-right">Monthly Spend</th>
                  <th className="py-2.5 px-4 font-medium text-right">Annual Projection</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {topCostSummary.topNodes.map((entry) => {
                  const prov = PROVIDER_META[entry.provider];
                  const barColor = entry.exceedsRegionalBudget
                    ? '#dc2626'
                    : entry.rank === 1
                      ? '#d97706'
                      : '#0284c7';
                  return (
                    <tr
                      key={entry.nodeId}
                      data-testid={`top-cost-node-row-${entry.nodeId}`}
                      data-rank={entry.rank}
                      data-monthly-cost={entry.monthlySubtotalUsd}
                      className={`transition-colors ${
                        entry.exceedsRegionalBudget
                          ? 'bg-red-50/40 dark:bg-red-950/15 hover:bg-red-50/70 dark:hover:bg-red-950/25'
                          : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2.5 px-4 font-mono tabular-nums font-bold text-slate-500 dark:text-slate-400">
                        #{entry.rank}
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="flex items-center gap-2">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {entry.nodeName}
                          </span>
                          {entry.exceedsRegionalBudget && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-mono font-semibold text-red-600 dark:text-red-400">
                              <AlertTriangle className="w-3 h-3 shrink-0" />
                              Over Cap
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 mt-0.5">
                          <span className={`font-semibold ${PROVIDER_TEXT_CLASS[entry.provider]}`}>
                            {prov.shortLabel}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.region}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{entry.category}</span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300 whitespace-nowrap">
                        {entry.replicas}x × {formatUsd(entry.monthlyCostPerReplica)}/mo
                      </td>
                      <td className="py-2.5 px-3 min-w-[170px]">
                        <div className="flex items-center gap-2.5">
                          <svg
                            aria-hidden="true"
                            viewBox="0 0 100 8"
                            preserveAspectRatio="none"
                            className="w-24 h-2 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden shrink-0 block"
                          >
                            <rect
                              x={0}
                              y={0}
                              width={Math.max(4, entry.relativeToLeaderPct)}
                              height={8}
                              rx={2}
                              fill={barColor}
                            />
                          </svg>
                          <span className="font-mono tabular-nums text-slate-700 dark:text-slate-300 font-medium">
                            {entry.sharePct}%
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                        {formatUsd(entry.monthlySubtotalUsd)}/mo
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {formatUsd(entry.annualSubtotalUsd)}/yr
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No components in the current blueprint yet. Add nodes on the canvas to analyze top infrastructure cost drivers.
          </div>
        )}
      </section>

      {/* Network Latency & Packet Loss Fault Injection Simulator */}
      <NetworkLatencySimulatorPanel
        report={latencySimReport}
        onChangeEdgeFault={onChangeEdgeFault}
        onApplyPreset={onApplyChaosPreset}
        onResetAllFaults={onResetEdgeFaults}
      />

      {/* Auto-Scaling Simulation Engine & Per-Node Suggested Scaling Policies */}
      <section
        aria-label="Auto-Scaling Simulation Engine"
        data-testid="autoscaling-simulation-section"
        data-recommended-replicas={autoScaleReport.recommendedTotalReplicas}
        className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
      >
        <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Auto-Scaling Simulation &amp; Suggested Per-Node Policies
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
              Replicas: {autoScaleReport.currentTotalReplicas} →{' '}
              {autoScaleReport.recommendedTotalReplicas} ({autoScaleReport.scaleOutCount} scale-out ·{' '}
              {autoScaleReport.scaleInCount} scale-in · {autoScaleReport.steadyCount} steady) · P99{' '}
              {autoScaleReport.currentEndToEndP99Ms}ms → {autoScaleReport.projectedEndToEndP99Ms}ms ·{' '}
              Cost {formatUsd(autoScaleReport.currentMonthlyCostUsd)} →{' '}
              {formatUsd(autoScaleReport.projectedMonthlyCostUsd)}/mo
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            <div
              role="group"
              aria-label="Auto-Scaler Target Utilization"
              className="inline-flex items-center gap-1 p-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs"
            >
              <Sliders className="w-3.5 h-3.5 ml-1.5 text-slate-500" />
              <span className="text-[11px] text-slate-500 dark:text-slate-400 px-1 whitespace-nowrap">
                Target Load:
              </span>
              {[55, 65, 75].map((pct) => (
                <button
                  key={pct}
                  type="button"
                  data-testid={`autoscale-target-${pct}`}
                  aria-pressed={autoScaleTargetUtilPct === pct}
                  onClick={() => onChangeAutoScaleTargetUtilPct(pct)}
                  className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums font-medium transition-colors whitespace-nowrap shrink-0 ${
                    autoScaleTargetUtilPct === pct
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {pct}%
                </button>
              ))}
            </div>

            <button
              type="button"
              data-testid="apply-autoscale-btn"
              disabled={!hasPendingReplicaChanges}
              onClick={onApplyAllAutoScaling}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-45 disabled:pointer-events-none text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Zap className="w-3.5 h-3.5" />
              {hasPendingReplicaChanges
                ? `Apply Auto-Scaled Replicas (${autoScaleReport.currentTotalReplicas} → ${autoScaleReport.recommendedTotalReplicas})`
                : 'Replicas Optimal for Load'}
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table
            data-testid="autoscaling-policy-table"
            className="w-full text-left border-collapse text-xs"
          >
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Component &amp; Unit Capacity</th>
                <th className="py-2.5 px-3 font-medium text-right">Arrival RPS</th>
                <th className="py-2.5 px-3 font-medium text-right">Dynamic Replicas</th>
                <th className="py-2.5 px-3 font-medium text-right">Load (Now → Scaled)</th>
                <th className="py-2.5 px-3 font-medium">Suggested Scaling Policy</th>
                <th className="py-2.5 px-4 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {autoScaleReport.recommendations.map((rec) => {
                const prov = PROVIDER_META[rec.provider];
                return (
                  <tr
                    key={rec.nodeId}
                    data-testid={`autoscale-row-${rec.nodeId}`}
                    data-direction={rec.direction}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <td className="py-2.5 px-4">
                      <div className="font-medium text-slate-900 dark:text-slate-100">
                        {rec.nodeName}
                      </div>
                      <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        <span className={`font-semibold ${PROVIDER_TEXT_CLASS[rec.provider]}`}>
                          {prov.shortLabel}
                        </span>
                        <span aria-hidden="true"> · </span>
                        <span>{rec.maxRpsPerReplica} max RPS/replica</span>
                      </div>
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {rec.incomingRps.toLocaleString()} RPS
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                      {rec.direction === 'scale-out' ? (
                        <span className="inline-flex items-center justify-end gap-1 font-semibold text-emerald-600 dark:text-emerald-400">
                          <ArrowUpRight className="w-3.5 h-3.5" />
                          {rec.currentReplicas}x → {rec.recommendedReplicas}x (+{rec.replicaDelta})
                        </span>
                      ) : rec.direction === 'scale-in' ? (
                        <span className="inline-flex items-center justify-end gap-1 font-semibold text-sky-600 dark:text-sky-400">
                          <ArrowDownRight className="w-3.5 h-3.5" />
                          {rec.currentReplicas}x → {rec.recommendedReplicas}x ({rec.replicaDelta})
                        </span>
                      ) : (
                        <span className="text-slate-600 dark:text-slate-400">
                          {rec.currentReplicas}x (steady)
                        </span>
                      )}
                    </td>

                    <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {rec.currentUtilizationPct}% → {rec.projectedUtilizationPct}%
                    </td>

                    <td className="py-2.5 px-3 font-mono tabular-nums text-[11px] text-slate-700 dark:text-slate-300">
                      <div className="font-semibold text-slate-900 dark:text-slate-100">
                        {rec.policy.policyKind} · Min {rec.policy.minReplicas} / Max{' '}
                        {rec.policy.maxReplicas} · Target {rec.policy.targetUtilizationPct}%
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        Out &gt;{rec.policy.scaleOutRpsPerReplica} RPS/pod (
                        {rec.policy.scaleOutCooldownSec}s) · In &lt;{rec.policy.scaleInRpsPerReplica}{' '}
                        RPS/pod ({rec.policy.scaleInCooldownSec}s)
                      </div>
                    </td>

                    <td className="py-2.5 px-4 text-right">
                      {rec.replicaDelta !== 0 ? (
                        <button
                          type="button"
                          data-testid={`apply-node-autoscale-${rec.nodeId}`}
                          onClick={() => onApplySingleNodeAutoScale(rec.nodeId)}
                          className="px-2.5 py-1 rounded bg-slate-100 hover:bg-sky-600 hover:text-white dark:bg-slate-800 dark:hover:bg-sky-600 text-slate-800 dark:text-slate-200 font-mono tabular-nums text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                        >
                          Scale to {rec.recommendedReplicas}x
                        </button>
                      ) : (
                        <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                          Balanced
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
        {/* High-Density Node Utilization & Latency Grid */}
        <div className="xl:col-span-2 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Component Queueing Saturation &amp; Tail Latency Matrix
            </h3>
            <span className="text-xs text-slate-500 font-mono tabular-nums">
              {perfReport.nodeMetrics.length} services monitored
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-4 font-medium">Component</th>
                  <th className="py-2.5 px-3 font-medium">Target</th>
                  <th className="py-2.5 px-3 font-medium text-right">Arrival / Cap</th>
                  <th className="py-2.5 px-3 font-medium text-right">Queue Load</th>
                  <th className="py-2.5 px-3 font-medium text-right">P95 / P99</th>
                  <th className="py-2.5 px-4 font-medium text-right">State</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {perfReport.nodeMetrics.map((m) => {
                  const prov = PROVIDER_META[m.provider];
                  return (
                    <tr
                      key={m.nodeId}
                      className="hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="py-2.5 px-4 font-medium text-slate-900 dark:text-slate-100">
                        {m.nodeName}
                      </td>
                      <td className="py-2.5 px-3 font-mono">
                        <span className={`font-semibold ${PROVIDER_TEXT_CLASS[m.provider]}`}>
                          {prov.shortLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {m.incomingRps} / {m.capacityRps}
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-900 dark:text-slate-100">
                        {Math.round(m.utilization * 100)}%
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {m.p95Ms}ms / {m.p99Ms}ms
                      </td>
                      <td className="py-2.5 px-4 text-right font-medium">
                        <span
                          className={
                            m.status === 'bottleneck'
                              ? 'text-red-600 dark:text-red-400'
                              : m.status === 'elevated'
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {m.status === 'bottleneck'
                            ? 'Bottleneck'
                            : m.status === 'elevated'
                              ? 'Elevated'
                              : 'Nominal'}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>

        {/* Automated Optimization Recommendations */}
        <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Suggested Topology Optimizations
            </h3>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800/80 flex-1">
            {perfReport.suggestions.length > 0 ? (
              perfReport.suggestions.map((sug) => (
                <div key={sug.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span
                      className={
                        sug.severity === 'high'
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-amber-600 dark:text-amber-400 font-semibold'
                      }
                    >
                      Priority: {sug.severity.toUpperCase()}
                    </span>
                    <span className="text-emerald-600 dark:text-emerald-400 tabular-nums">
                      {sug.estimatedLatencyDeltaMs} ms P99
                    </span>
                  </div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {sug.title}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {sug.rationale}
                  </p>
                  <button
                    type="button"
                    onClick={() => onApplyOptimization(sug)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Zap className="w-3.5 h-3.5" />
                    Apply Optimization
                  </button>
                </div>
              ))
            ) : (
              <div className="p-8 text-center text-xs text-slate-500 dark:text-slate-400">
                All nodes have comfortable queueing headroom at {targetRps.toLocaleString()} RPS. Increase simulated load above 4,500 RPS to stress-test bottlenecks.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Distributed OpenTelemetry Critical Path Waterfall */}
      <div className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            OpenTelemetry Critical-Path Trace Waterfall
          </h3>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            Trace Window: {maxSpanEnd.toFixed(1)} ms
          </span>
        </div>

        <div className="space-y-2.5">
          {perfReport.traceSpans.map((span) => {
            const leftPct = Math.min(88, (span.startOffsetMs / maxSpanEnd) * 100);
            const widthPct = Math.max(6, Math.min(100 - leftPct, (span.durationMs / maxSpanEnd) * 100));
            const barFill =
              span.status === 'critical'
                ? '#ef4444'
                : span.status === 'degraded'
                  ? '#f59e0b'
                  : '#0ea5e9';
            return (
              <div key={span.spanId} className="grid grid-cols-12 items-center gap-3 text-xs">
                <div className="col-span-4 sm:col-span-3 truncate font-medium text-slate-800 dark:text-slate-200">
                  {span.serviceName}
                </div>
                <div className="col-span-6 sm:col-span-7 h-5 rounded bg-slate-100 dark:bg-slate-800 overflow-hidden flex items-center">
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 100 12"
                    preserveAspectRatio="none"
                    className="w-full h-3 block"
                  >
                    <rect x={leftPct} y={0} width={widthPct} height={12} rx={2} fill={barFill} />
                  </svg>
                </div>
                <div className="col-span-2 text-right font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  {span.durationMs} ms
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
