import React, { useEffect, useState } from 'react';
import {
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  ComplianceViolation,
  DeploymentEnvironment,
  EnvironmentStage,
  LanguageRuntime,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { resolveNodeEnvironmentStage } from '../engine/complianceEngine';
import {
  formatTimelineTimestamp,
  resolveNodeTimestamps,
} from '../engine/deploymentTimeline';
import {
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  generateTerraformMultiCloudHcl,
  parseCodeIntoBlueprint,
} from '../engine/diagramsSync';
import { RefreshCw, Copy, Check, RotateCcw, Zap, Plus, Tag, X } from 'lucide-react';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import { AutoScalingSimulationReport } from '../engine/autoScaler';
import { NodeDiffEntry } from '../engine/blueprintDiff';
import {
  getSortedMetadataEntries,
  removeNodeMetadataTag,
  upsertNodeMetadataTag,
} from '../engine/nodeMetadata';
import { CostSummaryPanel } from './CostSummaryPanel';
import { ComplianceFindingsPanel } from './ComplianceFindingsPanel';

export type RightPanelTab =
  | 'inspector'
  | 'compliance'
  | 'python-diagrams'
  | 'graphviz-dot'
  | 'terraform';

interface NodeAndCodePanelProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  costSummary: BlueprintCostSummary;
  autoScaleReport: AutoScalingSimulationReport;
  onApplyNodeAutoScale: (nodeId: string) => void;
  selectedNodeDiff: NodeDiffEntry | null;
  onRestoreRemovedNode?: (node: ArchNode) => void;
  regionalBudgets: Record<string, number>;
  onUpdateRegionalBudget: (region: string, nextLimitUsd: number) => void;
  onResetRegionalBudgets: () => void;
  selectedNodeId: string | null;
  activeTab: RightPanelTab;
  onChangeTab: (tab: RightPanelTab) => void;
  onSelectNode: (nodeId: string) => void;
  onUpdateNode: (nodeId: string, patch: Partial<ArchNode>, fieldKey?: string) => void;
  onRemediateViolation: (violation: ComplianceViolation) => void;
  onSyncFromCode: (nextBlueprint: ArchitectureBlueprint, summaryMsg: string) => void;
}

export const NodeAndCodePanel: React.FC<NodeAndCodePanelProps> = ({
  blueprint,
  perfReport,
  complianceReport,
  costSummary,
  autoScaleReport,
  onApplyNodeAutoScale,
  selectedNodeDiff,
  onRestoreRemovedNode,
  regionalBudgets,
  onUpdateRegionalBudget,
  onResetRegionalBudgets,
  selectedNodeId,
  activeTab,
  onChangeTab,
  onSelectNode,
  onUpdateNode,
  onRemediateViolation,
  onSyncFromCode,
}) => {
  const [codeDraft, setCodeDraft] = useState<string>('');
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState<boolean>(false);
  const [tagKeyDraft, setTagKeyDraft] = useState<string>('');
  const [tagValueDraft, setTagValueDraft] = useState<string>('');
  const [tagError, setTagError] = useState<string | null>(null);

  useEffect(() => {
    setTagError(null);
  }, [selectedNodeId]);

  const selectedNode = blueprint.nodes.find((n) => n.id === selectedNodeId) ?? null;
  const selectedMetric = perfReport.nodeMetrics.find((m) => m.nodeId === selectedNodeId) ?? null;
  const selectedAutoScale = selectedNodeId
    ? autoScaleReport.recommendationsByNodeId[selectedNodeId] ?? null
    : null;
  const selectedViolations = selectedNodeId
    ? complianceReport.violationsByNodeId[selectedNodeId] ?? []
    : [];
  const selectedBudgetAlert = selectedNodeId
    ? costSummary.alertsByNodeId[selectedNodeId] ?? null
    : null;

  useEffect(() => {
    if (activeTab === 'python-diagrams') {
      setCodeDraft(generatePythonDiagramsCode(blueprint));
    } else if (activeTab === 'graphviz-dot') {
      setCodeDraft(generateGraphvizDotCode(blueprint));
    } else if (activeTab === 'terraform') {
      setCodeDraft(generateTerraformMultiCloudHcl(blueprint));
    }
  }, [blueprint, activeTab]);

  const handleApplyCodeSync = () => {
    if (activeTab !== 'python-diagrams' && activeTab !== 'graphviz-dot') return;
    const res = parseCodeIntoBlueprint(codeDraft, activeTab, blueprint);
    if (res.parsedNodes > 0) {
      onSyncFromCode(
        res.blueprint,
        `Synced ${res.parsedNodes} nodes & ${res.parsedEdges} edges from ${
          activeTab === 'python-diagrams' ? 'Python Diagrams' : 'Graphviz DOT'
        }`,
      );
      setSyncNotice(`Synced ${res.parsedNodes} nodes · ${res.parsedEdges} links`);
      setTimeout(() => setSyncNotice(null), 3500);
    } else {
      setSyncNotice('No valid node declarations detected in code buffer.');
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(codeDraft);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const handleAddMetadataTag = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedNode) return;
    const res = upsertNodeMetadataTag(selectedNode.metadataTags, tagKeyDraft, tagValueDraft);
    if (res.error) {
      setTagError(res.error);
      return;
    }
    onUpdateNode(selectedNode.id, { metadataTags: res.tags }, 'metadataTags');
    setTagKeyDraft('');
    setTagValueDraft('');
    setTagError(null);
  };

  const handleRemoveMetadataTag = (key: string) => {
    if (!selectedNode) return;
    const nextTags = removeNodeMetadataTag(selectedNode.metadataTags, key);
    onUpdateNode(selectedNode.id, { metadataTags: nextTags }, 'metadataTags');
    setTagError(null);
  };

  return (
    <aside className="w-full lg:w-[336px] xl:w-[348px] shrink-0 border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col h-full overflow-hidden">
      {/* Segmented Interactive Control Tabs */}
      <div className="flex items-center gap-1 p-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60">
        {(
          [
            { id: 'inspector', label: 'Node' },
            {
              id: 'compliance',
              label:
                complianceReport.violations.length > 0
                  ? `Policy (${complianceReport.violations.length})`
                  : 'Policy',
            },
            { id: 'python-diagrams', label: 'Diagrams' },
            { id: 'graphviz-dot', label: 'DOT' },
            { id: 'terraform', label: 'HCL' },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => onChangeTab(item.id)}
            className={`flex-1 px-1.5 py-1.5 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs border border-slate-200 dark:border-slate-700'
                : item.id === 'compliance' && complianceReport.violations.length > 0
                  ? 'text-rose-600 dark:text-rose-400 hover:text-rose-700 dark:hover:text-rose-300'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {activeTab === 'compliance' ? (
        <ComplianceFindingsPanel
          blueprint={blueprint}
          complianceReport={complianceReport}
          selectedNodeId={selectedNodeId}
          onSelectNode={onSelectNode}
          onRemediateViolation={onRemediateViolation}
        />
      ) : activeTab === 'inspector' ? (
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {selectedNode ? (
            <>
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                  {PROVIDER_META[selectedNode.provider].label} · Tier {selectedNode.tier} ·{' '}
                  {resolveNodeEnvironmentStage(selectedNode)}
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                  {selectedNode.name}
                </h3>
              </div>

              {selectedNodeDiff && selectedNodeDiff.status !== 'unchanged' && (
                <div
                  data-testid="inspector-node-diff"
                  className={`p-2.5 rounded border text-xs space-y-1.5 ${
                    selectedNodeDiff.status === 'added'
                      ? 'border-emerald-500/50 bg-emerald-500/10 dark:bg-emerald-950/40'
                      : 'border-amber-500/50 bg-amber-500/10 dark:bg-amber-950/40'
                  }`}
                >
                  <div
                    className={`font-semibold font-mono tabular-nums ${
                      selectedNodeDiff.status === 'added'
                        ? 'text-emerald-700 dark:text-emerald-300'
                        : 'text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    {selectedNodeDiff.status === 'added'
                      ? '+ ADDED IN CURRENT VERSION'
                      : `~ MODIFIED (${selectedNodeDiff.changes.length} field${
                          selectedNodeDiff.changes.length === 1 ? '' : 's'
                        })`}
                  </div>
                  {selectedNodeDiff.status === 'added' ? (
                    <p className="text-[11px] text-emerald-800/90 dark:text-emerald-200/90 font-mono tabular-nums">
                      New component ({selectedNode.replicas}x in {selectedNode.region} · +
                      {formatUsd(selectedNodeDiff.monthlyCostDeltaUsd)}/mo)
                    </p>
                  ) : (
                    <div className="space-y-0.5 font-mono tabular-nums text-[11px]">
                      {selectedNodeDiff.changes.map((chg) => (
                        <div
                          key={chg.field}
                          className="flex items-center justify-between gap-2 text-slate-700 dark:text-slate-200"
                        >
                          <span className="text-slate-500 dark:text-slate-400">{chg.label}</span>
                          <span className="truncate">
                            <span className="line-through text-slate-400 dark:text-slate-500">
                              {chg.before}
                            </span>{' '}
                            → <span className="font-semibold">{chg.after}</span>
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {selectedViolations.length > 0 && (
                <div className="p-2.5 rounded border border-rose-500/40 bg-rose-500/5 text-xs space-y-1">
                  <div className="font-semibold text-rose-600 dark:text-rose-400 font-mono">
                    {selectedViolations[0].ruleCode} · Policy Flagged
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {selectedViolations[0].title}
                  </p>
                  <button
                    type="button"
                    onClick={() => onRemediateViolation(selectedViolations[0])}
                    className="mt-1 text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline"
                  >
                    Auto-Remediate Violation →
                  </button>
                </div>
              )}

              {selectedBudgetAlert && (
                <div
                  data-testid="inspector-budget-alert"
                  className="p-2.5 rounded border border-red-500/50 bg-red-500/10 dark:bg-red-950/45 text-xs space-y-1"
                >
                  <div className="font-semibold text-red-700 dark:text-red-300 font-mono tabular-nums">
                    BUDGET · {selectedBudgetAlert.region} Over Cap
                  </div>
                  <p className="text-[11px] text-red-700/90 dark:text-red-200/90 font-mono tabular-nums leading-snug">
                    Region spend {formatUsd(selectedBudgetAlert.monthlyCostUsd)}/mo exceeds{' '}
                    {formatUsd(selectedBudgetAlert.budgetLimitUsd)}/mo limit (+
                    {formatUsd(selectedBudgetAlert.overageUsd)}).
                  </p>
                </div>
              )}

              <div className="space-y-3 text-xs">
                <div>
                  <label
                    htmlFor="node-name-input"
                    className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                  >
                    Component Name
                  </label>
                  <input
                    id="node-name-input"
                    type="text"
                    value={selectedNode.name}
                    onChange={(e) => onUpdateNode(selectedNode.id, { name: e.target.value }, 'name')}
                    className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="node-provider-select"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Deployment Target
                    </label>
                    <select
                      id="node-provider-select"
                      value={selectedNode.provider}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, {
                          provider: e.target.value as DeploymentEnvironment,
                          region: PROVIDER_META[e.target.value as DeploymentEnvironment].defaultRegion,
                        })
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="aws">AWS Cloud</option>
                      <option value="azure">Azure Cloud</option>
                      <option value="gcp">Google Cloud</option>
                      <option value="on-prem">On-Premises</option>
                      <option value="hybrid">Hybrid Mesh</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="node-runtime-select"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Software Runtime
                    </label>
                    <select
                      id="node-runtime-select"
                      value={selectedNode.runtime}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { runtime: e.target.value as LanguageRuntime })
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="rust">Rust (Tokio/Axum)</option>
                      <option value="go">Go (Chi/gRPC)</option>
                      <option value="python">Python (FastAPI)</option>
                      <option value="typescript">TypeScript (Node/React)</option>
                      <option value="javascript">JavaScript (ESM/Node)</option>
                      <option value="html">HTML5 (Web Shell)</option>
                      <option value="css">CSS (Design System)</option>
                      <option value="cpp">C / C++ (Native Engine)</option>
                      <option value="lean4">Lean4 (Formal Verifier)</option>
                      <option value="java">Java (Spring/JVM)</option>
                      <option value="kotlin">Kotlin (JVM/Ktor)</option>
                      <option value="csharp">C# (.NET Core)</option>
                      <option value="ruby">Ruby (Rails/Rack)</option>
                      <option value="php">PHP (Laravel/Symfony)</option>
                      <option value="sql">SQL (Relational DDL)</option>
                      <option value="managed">Managed Service</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="node-stage-select"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Environment Stage
                    </label>
                    <select
                      id="node-stage-select"
                      value={resolveNodeEnvironmentStage(selectedNode)}
                      onChange={(e) =>
                        onUpdateNode(
                          selectedNode.id,
                          { environmentStage: e.target.value as EnvironmentStage },
                          'environmentStage',
                        )
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="production">Production</option>
                      <option value="staging">Staging</option>
                      <option value="development">Development</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="node-tier-select"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Architectural Tier
                    </label>
                    <select
                      id="node-tier-select"
                      value={selectedNode.tier}
                      onChange={(e) =>
                        onUpdateNode(
                          selectedNode.id,
                          { tier: Number(e.target.value) as 0 | 1 | 2 | 3 },
                          'tier',
                        )
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value={0}>Tier 0 · Ingress</option>
                      <option value={1}>Tier 1 · Compute</option>
                      <option value={2}>Tier 2 · Messaging</option>
                      <option value={3}>Tier 3 · Data</option>
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="node-replicas-input"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Replicas ({selectedNode.replicas})
                    </label>
                    <input
                      id="node-replicas-input"
                      type="range"
                      min={1}
                      max={16}
                      value={selectedNode.replicas}
                      onChange={(e) =>
                        onUpdateNode(
                          selectedNode.id,
                          { replicas: Number(e.target.value) },
                          'replicas',
                        )
                      }
                      className="w-full accent-sky-500"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="node-unit-cost-input"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Cost / Replica ($/mo)
                    </label>
                    <input
                      id="node-unit-cost-input"
                      type="number"
                      min={0}
                      step={5}
                      value={selectedNode.monthlyCostPerReplica}
                      onChange={(e) => {
                        const parsed = Number(e.target.value);
                        if (!Number.isNaN(parsed) && parsed >= 0) {
                          onUpdateNode(
                            selectedNode.id,
                            { monthlyCostPerReplica: parsed },
                            'monthlyCostPerReplica',
                          );
                        }
                      }}
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="node-region-input"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium"
                    >
                      Region / Zone
                    </label>
                    <input
                      id="node-region-input"
                      type="text"
                      value={selectedNode.region}
                      onChange={(e) =>
                        onUpdateNode(selectedNode.id, { region: e.target.value }, 'region')
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="node-libs-input"
                      className="block text-slate-600 dark:text-slate-400 mb-1 font-medium truncate"
                    >
                      Libraries & SDKs
                    </label>
                    <input
                      id="node-libs-input"
                      type="text"
                      value={selectedNode.libraries.join(', ')}
                      onChange={(e) =>
                        onUpdateNode(
                          selectedNode.id,
                          {
                            libraries: e.target.value
                              .split(',')
                              .map((s) => s.trim())
                              .filter(Boolean),
                          },
                          'libraries',
                        )
                      }
                      className="w-full px-2 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px]"
                    />
                  </div>
                </div>
              </div>

              {/* Custom Key-Value Metadata Tags (Flows into Archify Docs, Terraform HCL, CSV & Cost Reports) */}
              {(() => {
                const tagEntries = getSortedMetadataEntries(selectedNode.metadataTags);
                return (
                  <div
                    data-testid="inspector-metadata-tags"
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900 dark:text-slate-100">
                        <Tag className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                        <span>Custom Metadata Tags</span>
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {tagEntries.length} attached
                      </span>
                    </div>

                    <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      Included in exported Archify docs, Terraform HCL, CSV inventory, and cost reports.
                    </p>

                    {tagEntries.length > 0 && (
                      <div
                        data-testid="metadata-tag-list"
                        className="space-y-1"
                      >
                        {tagEntries.map((entry) => (
                          <div
                            key={entry.key}
                            data-testid={`metadata-tag-row-${entry.key}`}
                            className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-[11px]"
                          >
                            <div className="min-w-0 truncate">
                              <span className="font-semibold text-sky-700 dark:text-sky-400">
                                {entry.key}
                              </span>
                              <span className="text-slate-400 dark:text-slate-500 mx-1">=</span>
                              <span className="text-slate-800 dark:text-slate-200">
                                {entry.value}
                              </span>
                            </div>
                            <button
                              type="button"
                              aria-label={`Remove metadata tag ${entry.key}`}
                              data-testid={`metadata-tag-remove-${entry.key}`}
                              onClick={() => handleRemoveMetadataTag(entry.key)}
                              className="p-0.5 rounded text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    <form onSubmit={handleAddMetadataTag} className="space-y-1.5">
                      <div className="grid grid-cols-2 gap-1.5">
                        <input
                          type="text"
                          aria-label="Metadata tag key"
                          data-testid="metadata-tag-key-input"
                          placeholder="Key (e.g. cost-center)"
                          value={tagKeyDraft}
                          onChange={(e) => {
                            setTagKeyDraft(e.target.value);
                            if (tagError) setTagError(null);
                          }}
                          className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                        <input
                          type="text"
                          aria-label="Metadata tag value"
                          data-testid="metadata-tag-value-input"
                          placeholder="Value (e.g. FIN-402)"
                          value={tagValueDraft}
                          onChange={(e) => {
                            setTagValueDraft(e.target.value);
                            if (tagError) setTagError(null);
                          }}
                          className="w-full px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px] focus:outline-none focus:ring-1 focus:ring-sky-500"
                        />
                      </div>

                      {tagError && (
                        <div className="text-[11px] text-rose-600 dark:text-rose-400">
                          {tagError}
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-1.5">
                        <div className="flex items-center gap-1 overflow-x-auto">
                          {(['cost-center', 'owner', 'billing-code'] as const).map((presetKey) => (
                            <button
                              key={presetKey}
                              type="button"
                              onClick={() => {
                                setTagKeyDraft(presetKey);
                                setTagError(null);
                              }}
                              className="px-1.5 py-0.5 rounded border border-slate-200 dark:border-slate-800 bg-slate-100/80 dark:bg-slate-800/70 hover:bg-slate-200 dark:hover:bg-slate-700 font-mono text-[10px] text-slate-600 dark:text-slate-300 whitespace-nowrap shrink-0 transition-colors"
                            >
                              +{presetKey}
                            </button>
                          ))}
                        </div>

                        <button
                          type="submit"
                          data-testid="metadata-tag-add-btn"
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                        >
                          <Plus className="w-3 h-3" />
                          <span>Add Tag</span>
                        </button>
                      </div>
                    </form>
                  </div>
                );
              })()}

              {selectedMetric && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Real-Time Queueing Telemetry
                  </div>
                  <div className="grid grid-cols-2 gap-y-2 gap-x-4 font-mono tabular-nums">
                    <div>
                      <span className="text-slate-500 block text-[11px]">Arrival / Cap</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {selectedMetric.incomingRps} / {selectedMetric.capacityRps} RPS
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Utilization</span>
                      <span
                        className={
                          selectedMetric.status === 'bottleneck'
                            ? 'text-red-500 font-semibold'
                            : 'text-slate-900 dark:text-slate-100'
                        }
                      >
                        {Math.round(selectedMetric.utilization * 100)}% ({selectedMetric.status})
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Latency P50 / P99</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {selectedMetric.p50Ms}ms / {selectedMetric.p99Ms}ms
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block text-[11px]">Est. Monthly Cost</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        ${selectedMetric.monthlyCostUsd}/mo
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {selectedAutoScale && (
                <div
                  data-testid="inspector-autoscaling-policy"
                  className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-slate-900 dark:text-slate-100">
                      Suggested Auto-Scaling Policy
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-sky-600 dark:text-sky-400">
                      {selectedAutoScale.policy.policyKind}
                    </span>
                  </div>

                  <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                    Metric: {selectedAutoScale.policy.metricName}
                  </div>

                  <div className="grid grid-cols-2 gap-y-2 gap-x-3 font-mono tabular-nums text-[11px]">
                    <div>
                      <span className="text-slate-500 block">Bounds / Target</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        Min {selectedAutoScale.policy.minReplicas} · Max{' '}
                        {selectedAutoScale.policy.maxReplicas} ·{' '}
                        {selectedAutoScale.policy.targetUtilizationPct}%
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">
                        At {autoScaleReport.targetRps.toLocaleString()} RPS
                      </span>
                      <span
                        className={
                          selectedAutoScale.direction === 'scale-out'
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : selectedAutoScale.direction === 'scale-in'
                              ? 'text-sky-600 dark:text-sky-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400'
                        }
                      >
                        {selectedAutoScale.currentReplicas}x →{' '}
                        {selectedAutoScale.recommendedReplicas}x (
                        {selectedAutoScale.projectedUtilizationPct}%)
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">RPS/pod Triggers</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        &gt;{selectedAutoScale.policy.scaleOutRpsPerReplica} / &lt;
                        {selectedAutoScale.policy.scaleInRpsPerReplica}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block">Cooldown Out / In</span>
                      <span className="text-slate-900 dark:text-slate-100">
                        {selectedAutoScale.policy.scaleOutCooldownSec}s /{' '}
                        {selectedAutoScale.policy.scaleInCooldownSec}s
                      </span>
                    </div>
                  </div>

                  {selectedAutoScale.replicaDelta !== 0 && (
                    <button
                      type="button"
                      data-testid="inspector-apply-autoscale-btn"
                      onClick={() => onApplyNodeAutoScale(selectedNode.id)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      <Zap className="w-3.5 h-3.5" />
                      <span>
                        {selectedAutoScale.replicaDelta > 0 ? 'Scale Out' : 'Scale In'} to{' '}
                        {selectedAutoScale.recommendedReplicas}x (
                        {selectedAutoScale.replicaDelta > 0
                          ? `+${selectedAutoScale.replicaDelta}`
                          : selectedAutoScale.replicaDelta}
                        )
                      </span>
                    </button>
                  )}
                </div>
              )}

              {(() => {
                const nodeIdx = blueprint.nodes.findIndex((n) => n.id === selectedNode.id);
                const ts = resolveNodeTimestamps(selectedNode, Math.max(0, nodeIdx));
                return (
                  <div
                    data-testid="inspector-node-timestamps"
                    className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="font-semibold text-slate-900 dark:text-slate-100">
                      Deployment Lifecycle Metadata
                    </div>
                    <div className="space-y-1 font-mono tabular-nums text-[11px]">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">created_at</span>
                        <span className="text-slate-800 dark:text-slate-200">
                          {formatTimelineTimestamp(ts.createdAtIso)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">last_updated</span>
                        <span className="text-amber-600 dark:text-amber-400">
                          {formatTimelineTimestamp(ts.lastUpdatedIso)}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })()}
            </>
          ) : selectedNodeDiff && selectedNodeDiff.status === 'removed' ? (
            <div data-testid="inspector-node-diff" className="space-y-4 text-xs">
              <div>
                <div className="text-xs text-red-600 dark:text-red-400 font-mono font-semibold">
                  - REMOVED FROM CURRENT BLUEPRINT
                </div>
                <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100 mt-0.5 line-through decoration-red-500/70">
                  {selectedNodeDiff.renderNode.name}
                </h3>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono mt-1">
                  {PROVIDER_META[selectedNodeDiff.renderNode.provider].label} · Tier{' '}
                  {selectedNodeDiff.renderNode.tier} · {selectedNodeDiff.renderNode.region}
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-1.5 font-mono tabular-nums text-[11px]">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Baseline Replicas</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    {selectedNodeDiff.renderNode.replicas}x
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Baseline Runtime</span>
                  <span className="text-slate-900 dark:text-slate-100">
                    {selectedNodeDiff.renderNode.runtime}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500">Monthly Savings</span>
                  <span className="text-emerald-600 dark:text-emerald-400">
                    {formatUsd(selectedNodeDiff.monthlyCostDeltaUsd)}/mo
                  </span>
                </div>
              </div>

              {onRestoreRemovedNode && (
                <button
                  type="button"
                  data-testid="inspector-restore-removed-btn"
                  onClick={() => onRestoreRemovedNode(selectedNodeDiff.renderNode)}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Restore Component to Blueprint</span>
                </button>
              )}
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400 space-y-2">
              <p className="font-medium text-slate-800 dark:text-slate-200">
                No Component Selected
              </p>
              <p>
                Click any node on the 2D diagram or 3D spatial view to edit its cloud provider, Rust/Go/Python libraries, or replica scaling.
              </p>
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          <div className="flex items-center justify-between px-3 py-2 border-b border-slate-200 dark:border-slate-800 text-xs">
            <span className="text-slate-500 dark:text-slate-400 truncate">
              {activeTab === 'python-diagrams'
                ? 'mingrammer/diagrams (Bi-directional)'
                : activeTab === 'graphviz-dot'
                  ? 'Graphviz DOT (Bi-directional)'
                  : 'Multi-Cloud Terraform HCL'}
            </span>
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700 whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              {(activeTab === 'python-diagrams' || activeTab === 'graphviz-dot') && (
                <button
                  type="button"
                  onClick={handleApplyCodeSync}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <RefreshCw className="w-3 h-3" />
                  Sync to Graph
                </button>
              )}
            </div>
          </div>

          {syncNotice && (
            <div className="px-3 py-1.5 bg-sky-500/10 border-b border-sky-500/20 text-sky-600 dark:text-sky-300 text-xs font-mono">
              {syncNotice}
            </div>
          )}

          <label htmlFor="code-sync-editor" className="sr-only">
            Architecture Code Definition
          </label>
          <textarea
            id="code-sync-editor"
            spellCheck={false}
            value={codeDraft}
            onChange={(e) => setCodeDraft(e.target.value)}
            className="flex-1 w-full p-3 bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed resize-none focus:outline-none"
          />
        </div>
      )}

      <CostSummaryPanel
        blueprint={blueprint}
        costSummary={costSummary}
        regionalBudgets={regionalBudgets}
        onUpdateRegionalBudget={onUpdateRegionalBudget}
        onResetRegionalBudgets={onResetRegionalBudgets}
        selectedNodeId={selectedNodeId}
        onSelectNode={onSelectNode}
      />
    </aside>
  );
};
