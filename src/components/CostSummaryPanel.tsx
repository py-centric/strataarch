import React, { useMemo, useState } from 'react';
import { ArchitectureBlueprint, DeploymentEnvironment } from '../types/architecture';
import {
  BlueprintCostSummary,
  calculateBlueprintCostSummary,
  formatUsd,
} from '../engine/costCalculator';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { formatMetadataTagsSummary } from '../engine/nodeMetadata';
import { AlertTriangle, ChevronDown, ChevronUp, RotateCcw } from 'lucide-react';

interface CostSummaryPanelProps {
  blueprint: ArchitectureBlueprint;
  costSummary?: BlueprintCostSummary;
  regionalBudgets: Record<string, number>;
  onUpdateRegionalBudget: (region: string, nextLimitUsd: number) => void;
  onResetRegionalBudgets: () => void;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
}

type CostPanelSubView = 'nodes' | 'budgets';

const PROVIDER_TEXT_CLASS: Record<DeploymentEnvironment, string> = {
  aws: 'text-amber-600 dark:text-amber-400',
  azure: 'text-sky-600 dark:text-sky-400',
  gcp: 'text-emerald-600 dark:text-emerald-400',
  'on-prem': 'text-slate-600 dark:text-slate-300',
  hybrid: 'text-teal-600 dark:text-teal-400',
};

export const CostSummaryPanel: React.FC<CostSummaryPanelProps> = ({
  blueprint,
  costSummary,
  regionalBudgets,
  onUpdateRegionalBudget,
  onResetRegionalBudgets,
  selectedNodeId,
  onSelectNode,
}) => {
  const [expandedBreakdown, setExpandedBreakdown] = useState<boolean>(true);
  const [subView, setSubView] = useState<CostPanelSubView>('nodes');

  const summary = useMemo(
    () => costSummary ?? calculateBlueprintCostSummary(blueprint, regionalBudgets),
    [blueprint, costSummary, regionalBudgets],
  );

  const providerSegments = useMemo(() => {
    let cursor = 0;
    return summary.providerBreakdown.map((prov) => {
      const width = Math.max(1.5, prov.sharePct);
      const seg = {
        ...prov,
        x: cursor,
        width,
      };
      cursor += width;
      return seg;
    });
  }, [summary.providerBreakdown]);

  const totalBarWidth = Math.max(
    100,
    providerSegments.reduce((acc, s) => acc + s.width, 0),
  );

  return (
    <section
      aria-label="Projected Monthly Infrastructure Cost"
      data-testid="cost-summary-panel"
      data-monthly-cost={summary.totalMonthlyCostUsd}
      data-budget-alert-count={summary.budgetAlerts.length}
      className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/70 shrink-0 flex flex-col max-h-[48%]"
    >
      {/* Header & Headline Monthly Cost */}
      <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <div>
            <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
              Projected Infrastructure Cost
            </h3>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
              <span>{summary.totalNodes} nodes</span>
              <span aria-hidden="true"> · </span>
              <span>{summary.totalReplicas} replicas</span>
              <span aria-hidden="true"> · </span>
              <span>{formatUsd(summary.projectedAnnualCostUsd)}/yr</span>
            </div>
          </div>

          <div className="text-right shrink-0">
            <div
              data-testid="projected-monthly-cost-value"
              className={`text-lg font-bold font-mono tabular-nums leading-tight ${
                summary.budgetAlerts.length > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatUsd(summary.totalMonthlyCostUsd)}
              <span className="text-xs font-normal text-slate-500 dark:text-slate-400">/mo</span>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              Avg {formatUsd(summary.avgCostPerReplicaUsd)}/replica
            </div>
          </div>
        </div>

        {/* Automated Regional Cost Alert Banner */}
        {summary.budgetAlerts.length > 0 && (
          <div
            role="status"
            aria-live="polite"
            data-testid="regional-budget-alerts"
            className="rounded border border-red-500/45 bg-red-500/10 dark:bg-red-950/50 px-2.5 py-1.5 space-y-1"
          >
            <div className="flex items-center justify-between gap-2 text-[11px]">
              <span className="inline-flex items-center gap-1 font-semibold text-red-700 dark:text-red-300">
                <AlertTriangle className="w-3.5 h-3.5 shrink-0 text-red-600 dark:text-red-400" />
                <span>
                  Regional Budget Exceeded ({summary.budgetAlerts.length})
                </span>
              </span>
              <button
                type="button"
                onClick={() => {
                  setExpandedBreakdown(true);
                  setSubView((prev) => (prev === 'budgets' ? 'nodes' : 'budgets'));
                }}
                className="font-mono text-[10px] font-medium text-red-700 dark:text-red-300 underline hover:text-red-900 dark:hover:text-red-100 whitespace-nowrap shrink-0"
              >
                {subView === 'budgets' ? 'View Red Nodes' : 'Edit Caps'}
              </button>
            </div>
            <div className="space-y-0.5">
              {summary.budgetAlerts.map((alert) => (
                <button
                  key={alert.id}
                  type="button"
                  onClick={() => {
                    if (alert.affectedNodeIds[0]) {
                      onSelectNode(alert.affectedNodeIds[0]);
                    }
                  }}
                  className="block w-full text-left font-mono tabular-nums text-[11px] text-red-700 dark:text-red-200 hover:underline truncate"
                >
                  {alert.region}: {formatUsd(alert.monthlyCostUsd)} /{' '}
                  {formatUsd(alert.budgetLimitUsd)}/mo (+{formatUsd(alert.overageUsd)} over ·{' '}
                  {alert.affectedNodeIds.length}{' '}
                  {alert.affectedNodeIds.length === 1 ? 'node' : 'nodes'})
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Proportional Provider Cost Bar (Pure SVG) */}
        {providerSegments.length > 0 && summary.totalMonthlyCostUsd > 0 && (
          <div className="space-y-1">
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${totalBarWidth} 4`}
              preserveAspectRatio="none"
              className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 block"
            >
              {providerSegments.map((seg) => (
                <rect
                  key={seg.provider}
                  x={seg.x}
                  y={0}
                  width={seg.width}
                  height={4}
                  fill={seg.accentHex}
                />
              ))}
            </svg>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
              {summary.providerBreakdown.map((prov, index) => (
                <React.Fragment key={prov.provider}>
                  {index > 0 && <span aria-hidden="true">·</span>}
                  <span>
                    <span className={`font-semibold ${PROVIDER_TEXT_CLASS[prov.provider]}`}>
                      {prov.shortLabel}
                    </span>{' '}
                    {formatUsd(prov.monthlyCostUsd)} ({prov.sharePct}%)
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Sub-Bar: Segmented Nodes vs Regional Budgets + Collapse Toggle */}
      <div className="flex items-center justify-between gap-2 px-4 py-1.5 bg-white/60 dark:bg-slate-900/60 border-b border-slate-200/60 dark:border-slate-800/60 text-[11px]">
        <div
          role="group"
          aria-label="Cost Calculator Breakdown Mode"
          className="inline-flex items-center gap-1 p-0.5 rounded bg-slate-200/70 dark:bg-slate-800"
        >
          <button
            type="button"
            data-testid="cost-tab-nodes"
            aria-pressed={subView === 'nodes'}
            onClick={() => {
              setSubView('nodes');
              setExpandedBreakdown(true);
            }}
            className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
              subView === 'nodes'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Nodes ({summary.nodeLineItems.length})
          </button>
          <button
            type="button"
            data-testid="cost-tab-budgets"
            aria-pressed={subView === 'budgets'}
            onClick={() => {
              setSubView('budgets');
              setExpandedBreakdown(true);
            }}
            className={`px-2 py-0.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
              subView === 'budgets'
                ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                : summary.budgetAlerts.length > 0
                  ? 'text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            Regional Caps ({summary.regionalBreakdown.length})
          </button>
        </div>

        <button
          type="button"
          aria-expanded={expandedBreakdown}
          onClick={() => setExpandedBreakdown((prev) => !prev)}
          className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium whitespace-nowrap shrink-0"
        >
          {expandedBreakdown ? (
            <>
              Hide <ChevronDown className="w-3 h-3" />
            </>
          ) : (
            <>
              Show <ChevronUp className="w-3 h-3" />
            </>
          )}
        </button>
      </div>

      {expandedBreakdown && subView === 'nodes' && (
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
          {summary.nodeLineItems.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
              Add components from the palette to project monthly infrastructure spend.
            </div>
          ) : (
            summary.nodeLineItems.map((item) => {
              const isSelected = selectedNodeId === item.nodeId;
              const isOverBudget = item.exceedsRegionalBudget;
              const provMeta = PROVIDER_META[item.provider];

              const rowStateClass = isOverBudget
                ? isSelected
                  ? 'bg-red-500/15 dark:bg-red-950/70 ring-1 ring-inset ring-red-500/60 text-red-950 dark:text-red-100'
                  : 'bg-red-500/10 dark:bg-red-950/45 hover:bg-red-500/15 dark:hover:bg-red-950/65 text-red-950 dark:text-red-100'
                : isSelected
                  ? 'bg-sky-500/10 text-slate-900 dark:text-slate-100'
                  : 'hover:bg-slate-100/80 dark:hover:bg-slate-900/80 text-slate-700 dark:text-slate-300';

              return (
                <button
                  key={item.nodeId}
                  type="button"
                  data-testid={`cost-node-row-${item.nodeId}`}
                  data-over-budget={isOverBudget ? 'true' : 'false'}
                  onClick={() => onSelectNode(item.nodeId)}
                  className={`w-full px-4 py-2 flex items-center justify-between gap-2 text-left text-xs transition-colors ${rowStateClass}`}
                >
                  <div className="min-w-0">
                    <div
                      className={`font-medium truncate flex items-center gap-1 ${
                        isOverBudget
                          ? 'text-red-700 dark:text-red-300 font-semibold'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {isOverBudget && (
                        <AlertTriangle className="w-3 h-3 shrink-0 text-red-600 dark:text-red-400" />
                      )}
                      <span className="truncate">{item.nodeName}</span>
                    </div>
                    <div
                      className={`text-[11px] font-mono tabular-nums truncate ${
                        isOverBudget
                          ? 'text-red-600/90 dark:text-red-300/90'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      <span className={`font-semibold ${PROVIDER_TEXT_CLASS[item.provider]}`}>
                        {provMeta.shortLabel}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{item.region}</span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {item.replicas} × {formatUsd(item.monthlyCostPerReplica)}
                      </span>
                    </div>
                    {Object.keys(item.metadataTags).length > 0 && (
                      <div
                        data-testid={`cost-node-tags-${item.nodeId}`}
                        className="text-[10px] font-mono text-sky-700 dark:text-sky-400 truncate mt-0.5"
                      >
                        {formatMetadataTagsSummary(item.metadataTags, ' · ')}
                      </div>
                    )}
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div
                      className={`font-semibold ${
                        isOverBudget
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {formatUsd(item.monthlySubtotalUsd)}
                    </div>
                    <div
                      className={`text-[10px] ${
                        isOverBudget
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {isOverBudget
                        ? `OVER ${formatUsd(item.regionBudgetLimitUsd)} CAP`
                        : `${item.sharePct}%`}
                    </div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      )}

      {expandedBreakdown && subView === 'budgets' && (
        <div className="flex-1 overflow-y-auto divide-y divide-slate-200/70 dark:divide-slate-800/70">
          <div className="px-4 py-1.5 flex items-center justify-between gap-2 text-[11px] bg-slate-100/60 dark:bg-slate-900/40">
            <span className="text-slate-600 dark:text-slate-400">
              Monthly budget cap per region ($/mo)
            </span>
            <button
              type="button"
              onClick={onResetRegionalBudgets}
              className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 font-medium whitespace-nowrap shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              Reset Caps
            </button>
          </div>

          {summary.regionalBreakdown.length === 0 ? (
            <div className="px-4 py-4 text-xs text-slate-500 dark:text-slate-400 text-center">
              No active regions in blueprint.
            </div>
          ) : (
            summary.regionalBreakdown.map((reg) => {
              const barPct = Math.max(3, Math.min(100, reg.utilizationPct));
              const barFill = reg.exceeded
                ? '#ef4444'
                : reg.utilizationPct >= 80
                  ? '#f59e0b'
                  : '#10b981';

              return (
                <div
                  key={reg.region}
                  data-testid={`regional-budget-row-${reg.region}`}
                  className={`px-4 py-2 space-y-1.5 text-xs ${
                    reg.exceeded ? 'bg-red-500/10 dark:bg-red-950/40' : ''
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 font-mono">
                        <span
                          className={`font-semibold truncate ${
                            reg.exceeded
                              ? 'text-red-700 dark:text-red-300'
                              : 'text-slate-900 dark:text-slate-100'
                          }`}
                        >
                          {reg.region}
                        </span>
                        <span className="text-[11px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                          · {reg.nodeCount} {reg.nodeCount === 1 ? 'node' : 'nodes'}
                        </span>
                      </div>
                      <div
                        className={`text-[11px] font-mono tabular-nums ${
                          reg.exceeded
                            ? 'text-red-600 dark:text-red-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        Spend {formatUsd(reg.monthlyCostUsd)}/mo
                        {reg.exceeded
                          ? ` · +${formatUsd(reg.overageUsd)} over`
                          : ` · ${reg.utilizationPct}% used`}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0 font-mono tabular-nums">
                      <label
                        htmlFor={`budget-cap-${reg.region}`}
                        className="text-[11px] text-slate-500 dark:text-slate-400"
                      >
                        Cap $
                      </label>
                      <input
                        id={`budget-cap-${reg.region}`}
                        data-testid={`regional-budget-input-${reg.region}`}
                        aria-label={`Monthly budget limit for ${reg.region}`}
                        type="number"
                        min={0}
                        step={50}
                        value={reg.budgetLimitUsd}
                        onChange={(e) => {
                          const parsed = Number(e.target.value);
                          if (!Number.isNaN(parsed) && parsed >= 0) {
                            onUpdateRegionalBudget(reg.region, parsed);
                          }
                        }}
                        className={`w-20 px-1.5 py-1 rounded text-right text-xs border bg-white dark:bg-slate-950 ${
                          reg.exceeded
                            ? 'border-red-500 text-red-700 dark:text-red-300 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100'
                        }`}
                      />
                    </div>
                  </div>

                  <svg
                    aria-hidden="true"
                    viewBox="0 0 100 3"
                    preserveAspectRatio="none"
                    className="h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 block"
                  >
                    <rect x={0} y={0} width={barPct} height={3} fill={barFill} />
                  </svg>
                </div>
              );
            })
          )}
        </div>
      )}
    </section>
  );
};
