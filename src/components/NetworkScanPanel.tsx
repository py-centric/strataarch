import React, { useMemo, useState } from 'react';
import { CloudOAuthProvider } from '../types/architecture';
import {
  NetworkScanFinding,
  NetworkScanFindingKind,
  NetworkScanReport,
} from '../engine/networkScanEngine';
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  GitBranchPlus,
  Loader2,
  Plus,
  Radar,
  RefreshCw,
  ServerCrash,
  Sparkles,
  Unlink,
} from 'lucide-react';

interface NetworkScanPanelProps {
  report: NetworkScanReport | null;
  loading: boolean;
  error: string | null;
  connectedProviders: CloudOAuthProvider[];
  appliedFindingIds: string[];
  compact?: boolean;
  onRunScan: (providerFilter: CloudOAuthProvider | 'all') => void;
  onApplyFinding: (finding: NetworkScanFinding) => void;
  onApplyAllFindings: (findings: NetworkScanFinding[]) => void;
  onInspectInCanvas?: () => void;
}

type FindingFilter = 'all' | 'orphaned' | 'unlinked';

const KIND_LABELS: Record<NetworkScanFindingKind, string> = {
  'orphaned-cloud-resource': 'Orphaned Cloud Resource',
  'orphaned-blueprint-node': 'Isolated Blueprint Node',
  'unlinked-dependency': 'Unlinked Dependency',
};

export const NetworkScanPanel: React.FC<NetworkScanPanelProps> = ({
  report,
  loading,
  error,
  connectedProviders,
  appliedFindingIds,
  compact = false,
  onRunScan,
  onApplyFinding,
  onApplyAllFindings,
  onInspectInCanvas,
}) => {
  const [providerFilter, setProviderFilter] = useState<CloudOAuthProvider | 'all'>('all');
  const [kindFilter, setKindFilter] = useState<FindingFilter>('all');

  const appliedSet = useMemo(() => new Set(appliedFindingIds), [appliedFindingIds]);

  const filteredFindings = useMemo(() => {
    if (!report) return [];
    return report.findings.filter((f) => {
      if (kindFilter === 'orphaned') {
        return f.kind === 'orphaned-cloud-resource' || f.kind === 'orphaned-blueprint-node';
      }
      if (kindFilter === 'unlinked') {
        return f.kind === 'unlinked-dependency';
      }
      return true;
    });
  }, [report, kindFilter]);

  const pendingFindings = useMemo(
    () => (report ? report.findings.filter((f) => !appliedSet.has(f.id)) : []),
    [report, appliedSet],
  );

  return (
    <section
      data-testid="network-scan-panel"
      className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden ${
        compact ? 'border-0 rounded-none bg-transparent dark:bg-transparent' : ''
      }`}
    >
      {/* Header & Controls */}
      <div
        className={`${
          compact ? 'px-4 py-3.5' : 'px-6 py-5'
        } border-b border-slate-200 dark:border-slate-800 space-y-3`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <Radar className="w-4 h-4 text-sky-500 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Network Scan · Orphaned Resources &amp; Unlinked Dependencies
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              Crawls active AWS/Azure/GCP connections and blueprint network graphs to surface
              untracked cloud resources, isolated nodes, and missing cross-tier dependencies.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label htmlFor="network-scan-provider-select" className="sr-only">
              Cloud provider scan scope
            </label>
            <select
              id="network-scan-provider-select"
              data-testid="network-scan-provider-select"
              value={providerFilter}
              onChange={(e) => setProviderFilter(e.target.value as CloudOAuthProvider | 'all')}
              className="px-2.5 py-1.5 rounded-md bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              <option value="all">All Connected Clouds</option>
              <option value="aws">AWS Only</option>
              <option value="azure">Azure Only</option>
              <option value="gcp">GCP Only</option>
            </select>

            <button
              type="button"
              data-testid="run-network-scan-btn"
              disabled={loading}
              onClick={() => onRunScan(providerFilter)}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              {loading ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Scanning...</span>
                </>
              ) : (
                <>
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{report ? 'Re-Run Network Scan' : 'Run Network Scan'}</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Connected Cloud Provider Summary Line */}
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          <span>
            Active Cloud Connections:{' '}
            {connectedProviders.length > 0 ? (
              <strong className="text-emerald-600 dark:text-emerald-400">
                {connectedProviders.map((p) => p.toUpperCase()).join(', ')}
              </strong>
            ) : (
              <span>None connected (analyzing blueprint cloud topology)</span>
            )}
          </span>
          {report && (
            <span data-testid="network-scan-summary-counts">
              {report.orphanedResourceCount} orphaned · {report.unlinkedDependencyCount} unlinked ·{' '}
              {report.findings.length} suggestion{report.findings.length === 1 ? '' : 's'}
            </span>
          )}
        </div>
      </div>

      {/* Error State */}
      {error && (
        <div className="m-4 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300 flex items-start gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{error}</span>
        </div>
      )}

      {/* Initial Empty Prompt (before first scan) */}
      {!report && !loading && (
        <div className="p-6 text-center space-y-2.5">
          <Radar className="w-7 h-7 text-sky-500/80 mx-auto" />
          <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
            Ready to crawl cloud connections and network dependencies
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
            Click <strong>Run Network Scan</strong> to detect orphaned cloud resources, disconnected
            nodes, missing telemetry/WAF links, and cross-cloud interconnect gaps.
          </p>
        </div>
      )}

      {/* Scan Report Results */}
      {report && (
        <div className={`${compact ? 'p-4' : 'p-6'} space-y-4`}>
          {/* Crawl warnings (non-blocking info when OAuth session isn't connected yet) */}
          {report.warnings.length > 0 && (
            <div className="p-3 rounded-md bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 text-[11px] text-slate-600 dark:text-slate-400 space-y-1">
              {report.warnings.map((w, idx) => (
                <div key={idx}>{w}</div>
              ))}
            </div>
          )}

          {/* Filter Strip + Bulk Apply All */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div
              role="group"
              aria-label="Filter scan findings"
              className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              {(
                [
                  { id: 'all', label: `All (${report.findings.length})` },
                  { id: 'orphaned', label: `Orphaned (${report.orphanedResourceCount})` },
                  { id: 'unlinked', label: `Unlinked (${report.unlinkedDependencyCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  aria-pressed={kindFilter === tab.id}
                  onClick={() => setKindFilter(tab.id)}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    kindFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {pendingFindings.length > 0 && (
                <button
                  type="button"
                  data-testid="network-scan-apply-all-btn"
                  onClick={() => onApplyAllFindings(pendingFindings)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Apply All ({pendingFindings.length})</span>
                </button>
              )}

              {onInspectInCanvas && (
                <button
                  type="button"
                  onClick={onInspectInCanvas}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                >
                  <span>View Canvas</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Findings List */}
          {filteredFindings.length === 0 ? (
            <div className="p-6 rounded-lg border border-emerald-500/30 bg-emerald-500/5 text-center space-y-1.5">
              <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                No issues in this category
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                All scanned resources and network dependencies are linked cleanly in the blueprint.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              {filteredFindings.map((finding) => {
                const isApplied = appliedSet.has(finding.id);
                const isOrphaned = finding.kind !== 'unlinked-dependency';
                const severityColor =
                  finding.severity === 'high'
                    ? 'text-rose-600 dark:text-rose-400'
                    : finding.severity === 'medium'
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-sky-600 dark:text-sky-400';

                return (
                  <div
                    key={finding.id}
                    data-testid={`network-scan-finding-${finding.id}`}
                    className={`p-3.5 rounded-lg border transition-colors ${
                      isApplied
                        ? 'border-emerald-500/40 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60'
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono">
                          <span className={`font-semibold uppercase ${severityColor}`}>
                            {finding.severity}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-slate-600 dark:text-slate-400">
                            {isOrphaned ? (
                              <ServerCrash className="w-3 h-3" />
                            ) : (
                              <Unlink className="w-3 h-3" />
                            )}
                            {KIND_LABELS[finding.kind]}
                          </span>
                          <span aria-hidden="true" className="text-slate-400">
                            ·
                          </span>
                          <span className="uppercase text-slate-500 dark:text-slate-400">
                            {finding.provider}
                          </span>
                        </div>

                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {finding.title}
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                          {finding.detail}
                        </p>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          {finding.rationale}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {isApplied ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-xs font-medium whitespace-nowrap">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            <span>Added</span>
                          </span>
                        ) : (
                          <button
                            type="button"
                            data-testid={`apply-scan-finding-${finding.id}`}
                            onClick={() => onApplyFinding(finding)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                          >
                            {finding.action.type === 'add-node' ? (
                              <Plus className="w-3.5 h-3.5" />
                            ) : (
                              <GitBranchPlus className="w-3.5 h-3.5" />
                            )}
                            <span>{finding.suggestionLabel}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
};
