import React, { useEffect, useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  ArchNode,
  BulkInventoryPatch,
  ComplianceReport,
  DeploymentEnvironment,
  EnvironmentStage,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { resolveNodeEnvironmentStage } from '../engine/complianceEngine';
import { formatUsd } from '../engine/costCalculator';
import { AlertTriangle, CheckCircle2, Search, ShieldAlert, SlidersHorizontal } from 'lucide-react';

interface InventoryPanelViewProps {
  blueprint: ArchitectureBlueprint;
  complianceReport: ComplianceReport;
  onUpdateNode: (nodeId: string, patch: Partial<ArchNode>, fieldKey?: string) => void;
  onApplyBulkUpdate: (nodeIds: string[], patch: BulkInventoryPatch) => void;
  onInspectNodeInStudio: (nodeId: string) => void;
}

const TIER_LABELS: Record<0 | 1 | 2 | 3, string> = {
  0: 'Tier 0 · Ingress',
  1: 'Tier 1 · Compute',
  2: 'Tier 2 · Messaging / Mesh',
  3: 'Tier 3 · Data / Storage',
};

const REGION_PRESETS = [
  'us-east-1',
  'us-west-2',
  'eu-central-1',
  'europe-west1',
  'eastus2',
  'dc-frankfurt-01',
  'global-anycast',
];

export const InventoryPanelView: React.FC<InventoryPanelViewProps> = ({
  blueprint,
  complianceReport,
  onUpdateNode,
  onApplyBulkUpdate,
  onInspectNodeInStudio,
}) => {
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [providerFilter, setProviderFilter] = useState<'all' | DeploymentEnvironment>('all');
  const [onlyViolations, setOnlyViolations] = useState<boolean>(false);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    setSelectedIds([]);
  }, [blueprint.id]);

  // Bulk editor form controls ("unchanged" when empty string)
  const [bulkReplicas, setBulkReplicas] = useState<string>('');
  const [bulkTier, setBulkTier] = useState<string>('');
  const [bulkRegion, setBulkRegion] = useState<string>('');
  const [bulkStage, setBulkStage] = useState<string>('');

  const filteredNodes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return blueprint.nodes.filter((node) => {
      if (providerFilter !== 'all' && node.provider !== providerFilter) return false;
      const nodeViolations = complianceReport.violationsByNodeId[node.id] ?? [];
      if (onlyViolations && nodeViolations.length === 0) return false;
      if (!q) return true;
      return (
        node.name.toLowerCase().includes(q) ||
        node.serviceType.toLowerCase().includes(q) ||
        node.region.toLowerCase().includes(q) ||
        node.runtime.toLowerCase().includes(q)
      );
    });
  }, [blueprint.nodes, complianceReport.violationsByNodeId, onlyViolations, providerFilter, searchQuery]);

  const validSelectedIds = useMemo(() => {
    const existing = new Set(blueprint.nodes.map((n) => n.id));
    return selectedIds.filter((id) => existing.has(id));
  }, [blueprint.nodes, selectedIds]);

  const allFilteredSelected =
    filteredNodes.length > 0 &&
    filteredNodes.every((n) => validSelectedIds.includes(n.id));

  const toggleSelectAllFiltered = () => {
    if (allFilteredSelected) {
      const filteredSet = new Set(filteredNodes.map((n) => n.id));
      setSelectedIds(validSelectedIds.filter((id) => !filteredSet.has(id)));
    } else {
      const merged = new Set([...validSelectedIds, ...filteredNodes.map((n) => n.id)]);
      setSelectedIds(Array.from(merged));
    }
  };

  const toggleRowSelection = (nodeId: string) => {
    setSelectedIds((prev) =>
      prev.includes(nodeId) ? prev.filter((id) => id !== nodeId) : [...prev, nodeId],
    );
  };

  const hasPendingBulkValues =
    bulkReplicas.trim() !== '' ||
    bulkTier !== '' ||
    bulkRegion.trim() !== '' ||
    bulkStage !== '';

  const handleCommitBulk = (e: React.FormEvent) => {
    e.preventDefault();
    if (validSelectedIds.length === 0 || !hasPendingBulkValues) return;

    const patch: BulkInventoryPatch = {};
    if (bulkReplicas.trim() !== '') {
      const parsed = Number(bulkReplicas);
      if (!Number.isNaN(parsed) && parsed >= 1) {
        patch.replicas = Math.min(64, Math.max(1, Math.round(parsed)));
      }
    }
    if (bulkTier !== '') {
      patch.tier = Number(bulkTier) as 0 | 1 | 2 | 3;
    }
    if (bulkRegion.trim() !== '') {
      patch.region = bulkRegion.trim();
    }
    if (bulkStage !== '') {
      patch.environmentStage = bulkStage as EnvironmentStage;
    }

    onApplyBulkUpdate(validSelectedIds, patch);
    setBulkReplicas('');
    setBulkTier('');
    setBulkRegion('');
    setBulkStage('');
  };

  const totalReplicas = blueprint.nodes.reduce((sum, n) => sum + n.replicas, 0);
  const totalMonthlySpend = blueprint.nodes.reduce(
    (sum, n) => sum + n.replicas * n.monthlyCostPerReplica,
    0,
  );

  return (
    <div
      data-testid="inventory-panel-view"
      className="flex flex-col h-full w-full overflow-hidden bg-slate-50 dark:bg-slate-950"
    >
      {/* Top Header & Filter Controls */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-3 shrink-0">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900 dark:text-slate-100">
              Component Inventory & Bulk Configuration
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Audit every blueprint workload in a unified tabular grid and batch-update replica counts, tier assignments, environment stages, and cloud regions.
            </p>
          </div>

          <div className="flex items-center gap-3 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
            <span>{blueprint.nodes.length} components</span>
            <span aria-hidden="true">·</span>
            <span>{totalReplicas} total replicas</span>
            <span aria-hidden="true">·</span>
            <span className="font-semibold text-slate-900 dark:text-slate-100">
              {formatUsd(totalMonthlySpend)}/mo
            </span>
          </div>
        </div>

        {/* Search & Provider Filter Strip */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <label htmlFor="inventory-search-input" className="sr-only">
                Search inventory components
              </label>
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="inventory-search-input"
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter by component, service, region..."
                className="w-full pl-8 pr-3 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-md bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
              {(
                [
                  { id: 'all', label: 'All' },
                  { id: 'aws', label: 'AWS' },
                  { id: 'gcp', label: 'GCP' },
                  { id: 'azure', label: 'Azure' },
                  { id: 'on-prem', label: 'On-Prem' },
                  { id: 'hybrid', label: 'Hybrid' },
                ] as const
              ).map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setProviderFilter(p.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    providerFilter === p.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {p.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setOnlyViolations((v) => !v)}
              className={`px-2.5 py-1.5 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                onlyViolations
                  ? 'bg-rose-500/10 border-rose-500/40 text-rose-600 dark:text-rose-300'
                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              Flagged Only ({Object.keys(complianceReport.violationsByNodeId).length})
            </button>
          </div>

          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
            {validSelectedIds.length} selected
          </div>
        </div>

        {/* Bulk Editing Bar */}
        <form
          onSubmit={handleCommitBulk}
          data-testid="inventory-bulk-form"
          className="flex flex-wrap items-end gap-3 p-3 rounded-lg bg-slate-50 dark:bg-slate-950/80 border border-slate-200 dark:border-slate-800 text-xs"
        >
          <div className="flex items-center gap-1.5 text-slate-700 dark:text-slate-300 font-semibold pb-1.5 mr-1">
            <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500" />
            <span>Bulk Edit ({validSelectedIds.length})</span>
          </div>

          <div className="w-32">
            <label
              htmlFor="bulk-replicas-input"
              className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
            >
              Replica Count
            </label>
            <input
              id="bulk-replicas-input"
              type="number"
              min={1}
              max={64}
              placeholder="Unchanged"
              value={bulkReplicas}
              onChange={(e) => setBulkReplicas(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono tabular-nums"
            />
          </div>

          <div className="w-44">
            <label
              htmlFor="bulk-tier-select"
              className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
            >
              Tier Assignment
            </label>
            <select
              id="bulk-tier-select"
              value={bulkTier}
              onChange={(e) => setBulkTier(e.target.value)}
              className="w-full px-2 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="">Unchanged</option>
              <option value="0">Tier 0 · Ingress</option>
              <option value="1">Tier 1 · Compute</option>
              <option value="2">Tier 2 · Messaging / Mesh</option>
              <option value="3">Tier 3 · Data / Storage</option>
            </select>
          </div>

          <div className="w-40">
            <label
              htmlFor="bulk-stage-select"
              className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
            >
              Environment Stage
            </label>
            <select
              id="bulk-stage-select"
              value={bulkStage}
              onChange={(e) => setBulkStage(e.target.value)}
              className="w-full px-2 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100"
            >
              <option value="">Unchanged</option>
              <option value="production">Production</option>
              <option value="staging">Staging</option>
              <option value="development">Development</option>
            </select>
          </div>

          <div className="w-44">
            <label
              htmlFor="bulk-region-input"
              className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
            >
              Region Metadata
            </label>
            <input
              id="bulk-region-input"
              type="text"
              list="inventory-region-presets"
              placeholder="e.g. eu-central-1"
              value={bulkRegion}
              onChange={(e) => setBulkRegion(e.target.value)}
              className="w-full px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono"
            />
            <datalist id="inventory-region-presets">
              {REGION_PRESETS.map((r) => (
                <option key={r} value={r} />
              ))}
            </datalist>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={validSelectedIds.length === 0 || !hasPendingBulkValues}
              className="px-3.5 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:pointer-events-none text-white font-medium transition-colors whitespace-nowrap shrink-0"
            >
              Apply Bulk Changes
            </button>
            {validSelectedIds.length > 0 && (
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
              >
                Clear Selection
              </button>
            )}
          </div>
        </form>
      </div>

      {/* High-Density Tabular Inventory Grid */}
      <div className="flex-1 overflow-auto px-6 py-4">
        {filteredNodes.length === 0 ? (
          <div className="py-16 text-center rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-2">
            <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              No Matching Components
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Clear your search or filter criteria, or add new cloud/on-prem components in the Studio view.
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 font-medium">
                  <th className="py-2.5 px-3 w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all visible components"
                      checked={allFilteredSelected}
                      onChange={toggleSelectAllFiltered}
                      className="rounded border-slate-300 dark:border-slate-700 accent-sky-600"
                    />
                  </th>
                  <th className="py-2.5 px-3">Component</th>
                  <th className="py-2.5 px-3">Provider</th>
                  <th className="py-2.5 px-3">Environment</th>
                  <th className="py-2.5 px-3">Tier Assignment</th>
                  <th className="py-2.5 px-3">Region Metadata</th>
                  <th className="py-2.5 px-3 text-right">Replicas</th>
                  <th className="py-2.5 px-3 text-right">Monthly Cost</th>
                  <th className="py-2.5 px-3">Compliance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {filteredNodes.map((node) => {
                  const isChecked = validSelectedIds.includes(node.id);
                  const prov = PROVIDER_META[node.provider];
                  const stage = resolveNodeEnvironmentStage(node);
                  const nodeViolations = complianceReport.violationsByNodeId[node.id] ?? [];
                  const hasCritical = nodeViolations.some((v) => v.severity === 'critical');
                  const subtotal = node.replicas * node.monthlyCostPerReplica;

                  return (
                    <tr
                      key={node.id}
                      data-testid={`inventory-row-${node.id}`}
                      className={`transition-colors ${
                        isChecked
                          ? 'bg-sky-500/5'
                          : nodeViolations.length > 0
                            ? 'bg-rose-500/[0.03] hover:bg-rose-500/[0.06]'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                      }`}
                    >
                      <td className="py-2 px-3">
                        <input
                          type="checkbox"
                          aria-label={`Select ${node.name}`}
                          checked={isChecked}
                          onChange={() => toggleRowSelection(node.id)}
                          className="rounded border-slate-300 dark:border-slate-700 accent-sky-600"
                        />
                      </td>

                      <td className="py-2 px-3 min-w-[190px]">
                        <button
                          type="button"
                          onClick={() => onInspectNodeInStudio(node.id)}
                          className="font-semibold text-slate-900 dark:text-slate-100 hover:text-sky-600 dark:hover:text-sky-400 text-left block"
                        >
                          {node.name}
                        </button>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                          {node.serviceType} · {node.runtime}
                        </div>
                      </td>

                      <td className="py-2 px-3 whitespace-nowrap font-mono">
                        <span style={{ color: prov.accentHex }} className="font-semibold">
                          {prov.shortLabel}
                        </span>
                      </td>

                      <td className="py-2 px-3">
                        <select
                          aria-label={`Environment stage for ${node.name}`}
                          value={stage}
                          onChange={(e) =>
                            onUpdateNode(
                              node.id,
                              { environmentStage: e.target.value as EnvironmentStage },
                              'environmentStage',
                            )
                          }
                          className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px]"
                        >
                          <option value="production">production</option>
                          <option value="staging">staging</option>
                          <option value="development">development</option>
                        </select>
                      </td>

                      <td className="py-2 px-3">
                        <select
                          aria-label={`Tier assignment for ${node.name}`}
                          value={node.tier}
                          onChange={(e) =>
                            onUpdateNode(
                              node.id,
                              { tier: Number(e.target.value) as 0 | 1 | 2 | 3 },
                              'tier',
                            )
                          }
                          className="px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 text-[11px]"
                        >
                          {([0, 1, 2, 3] as const).map((t) => (
                            <option key={t} value={t}>
                              {TIER_LABELS[t]}
                            </option>
                          ))}
                        </select>
                      </td>

                      <td className="py-2 px-3">
                        <input
                          type="text"
                          aria-label={`Region metadata for ${node.name}`}
                          value={node.region}
                          onChange={(e) =>
                            onUpdateNode(node.id, { region: e.target.value }, 'region')
                          }
                          className="w-36 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono text-[11px]"
                        />
                      </td>

                      <td className="py-2 px-3 text-right">
                        <input
                          type="number"
                          min={1}
                          max={64}
                          aria-label={`Replica count for ${node.name}`}
                          value={node.replicas}
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            if (!Number.isNaN(val) && val >= 1) {
                              onUpdateNode(
                                node.id,
                                { replicas: Math.min(64, Math.round(val)) },
                                'replicas',
                              );
                            }
                          }}
                          className="w-16 px-2 py-1 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-mono tabular-nums text-right"
                        />
                      </td>

                      <td className="py-2 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {formatUsd(subtotal)}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {formatUsd(node.monthlyCostPerReplica)}/rep
                        </div>
                      </td>

                      <td className="py-2 px-3 whitespace-nowrap">
                        {nodeViolations.length === 0 ? (
                          <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-mono text-[11px]">
                            <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                            Compliant
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onInspectNodeInStudio(node.id)}
                            className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold hover:underline ${
                              hasCritical
                                ? 'text-rose-600 dark:text-rose-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {hasCritical ? (
                              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                            ) : (
                              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                            )}
                            {nodeViolations.map((v) => v.ruleCode).join(', ')}
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
