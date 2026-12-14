import React, { useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  ComplianceReport,
  PerformanceReport,
  WellArchitectedBullet,
  WellArchitectedPillar,
  WellArchitectedPillarEvaluation,
} from '../types/architecture';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  DollarSign,
  Play,
  RefreshCw,
  ServerCog,
  ShieldCheck,
  Wrench,
} from 'lucide-react';

interface WellArchitectedHealthViewProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  costSummary: BlueprintCostSummary;
  report: ArchitectureHealthScoreReport | null;
  loading: boolean;
  error: string | null;
  appliedBulletIds: string[];
  onRunAnalysis: () => void;
  onApplyBulletFix: (bullet: WellArchitectedBullet) => void;
  onInspectNodeInStudio: (nodeId: string) => void;
}

type PillarFilter = 'all' | WellArchitectedPillar;

function scoreToneClass(score: number): string {
  if (score >= 80) return 'text-emerald-600 dark:text-emerald-400';
  if (score >= 60) return 'text-amber-600 dark:text-amber-400';
  return 'text-rose-600 dark:text-rose-400';
}

function scoreBarFillClass(score: number): string {
  if (score >= 80) return 'bg-emerald-500';
  if (score >= 60) return 'bg-amber-500';
  return 'bg-rose-500';
}

function priorityLabelText(priority: 'critical' | 'high' | 'medium'): {
  label: string;
  className: string;
} {
  if (priority === 'critical') {
    return {
      label: 'Critical Priority',
      className: 'text-rose-600 dark:text-rose-400 font-semibold',
    };
  }
  if (priority === 'high') {
    return {
      label: 'High Priority',
      className: 'text-amber-600 dark:text-amber-400 font-semibold',
    };
  }
  return {
    label: 'Medium Priority',
    className: 'text-sky-600 dark:text-sky-400 font-medium',
  };
}

export const WellArchitectedHealthView: React.FC<WellArchitectedHealthViewProps> = ({
  blueprint,
  perfReport,
  complianceReport,
  costSummary,
  report,
  loading,
  error,
  appliedBulletIds,
  onRunAnalysis,
  onApplyBulletFix,
  onInspectNodeInStudio,
}) => {
  const [pillarFilter, setPillarFilter] = useState<PillarFilter>('all');

  const nodeNamesById = useMemo(
    () => new Map(blueprint.nodes.map((n) => [n.id, n.name])),
    [blueprint.nodes],
  );

  const visiblePillars = useMemo((): Array<{
    evalData: WellArchitectedPillarEvaluation;
    icon: React.ReactNode;
  }> => {
    if (!report) return [];
    const all: Array<{
      evalData: WellArchitectedPillarEvaluation;
      icon: React.ReactNode;
    }> = [
      {
        evalData: report.pillars.security,
        icon: <ShieldCheck className="w-4 h-4 text-sky-500 shrink-0" />,
      },
      {
        evalData: report.pillars.reliability,
        icon: <ServerCog className="w-4 h-4 text-emerald-500 shrink-0" />,
      },
      {
        evalData: report.pillars.costOptimization,
        icon: <DollarSign className="w-4 h-4 text-amber-500 shrink-0" />,
      },
    ];
    if (pillarFilter === 'all') return all;
    return all.filter((item) => item.evalData.pillar === pillarFilter);
  }, [pillarFilter, report]);

  const isStaleBlueprint = Boolean(report && report.blueprintId !== blueprint.id);

  return (
    <div
      data-testid="health-score-view"
      className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 space-y-6"
    >
      {/* Header & Blueprint Telemetry Audit Bar */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              Architecture Health Score · Well-Architected Review
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Evaluates <strong>{blueprint.name}</strong> against cloud industry Well-Architected
              Framework standards using server-side LLM analysis across Security, Reliability, and
              Cost Optimization.
            </p>
          </div>

          <button
            type="button"
            data-testid="run-health-analysis-btn"
            disabled={loading}
            onClick={onRunAnalysis}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {loading ? (
              <>
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                <span>Analyzing Well-Architected Pillars...</span>
              </>
            ) : (
              <>
                <Play className="w-3.5 h-3.5" />
                <span>{report ? 'Re-Analyze Architecture Health' : 'Analyze Architecture Health'}</span>
              </>
            )}
          </button>
        </div>

        {/* Live Deterministic Audit Inputs Strip */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-5 gap-4 text-xs">
          <div>
            <div className="text-slate-500 dark:text-slate-400">Active Topology</div>
            <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {blueprint.nodes.length} nodes · {blueprint.edges.length} links
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Critical Path P99</div>
            <div
              className={`mt-0.5 font-mono tabular-nums font-semibold ${
                perfReport.bottleneckCount > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {perfReport.endToEndP99Ms}ms @ {perfReport.targetRps.toLocaleString()} RPS
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Availability Estimate</div>
            <div className="mt-0.5 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
              {perfReport.availabilityPct}% SLA
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Projected Monthly Spend</div>
            <div
              className={`mt-0.5 font-mono tabular-nums font-semibold ${
                costSummary.budgetAlerts.length > 0
                  ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-900 dark:text-slate-100'
              }`}
            >
              {formatUsd(costSummary.totalMonthlyCostUsd)}/mo
              {costSummary.budgetAlerts.length > 0
                ? ` · ${costSummary.budgetAlerts.length} over cap`
                : ''}
            </div>
          </div>
          <div>
            <div className="text-slate-500 dark:text-slate-400">Static Policy Baseline</div>
            <div
              className={`mt-0.5 font-mono tabular-nums font-semibold ${
                complianceReport.violations.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {complianceReport.scorePct}/100 · {complianceReport.violations.length} flag
              {complianceReport.violations.length === 1 ? '' : 's'}
            </div>
          </div>
        </div>
      </section>

      {/* Error State */}
      {error && (
        <section
          role="alert"
          data-testid="health-score-error"
          className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-rose-700 dark:text-rose-300"
        >
          <div className="flex items-start gap-2.5 max-w-3xl">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div className="space-y-0.5">
              <div className="font-semibold">Well-Architected LLM Analysis Failed</div>
              <div>{error}</div>
            </div>
          </div>
          <button
            type="button"
            onClick={onRunAnalysis}
            disabled={loading}
            className="px-3 py-1.5 rounded bg-rose-600 hover:bg-rose-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
          >
            Retry Analysis
          </button>
        </section>
      )}

      {/* Loading Skeleton State */}
      {loading && (
        <section
          data-testid="health-score-loading"
          className="grid grid-cols-1 lg:grid-cols-3 gap-6"
          aria-busy="true"
        >
          {['Security Pillar', 'Reliability Pillar', 'Cost Optimization Pillar'].map((title) => (
            <div
              key={title}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4 animate-pulse"
            >
              <div className="flex items-center justify-between">
                <div className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {title}
                </div>
                <div className="h-5 w-14 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="h-2 w-full rounded bg-slate-200 dark:bg-slate-800" />
              <div className="space-y-2 pt-2">
                <div className="h-4 w-3/4 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-5/6 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
              <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-full rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Empty / Ready State prior to running LLM Evaluation */}
      {!loading && !report && (
        <section
          data-testid="health-score-empty"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-8"
        >
          <div className="max-w-2xl space-y-4">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Ready to Audit {blueprint.name}
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Click <strong>Analyze Architecture Health</strong> above to send a structured audit
              digest of all {blueprint.nodes.length} components, {blueprint.edges.length} network
              links, M/M/c queueing utilization metrics, compliance rule violations, and regional
              budget thresholds for Well-Architected Framework evaluation.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-2 text-xs text-slate-600 dark:text-slate-400">
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  01. Security Pillar
                </div>
                <p>
                  Audits staging/production isolation, ingress-to-database tier boundaries, and
                  encrypted transport protocols.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  02. Reliability Pillar
                </div>
                <p>
                  Identifies single-replica failure points, saturation bottlenecks, and cross-cloud
                  failover gaps.
                </p>
              </div>
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  03. Cost Optimization
                </div>
                <p>
                  Flags idle replica over-provisioning, regional budget cap overages, and managed
                  runtime savings.
                </p>
              </div>
            </div>
          </div>
        </section>
      )}

      {/* Populated Well-Architected Report */}
      {!loading && report && (
        <div data-testid="health-score-report" className="space-y-6">
          {/* Executive Score Summary & Pillar Filter Bar */}
          <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-baseline gap-4">
                <div
                  data-testid="overall-health-score-value"
                  className={`text-4xl font-bold font-mono tabular-nums ${scoreToneClass(
                    report.overallScore,
                  )}`}
                >
                  {report.overallScore}
                  <span className="text-base font-normal text-slate-400 dark:text-slate-500">
                    /100
                  </span>
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    {report.postureLabel}
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                    {report.blueprintName} · Evaluated{' '}
                    {new Date(report.evaluatedAt).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    })}
                    {isStaleBlueprint ? ' · Blueprint switched since last run' : ''}
                  </div>
                </div>
              </div>

              {/* Interactive Pillar Filter Segmented Control */}
              <div
                role="group"
                aria-label="Filter Well-Architected Pillars"
                className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
              >
                {(
                  [
                    { id: 'all', label: 'All Pillars' },
                    { id: 'security', label: `Security (${report.pillars.security.score})` },
                    {
                      id: 'reliability',
                      label: `Reliability (${report.pillars.reliability.score})`,
                    },
                    {
                      id: 'cost-optimization',
                      label: `Cost (${report.pillars.costOptimization.score})`,
                    },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPillarFilter(tab.id)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                      pillarFilter === tab.id
                        ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
              {report.executiveSummary}
            </p>
          </section>

          {/* 3-Column Well-Architected Pillars */}
          <section
            className={`grid grid-cols-1 ${
              visiblePillars.length === 1 ? 'lg:grid-cols-1' : 'lg:grid-cols-3'
            } gap-6 items-start`}
          >
            {visiblePillars.map(({ evalData, icon }) => (
              <div
                key={evalData.pillar}
                data-testid={`pillar-panel-${evalData.pillar}`}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800"
              >
                <div className="p-5 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      {icon}
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {evalData.label}
                      </h2>
                    </div>
                    <span
                      className={`text-lg font-bold font-mono tabular-nums ${scoreToneClass(
                        evalData.score,
                      )}`}
                    >
                      {evalData.score}/100
                    </span>
                  </div>

                  <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full ${scoreBarFillClass(evalData.score)} transition-opacity`}
                      style={{ width: `${evalData.score}%` }}
                    />
                  </div>

                  <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                    {evalData.summary}
                  </p>
                </div>

                {/* Actionable Bullet Points */}
                <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                  {evalData.bullets.length === 0 ? (
                    <li className="p-5 text-xs text-slate-500 dark:text-slate-400">
                      No critical findings reported for this pillar.
                    </li>
                  ) : (
                    evalData.bullets.map((bullet) => {
                      const prio = priorityLabelText(bullet.priority);
                      const isApplied = appliedBulletIds.includes(bullet.id);
                      return (
                        <li key={bullet.id} className="p-5 space-y-2.5 text-xs">
                          <div className="flex items-center justify-between gap-2">
                            <span className={prio.className}>{prio.label}</span>
                            <span className="text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate max-w-[200px]">
                              {bullet.estimatedImpact}
                            </span>
                          </div>

                          <div className="font-semibold text-slate-900 dark:text-slate-100">
                            {bullet.title}
                          </div>

                          <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                            {bullet.recommendation}
                          </p>

                          {(bullet.affectedNodeIds.length > 0 || bullet.patch) && (
                            <div className="pt-1 flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                                {bullet.affectedNodeIds.map((nodeId, idx) => (
                                  <React.Fragment key={nodeId}>
                                    {idx > 0 && <span aria-hidden="true">·</span>}
                                    <button
                                      type="button"
                                      onClick={() => onInspectNodeInStudio(nodeId)}
                                      className="inline-flex items-center gap-0.5 font-mono text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap shrink-0"
                                    >
                                      <span>{nodeNamesById.get(nodeId) ?? nodeId}</span>
                                      <ArrowUpRight className="w-3 h-3" />
                                    </button>
                                  </React.Fragment>
                                ))}
                              </div>

                              {bullet.patch && (
                                <div>
                                  {isApplied ? (
                                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium whitespace-nowrap shrink-0">
                                      <CheckCircle2 className="w-3.5 h-3.5" />
                                      <span>Applied</span>
                                    </span>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() => onApplyBulletFix(bullet)}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:opacity-90 font-medium transition-opacity whitespace-nowrap shrink-0"
                                    >
                                      <Wrench className="w-3 h-3" />
                                      <span>Apply Fix</span>
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          )}
                        </li>
                      );
                    })
                  )}
                </ul>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
};
