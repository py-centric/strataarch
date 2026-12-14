import React, { useEffect, useMemo, useState } from 'react';
import { ArchNode, EnvironmentStage } from '../types/architecture';
import { CanvasBulkNodePatch } from '../engine/canvasSelectionAndTelemetry';
import { formatUsd } from '../engine/costCalculator';
import { Check, CheckSquare, SlidersHorizontal, Trash2, X } from 'lucide-react';

interface CanvasBulkSelectionBarProps {
  selectedNodes: readonly ArchNode[];
  totalNodeCount: number;
  onApplyBulkPatch: (patch: CanvasBulkNodePatch) => void;
  onDeleteSelected: () => void;
  onSelectAll: () => void;
  onClearSelection: () => void;
}

export const CanvasBulkSelectionBar: React.FC<CanvasBulkSelectionBarProps> = ({
  selectedNodes,
  totalNodeCount,
  onApplyBulkPatch,
  onDeleteSelected,
  onSelectAll,
  onClearSelection,
}) => {
  const [replicasInput, setReplicasInput] = useState<string>('');
  const [stageInput, setStageInput] = useState<string>('');
  const [tierInput, setTierInput] = useState<string>('');
  const [regionInput, setRegionInput] = useState<string>('');
  const [tagKeyInput, setTagKeyInput] = useState<string>('');
  const [tagValueInput, setTagValueInput] = useState<string>('');
  const [appliedFlash, setAppliedFlash] = useState<boolean>(false);

  const selectionSignature = useMemo(
    () => selectedNodes.map((n) => n.id).join(','),
    [selectedNodes],
  );

  // Reset form drafts cleanly when the selection set changes
  useEffect(() => {
    setReplicasInput('');
    setStageInput('');
    setTierInput('');
    setRegionInput('');
    setTagKeyInput('');
    setTagValueInput('');
    setAppliedFlash(false);
  }, [selectionSignature]);

  const totalSelectedMonthlyCost = useMemo(
    () =>
      selectedNodes.reduce(
        (sum, n) => sum + n.replicas * n.monthlyCostPerReplica,
        0,
      ),
    [selectedNodes],
  );

  const sharedReplicas = useMemo(() => {
    if (selectedNodes.length === 0) return null;
    const first = selectedNodes[0].replicas;
    return selectedNodes.every((n) => n.replicas === first) ? first : null;
  }, [selectedNodes]);

  const sharedRegion = useMemo(() => {
    if (selectedNodes.length === 0) return null;
    const first = selectedNodes[0].region;
    return selectedNodes.every((n) => n.region === first) ? first : null;
  }, [selectedNodes]);

  if (selectedNodes.length < 2) return null;

  const hasPendingEdits =
    replicasInput.trim() !== '' ||
    stageInput !== '' ||
    tierInput !== '' ||
    regionInput.trim() !== '' ||
    tagKeyInput.trim() !== '';

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!hasPendingEdits) return;

    const patch: CanvasBulkNodePatch = {};
    if (replicasInput.trim() !== '') {
      const parsed = Number(replicasInput);
      if (Number.isFinite(parsed) && parsed >= 1) {
        patch.replicas = Math.max(1, Math.min(64, Math.round(parsed)));
      }
    }
    if (
      stageInput === 'production' ||
      stageInput === 'staging' ||
      stageInput === 'development'
    ) {
      patch.environmentStage = stageInput as EnvironmentStage;
    }
    if (tierInput === '0' || tierInput === '1' || tierInput === '2' || tierInput === '3') {
      patch.tier = Number(tierInput) as 0 | 1 | 2 | 3;
    }
    if (regionInput.trim() !== '') {
      patch.region = regionInput.trim();
    }
    if (tagKeyInput.trim() !== '') {
      patch.metadataTag = {
        key: tagKeyInput.trim(),
        value: tagValueInput.trim(),
      };
    }

    onApplyBulkPatch(patch);
    setReplicasInput('');
    setStageInput('');
    setTierInput('');
    setRegionInput('');
    setTagKeyInput('');
    setTagValueInput('');
    setAppliedFlash(true);
    window.setTimeout(() => setAppliedFlash(false), 1500);
  };

  return (
    <aside
      data-canvas-ui="true"
      data-testid="canvas-bulk-selection-bar"
      aria-label="Multi-node bulk configuration"
      className="flex flex-wrap items-center justify-between gap-2 px-3 py-1.5 border-b border-sky-500/35 bg-sky-50/90 dark:bg-slate-900/95 text-xs shrink-0 z-20"
    >
      {/* Left Summary: Selected Count + Monthly Spend */}
      <div className="flex items-center gap-1.5 min-w-0 shrink-0">
        <SlidersHorizontal className="w-3.5 h-3.5 text-sky-500 shrink-0" />
        <span
          data-testid="canvas-bulk-selected-count"
          className="font-semibold text-slate-900 dark:text-slate-100 font-mono tabular-nums whitespace-nowrap"
        >
          {selectedNodes.length} selected
        </span>
        <span aria-hidden="true" className="text-slate-400">
          ·
        </span>
        <span className="font-mono tabular-nums text-[11px] text-slate-600 dark:text-slate-400 whitespace-nowrap">
          {formatUsd(totalSelectedMonthlyCost)}/mo
        </span>
      </div>

      {/* Center Simultaneous Bulk Configuration Form */}
      <form
        onSubmit={handleSubmit}
        noValidate
        className="flex flex-wrap items-center gap-1.5 text-[11px]"
      >
        <label htmlFor="canvas-bulk-replicas" className="sr-only">
          Replicas (1-64)
        </label>
        <input
          id="canvas-bulk-replicas"
          type="number"
          min={1}
          max={64}
          step={1}
          aria-label="Bulk replicas (1 to 64)"
          data-testid="canvas-bulk-replicas-input"
          value={replicasInput}
          onChange={(e) => setReplicasInput(e.target.value)}
          placeholder={sharedReplicas !== null ? `Replicas (${sharedReplicas}x)` : 'Replicas'}
          className="w-[104px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono tabular-nums focus:outline-none focus:border-sky-500"
        />

        <label htmlFor="canvas-bulk-stage" className="sr-only">
          Environment Stage
        </label>
        <select
          id="canvas-bulk-stage"
          aria-label="Bulk environment stage"
          data-testid="canvas-bulk-stage-select"
          value={stageInput}
          onChange={(e) => setStageInput(e.target.value)}
          className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-sky-500"
        >
          <option value="">Stage: Keep</option>
          <option value="production">production</option>
          <option value="staging">staging</option>
          <option value="development">development</option>
        </select>

        <label htmlFor="canvas-bulk-tier" className="sr-only">
          Functional Tier
        </label>
        <select
          id="canvas-bulk-tier"
          aria-label="Bulk functional tier"
          data-testid="canvas-bulk-tier-select"
          value={tierInput}
          onChange={(e) => setTierInput(e.target.value)}
          className="px-1.5 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-sky-500"
        >
          <option value="">Tier: Keep</option>
          <option value="0">Tier 0 · Ingress</option>
          <option value="1">Tier 1 · Compute</option>
          <option value="2">Tier 2 · Messaging</option>
          <option value="3">Tier 3 · Data</option>
        </select>

        <label htmlFor="canvas-bulk-region" className="sr-only">
          Cloud Region
        </label>
        <input
          id="canvas-bulk-region"
          type="text"
          aria-label="Bulk cloud region"
          data-testid="canvas-bulk-region-input"
          value={regionInput}
          onChange={(e) => setRegionInput(e.target.value)}
          placeholder={sharedRegion ? `Region (${sharedRegion})` : 'Region'}
          className="w-[122px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-sky-500"
        />

        <input
          type="text"
          aria-label="Bulk metadata tag key"
          data-testid="canvas-bulk-tag-key-input"
          value={tagKeyInput}
          onChange={(e) => setTagKeyInput(e.target.value)}
          placeholder="Tag key"
          className="w-[84px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-sky-500"
        />
        <input
          type="text"
          aria-label="Bulk metadata tag value"
          data-testid="canvas-bulk-tag-value-input"
          value={tagValueInput}
          onChange={(e) => setTagValueInput(e.target.value)}
          placeholder="Tag value"
          className="w-[92px] px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-mono focus:outline-none focus:border-sky-500"
        />

        <button
          type="submit"
          data-testid="canvas-bulk-apply-btn"
          disabled={!hasPendingEdits}
          className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded font-semibold transition-colors whitespace-nowrap shrink-0 ${
            appliedFlash
              ? 'bg-emerald-600 text-white'
              : hasPendingEdits
                ? 'bg-sky-600 hover:bg-sky-500 text-white'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-400 dark:text-slate-500 cursor-not-allowed'
          }`}
        >
          {appliedFlash ? (
            <>
              <Check className="w-3 h-3" />
              <span>Applied</span>
            </>
          ) : (
            <span>Apply ({selectedNodes.length})</span>
          )}
        </button>
      </form>

      {/* Right Selection Actions */}
      <div className="flex items-center gap-1 shrink-0">
        {selectedNodes.length < totalNodeCount && (
          <button
            type="button"
            data-testid="canvas-bulk-select-all-btn"
            onClick={onSelectAll}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 hover:text-slate-900 dark:text-slate-200 dark:hover:text-white hover:border-sky-500 transition-colors whitespace-nowrap shrink-0"
          >
            <CheckSquare className="w-3 h-3" />
            <span>All ({totalNodeCount})</span>
          </button>
        )}
        <button
          type="button"
          data-testid="canvas-bulk-delete-btn"
          aria-label={`Delete ${selectedNodes.length} selected nodes`}
          onClick={onDeleteSelected}
          className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/60 transition-colors whitespace-nowrap shrink-0"
        >
          <Trash2 className="w-3 h-3" />
          <span>Delete</span>
        </button>
        <button
          type="button"
          data-testid="canvas-bulk-clear-btn"
          aria-label="Clear multi-node selection"
          onClick={onClearSelection}
          className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors shrink-0"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </aside>
  );
};
