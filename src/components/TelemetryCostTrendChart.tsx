import React, { useMemo, useState } from 'react';
import { ArchitectureBlueprint } from '../types/architecture';
import { AutoScalingSimulationReport } from '../engine/autoScaler';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import {
  buildSixMonthCostTrendReport,
  MonthlyCostTrendPoint,
} from '../engine/costTrendForecast';
import { AlertTriangle, CheckCircle2, TrendingUp } from 'lucide-react';

interface TelemetryCostTrendChartProps {
  blueprint: ArchitectureBlueprint;
  costSummary: BlueprintCostSummary;
  autoScaleReport: AutoScalingSimulationReport;
}

type HorizonMode = '6m-plus-forecast' | '6m-only';

export const TelemetryCostTrendChart: React.FC<TelemetryCostTrendChartProps> = ({
  blueprint,
  costSummary,
  autoScaleReport,
}) => {
  const [horizonMode, setHorizonMode] = useState<HorizonMode>('6m-plus-forecast');
  const [showAutoScaleOverlay, setShowAutoScaleOverlay] = useState<boolean>(true);
  const [selectedPointIndex, setSelectedPointIndex] = useState<number>(5);

  const report = useMemo(
    () => buildSixMonthCostTrendReport(blueprint, costSummary, autoScaleReport),
    [blueprint, costSummary, autoScaleReport],
  );

  const visiblePoints = useMemo<MonthlyCostTrendPoint[]>(
    () =>
      horizonMode === '6m-plus-forecast'
        ? report.allPoints
        : report.historicalMonths,
    [horizonMode, report],
  );

  const activePoint =
    visiblePoints.find((pt) => pt.index === selectedPointIndex) ??
    report.historicalMonths[5] ??
    visiblePoints[visiblePoints.length - 1];

  // SVG coordinate layout
  const svgW = 920;
  const svgH = 264;
  const padLeft = 66;
  const padRight = 24;
  const padTop = 26;
  const padBottom = 46;
  const plotW = svgW - padLeft - padRight;
  const plotH = svgH - padTop - padBottom;

  const maxDataValue = Math.max(
    100,
    ...visiblePoints.map((p) =>
      Math.max(
        p.totalMonthlyUsd,
        showAutoScaleOverlay ? p.autoScaledScenarioUsd : 0,
      ),
    ),
    report.aggregateRegionalBudgetCapUsd * 1.05,
  );
  // Nice ceiling rounded to nearest 250
  const yMax = Math.ceil(maxDataValue / 250) * 250;

  const yAt = (usd: number): number => {
    const clamped = Math.max(0, Math.min(yMax, usd));
    return Number((padTop + plotH - (clamped / yMax) * plotH).toFixed(1));
  };

  const slotW = plotW / Math.max(1, visiblePoints.length);
  const barW = Math.min(46, Math.max(24, Math.round(slotW * 0.48)));
  const xCenterAt = (idxInVisible: number): number =>
    Number((padLeft + slotW * idxInVisible + slotW / 2).toFixed(1));

  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((ratio) => Math.round(yMax * ratio));

  const historicalLinePoints = visiblePoints
    .slice(0, 6)
    .map((pt, i) => `${xCenterAt(i)},${yAt(pt.totalMonthlyUsd)}`)
    .join(' ');

  const forecastLinePoints =
    horizonMode === '6m-plus-forecast' && visiblePoints.length > 6
      ? visiblePoints
          .slice(5)
          .map((pt, offsetIdx) => `${xCenterAt(5 + offsetIdx)},${yAt(pt.totalMonthlyUsd)}`)
          .join(' ')
      : '';

  const autoScaleLinePoints =
    showAutoScaleOverlay && visiblePoints.length >= 6
      ? visiblePoints
          .slice(5)
          .map(
            (pt, offsetIdx) =>
              `${xCenterAt(5 + offsetIdx)},${yAt(pt.autoScaledScenarioUsd)}`,
          )
          .join(' ')
      : '';

  const capY =
    report.aggregateRegionalBudgetCapUsd > 0
      ? yAt(report.aggregateRegionalBudgetCapUsd)
      : null;

  const forecastDividerX =
    horizonMode === '6m-plus-forecast' && visiblePoints.length > 6
      ? Number((padLeft + slotW * 6).toFixed(1))
      : null;

  return (
    <section
      aria-label="6-Month Monthly Cost Trend and Budget Burn Forecast"
      data-testid="telemetry-cost-trend-section"
      data-current-burn-usd={report.currentMonthlyBurnUsd}
      data-six-month-growth-pct={report.sixMonthGrowthPct}
      data-forecast-quarter-usd={report.projectedNextQuarterBurnUsd}
      className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Header & Interactive Horizon / Overlay Controls */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              6-Month Monthly Cost Trend &amp; Budget Burn Forecast
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Models past 6-month spend trajectory from {costSummary.totalReplicas} active replicas across{' '}
            {blueprint.nodes.length} components and projects forward monthly burn velocity.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            data-testid="toggle-autoscale-burn-overlay"
            aria-pressed={showAutoScaleOverlay}
            onClick={() => setShowAutoScaleOverlay((prev) => !prev)}
            className={`px-2.5 py-1.5 rounded border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              showAutoScaleOverlay
                ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-500/60 text-emerald-800 dark:text-emerald-300 font-semibold'
                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-slate-400'
            }`}
          >
            {showAutoScaleOverlay ? 'Auto-Scale Forecast: Shown' : 'Compare Auto-Scaled Burn'}
          </button>

          <div
            role="group"
            aria-label="Cost Trend Horizon"
            className="inline-flex items-center gap-0.5 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            <button
              type="button"
              data-testid="cost-trend-horizon-6m-only"
              aria-pressed={horizonMode === '6m-only'}
              onClick={() => {
                setHorizonMode('6m-only');
                if (selectedPointIndex > 5) setSelectedPointIndex(5);
              }}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                horizonMode === '6m-only'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Past 6 Months
            </button>
            <button
              type="button"
              data-testid="cost-trend-horizon-forecast"
              aria-pressed={horizonMode === '6m-plus-forecast'}
              onClick={() => setHorizonMode('6m-plus-forecast')}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                horizonMode === '6m-plus-forecast'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              6-Mo + Q+1 Forecast
            </button>
          </div>
        </div>
      </div>

      {/* Burn Rate KPI Strip (Flat divider grid, zero nested cards) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40">
        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            6-Month Avg Monthly Burn
          </div>
          <div
            data-testid="cost-trend-6m-avg"
            className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
          >
            {formatUsd(report.sixMonthAverageMonthlyUsd)}/mo
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            6-mo cumulative: {formatUsd(report.sixMonthTotalSpendUsd)}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Current Replica Burn Rate
          </div>
          <div
            data-testid="cost-trend-current-burn"
            className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
          >
            {formatUsd(report.currentMonthlyBurnUsd)}/mo
          </div>
          <div className="text-[11px] font-mono tabular-nums text-sky-700 dark:text-sky-400 mt-0.5">
            {report.sixMonthGrowthPct >= 0 ? '+' : ''}
            {report.sixMonthGrowthPct}% over 6 mos ·{' '}
            {report.latestMomDeltaPct >= 0 ? '+' : ''}
            {report.latestMomDeltaPct}% MoM
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Forecast Next-Quarter Burn
          </div>
          <div
            data-testid="cost-trend-q1-forecast"
            className="text-base font-semibold font-mono tabular-nums text-slate-900 dark:text-slate-100 mt-0.5"
          >
            {formatUsd(report.projectedNextQuarterBurnUsd)} / 3 mos
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            Next mo: {formatUsd(report.projectedNextMonthBurnUsd)} (
            {report.monthlyBurnVelocityPct >= 0 ? '+' : ''}
            {report.monthlyBurnVelocityPct}%/mo velocity)
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Regional Budget Cap Posture
          </div>
          <div className="flex items-center gap-1.5 mt-0.5">
            {report.burnStatus === 'exceeding-cap' ? (
              <AlertTriangle className="w-4 h-4 text-red-600 dark:text-red-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            )}
            <span
              data-testid="cost-trend-budget-posture"
              className={`text-sm font-semibold font-mono tabular-nums ${
                report.burnStatus === 'exceeding-cap'
                  ? 'text-red-600 dark:text-red-400'
                  : report.burnStatus === 'approaching-cap'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {report.burnStatus === 'exceeding-cap'
                ? 'Regional Cap Exceeded'
                : report.burnStatus === 'approaching-cap'
                  ? 'Approaching Cap'
                  : 'Within Regional Caps'}
            </span>
          </div>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            Aggregate cap: {formatUsd(report.aggregateRegionalBudgetCapUsd)}/mo
          </div>
        </div>
      </div>

      {/* Interactive Stacked Bar + Burn Trajectory SVG Chart */}
      {blueprint.nodes.length > 0 ? (
        <div className="p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-4">
              <span className="inline-flex items-center gap-1.5">
                <svg aria-hidden="true" viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0">
                  <rect width="10" height="10" rx="2" fill="#0284c7" />
                </svg>
                Compute &amp; Ingress
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg aria-hidden="true" viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0">
                  <rect width="10" height="10" rx="2" fill="#0d9488" />
                </svg>
                Stateful Data &amp; Messaging
              </span>
              <span className="inline-flex items-center gap-1.5">
                <svg aria-hidden="true" viewBox="0 0 10 10" className="w-2.5 h-2.5 shrink-0">
                  <rect width="10" height="10" rx="2" fill="#64748b" />
                </svg>
                Observability &amp; Security
              </span>
              {showAutoScaleOverlay && (
                <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-semibold">
                  <svg aria-hidden="true" viewBox="0 0 16 6" className="w-4 h-1.5 shrink-0">
                    <line
                      x1="0"
                      y1="3"
                      x2="16"
                      y2="3"
                      stroke="#10b981"
                      strokeWidth="2.5"
                      strokeDasharray="3 2"
                    />
                  </svg>
                  Auto-Scaled Trajectory ({formatUsd(report.autoScaledMonthlyBurnUsd)}/mo now)
                </span>
              )}
            </div>
            <span className="text-slate-500 dark:text-slate-400">
              Click any month bar to inspect tier burn breakdown
            </span>
          </div>

          <div className="w-full overflow-x-auto">
            <svg
              data-testid="telemetry-cost-trend-svg"
              viewBox={`0 0 ${svgW} ${svgH}`}
              role="img"
              aria-label="6-month monthly infrastructure cost trend and 3-month burn rate forecast chart"
              className="w-full h-auto min-w-[680px] block select-none"
            >
              {/* Forecast background zone */}
              {forecastDividerX !== null && (
                <g>
                  <rect
                    x={forecastDividerX}
                    y={padTop}
                    width={svgW - padRight - forecastDividerX}
                    height={plotH}
                    fill="#0ea5e9"
                    fillOpacity="0.05"
                  />
                  <line
                    x1={forecastDividerX}
                    y1={padTop - 8}
                    x2={forecastDividerX}
                    y2={padTop + plotH}
                    stroke="#64748b"
                    strokeWidth="1.2"
                    strokeDasharray="4 4"
                  />
                  <text
                    x={forecastDividerX + 8}
                    y={padTop + 12}
                    className="fill-sky-700 dark:fill-sky-400"
                    fontFamily="ui-monospace, Menlo, monospace"
                    fontSize="10"
                    fontWeight="700"
                  >
                    3-MO BURN FORECAST →
                  </text>
                </g>
              )}

              {/* Y-axis gridlines */}
              {yTicks.map((tickUsd) => {
                const y = yAt(tickUsd);
                return (
                  <g key={tickUsd}>
                    <line
                      x1={padLeft}
                      y1={y}
                      x2={svgW - padRight}
                      y2={y}
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeWidth="1"
                    />
                    <text
                      x={padLeft - 8}
                      y={y + 3.5}
                      textAnchor="end"
                      className="fill-slate-500 dark:fill-slate-400"
                      fontFamily="ui-monospace, Menlo, monospace"
                      fontSize="10.5"
                    >
                      ${tickUsd.toLocaleString()}
                    </text>
                  </g>
                );
              })}

              {/* Aggregate Regional Budget Cap Threshold Line */}
              {capY !== null && (
                <g>
                  <line
                    x1={padLeft}
                    y1={capY}
                    x2={svgW - padRight}
                    y2={capY}
                    stroke="#f59e0b"
                    strokeWidth="1.4"
                    strokeDasharray="6 4"
                  />
                  <text
                    x={padLeft + 6}
                    y={Math.max(padTop + 10, capY - 5)}
                    className="fill-amber-700 dark:fill-amber-400"
                    fontFamily="ui-monospace, Menlo, monospace"
                    fontSize="9.5"
                    fontWeight="700"
                  >
                    Aggregate Regional Cap: {formatUsd(report.aggregateRegionalBudgetCapUsd)}/mo
                  </text>
                </g>
              )}

              {/* Stacked Bars per Month */}
              {visiblePoints.map((pt, i) => {
                const cx = xCenterAt(i);
                const x = cx - barW / 2;
                const isForecast = pt.kind === 'forecast';
                const isSelected = activePoint?.index === pt.index;
                const fillOpacity = isForecast ? 0.58 : 0.92;

                const hCompute = (pt.computeAndEdgeUsd / yMax) * plotH;
                const hStateful = (pt.statefulAndDataUsd / yMax) * plotH;
                const hObs = (pt.observabilityAndSecurityUsd / yMax) * plotH;

                const yBase = padTop + plotH;
                const yCompute = yBase - hCompute;
                const yStateful = yCompute - hStateful;
                const yObs = yStateful - hObs;
                const totalTopY = yAt(pt.totalMonthlyUsd);

                return (
                  <g
                    key={pt.monthKey}
                    data-testid={`cost-trend-point-${pt.index}`}
                    onClick={() => setSelectedPointIndex(pt.index)}
                    style={{ cursor: 'pointer' }}
                  >
                    {/* Selection highlight column */}
                    {isSelected && (
                      <rect
                        x={cx - slotW * 0.42}
                        y={padTop}
                        width={slotW * 0.84}
                        height={plotH}
                        rx="6"
                        className="fill-sky-500/10 dark:fill-sky-400/10 stroke-sky-500/40"
                        strokeWidth="1"
                      />
                    )}

                    {/* Compute & Edge segment (bottom) */}
                    {hCompute > 0.5 && (
                      <rect
                        x={x}
                        y={yCompute}
                        width={barW}
                        height={Math.max(1, hCompute)}
                        fill="#0284c7"
                        fillOpacity={fillOpacity}
                      />
                    )}
                    {/* Stateful Data & Messaging segment (middle) */}
                    {hStateful > 0.5 && (
                      <rect
                        x={x}
                        y={yStateful}
                        width={barW}
                        height={Math.max(1, hStateful)}
                        fill="#0d9488"
                        fillOpacity={fillOpacity}
                      />
                    )}
                    {/* Observability & Security segment (top) */}
                    {hObs > 0.5 && (
                      <rect
                        x={x}
                        y={yObs}
                        width={barW}
                        height={Math.max(1, hObs)}
                        fill="#64748b"
                        fillOpacity={fillOpacity}
                      />
                    )}

                    {/* Dashed outline for forecast bars or current bar accent */}
                    {isForecast && (
                      <rect
                        x={x}
                        y={totalTopY}
                        width={barW}
                        height={Math.max(2, yBase - totalTopY)}
                        fill="none"
                        stroke="#0284c7"
                        strokeWidth="1.2"
                        strokeDasharray="3 2"
                      />
                    )}

                    {/* Dollar label above bar */}
                    <text
                      x={cx}
                      y={Math.max(13, totalTopY - 7)}
                      textAnchor="middle"
                      className={
                        pt.kind === 'current'
                          ? 'fill-slate-900 dark:fill-slate-100'
                          : isForecast
                            ? 'fill-sky-700 dark:fill-sky-300'
                            : 'fill-slate-700 dark:fill-slate-300'
                      }
                      fontFamily="ui-monospace, Menlo, monospace"
                      fontSize="10"
                      fontWeight={pt.kind === 'current' || isSelected ? '700' : '600'}
                    >
                      ${Math.round(pt.totalMonthlyUsd).toLocaleString()}
                    </text>

                    {/* X-axis month label */}
                    <text
                      x={cx}
                      y={yBase + 17}
                      textAnchor="middle"
                      className={
                        pt.kind === 'current'
                          ? 'fill-slate-900 dark:fill-slate-100'
                          : isForecast
                            ? 'fill-sky-700 dark:fill-sky-400'
                            : 'fill-slate-600 dark:fill-slate-400'
                      }
                      fontFamily="ui-monospace, Menlo, monospace"
                      fontSize="10.5"
                      fontWeight={pt.kind === 'current' || isSelected ? '700' : '500'}
                    >
                      {pt.shortLabel}
                    </text>
                    <text
                      x={cx}
                      y={yBase + 31}
                      textAnchor="middle"
                      className="fill-slate-400 dark:fill-slate-500"
                      fontFamily="ui-monospace, Menlo, monospace"
                      fontSize="9"
                    >
                      {pt.kind === 'current'
                        ? 'Current'
                        : isForecast
                          ? `M+${pt.monthOffset}`
                          : `${pt.activeReplicasEstimate}x rep`}
                    </text>
                  </g>
                );
              })}

              {/* Historical Burn Trend Line */}
              {visiblePoints.length >= 2 && (
                <polyline
                  fill="none"
                  stroke="#0f172a"
                  className="stroke-slate-900 dark:stroke-slate-100"
                  strokeWidth="2"
                  points={historicalLinePoints}
                />
              )}

              {/* Forecast Burn Trend Line */}
              {forecastLinePoints && (
                <polyline
                  fill="none"
                  stroke="#0284c7"
                  strokeWidth="2.2"
                  strokeDasharray="5 3"
                  points={forecastLinePoints}
                />
              )}

              {/* Auto-Scaled Recommended Burn Overlay Line */}
              {autoScaleLinePoints && (
                <g>
                  <polyline
                    fill="none"
                    stroke="#10b981"
                    strokeWidth="2.4"
                    strokeDasharray="4 3"
                    points={autoScaleLinePoints}
                  />
                  {visiblePoints.slice(5).map((pt, offsetIdx) => (
                    <circle
                      key={`as-${pt.monthKey}`}
                      cx={xCenterAt(5 + offsetIdx)}
                      cy={yAt(pt.autoScaledScenarioUsd)}
                      r="3.8"
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth="1.2"
                    />
                  ))}
                </g>
              )}
            </svg>
          </div>

          {/* Selected Month Inspector Strip (clean hairline top divider) */}
          {activePoint && (
            <div
              data-testid="cost-trend-selected-month-summary"
              className="pt-3 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {activePoint.fullLabel}{' '}
                  {activePoint.kind === 'current'
                    ? '(Current Scaling)'
                    : activePoint.kind === 'forecast'
                      ? '(Projected Burn)'
                      : '(Historical Scaling)'}
                </span>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span>Total: {formatUsd(activePoint.totalMonthlyUsd)}/mo</span>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span className="text-sky-700 dark:text-sky-400">
                  Compute/Edge: {formatUsd(activePoint.computeAndEdgeUsd)}
                </span>
                <span aria-hidden="true" className="text-slate-400">
                  ·
                </span>
                <span className="text-teal-700 dark:text-teal-400">
                  Stateful/Events: {formatUsd(activePoint.statefulAndDataUsd)}
                </span>
                <span aria-hidden="true" className="text-slate-400 hidden sm:inline">
                  ·
                </span>
                <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">
                  Obs/Sec: {formatUsd(activePoint.observabilityAndSecurityUsd)}
                </span>
              </div>

              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <span>~{activePoint.activeReplicasEstimate} replicas</span>
                {activePoint.index > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        activePoint.momDeltaUsd > 0
                          ? 'text-amber-700 dark:text-amber-400 font-semibold'
                          : 'text-emerald-700 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {activePoint.momDeltaUsd >= 0 ? '+' : '-'}
                      {formatUsd(Math.abs(activePoint.momDeltaUsd))} (
                      {activePoint.momDeltaPct >= 0 ? '+' : ''}
                      {activePoint.momDeltaPct}% MoM)
                    </span>
                  </>
                )}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
          Add components on the Studio Canvas to visualize the 6-month monthly cost trajectory and budget burn forecast.
        </div>
      )}
    </section>
  );
};
