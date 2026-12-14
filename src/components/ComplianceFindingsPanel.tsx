import React from 'react';
import {
  ArchitectureBlueprint,
  ComplianceReport,
  ComplianceViolation,
} from '../types/architecture';
import { AlertTriangle, CheckCircle2, ShieldAlert, Wrench } from 'lucide-react';

interface ComplianceFindingsPanelProps {
  blueprint: ArchitectureBlueprint;
  complianceReport: ComplianceReport;
  selectedNodeId: string | null;
  onSelectNode: (nodeId: string) => void;
  onRemediateViolation: (violation: ComplianceViolation) => void;
}

export const ComplianceFindingsPanel: React.FC<ComplianceFindingsPanelProps> = ({
  blueprint,
  complianceReport,
  selectedNodeId,
  onSelectNode,
  onRemediateViolation,
}) => {
  const nodeNameById = new Map(blueprint.nodes.map((n) => [n.id, n.name]));

  return (
    <div
      data-testid="compliance-findings-panel"
      className="flex-1 overflow-y-auto p-4 space-y-4 text-xs"
    >
      {/* Score & Rule Summary Header */}
      <div className="flex items-baseline justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Architectural Policy Engine
          </h3>
          <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
            <span>{complianceReport.criticalCount} critical</span>
            <span aria-hidden="true"> · </span>
            <span>{complianceReport.warningCount} warnings</span>
            <span aria-hidden="true"> · </span>
            <span>5 active rules</span>
          </div>
        </div>

        <div className="text-right font-mono tabular-nums shrink-0">
          <div
            className={`text-base font-bold ${
              complianceReport.status === 'non-compliant'
                ? 'text-rose-600 dark:text-rose-400'
                : complianceReport.status === 'warning'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {complianceReport.scorePct}%
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {complianceReport.status === 'non-compliant'
              ? 'Non-Compliant'
              : complianceReport.status === 'warning'
                ? 'Warnings Found'
                : 'Compliant'}
          </div>
        </div>
      </div>

      {/* Findings List */}
      {complianceReport.violations.length === 0 ? (
        <div className="py-6 text-center space-y-2 text-slate-600 dark:text-slate-400">
          <CheckCircle2 className="w-6 h-6 text-emerald-500 mx-auto" />
          <div className="font-semibold text-slate-900 dark:text-slate-100">
            All Architectural Policies Satisfied
          </div>
          <p className="text-[11px] leading-relaxed">
            Zero cross-environment tier leaks (ENV-001), ingress-to-data bypasses (NET-002), single-replica production SPOFs (HA-003), or unencrypted hybrid links (SEC-004).
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {complianceReport.violations.map((violation) => {
            const isCritical = violation.severity === 'critical';
            const primaryNodeId = violation.affectedNodeIds[0] ?? null;
            const isFocused = primaryNodeId !== null && selectedNodeId === primaryNodeId;

            return (
              <div
                key={violation.id}
                data-testid={`violation-item-${violation.ruleCode}`}
                className={`rounded-lg p-3 border transition-colors ${
                  isFocused
                    ? 'border-sky-500 bg-sky-500/5'
                    : isCritical
                      ? 'border-rose-500/40 bg-rose-500/5'
                      : 'border-amber-500/40 bg-amber-500/5'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-1.5 font-mono text-[11px]">
                    {isCritical ? (
                      <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                    )}
                    <span
                      className={
                        isCritical
                          ? 'font-semibold text-rose-600 dark:text-rose-400'
                          : 'font-semibold text-amber-600 dark:text-amber-400'
                      }
                    >
                      {violation.ruleCode}
                    </span>
                    <span aria-hidden="true" className="text-slate-400">
                      ·
                    </span>
                    <span className="text-slate-600 dark:text-slate-400">
                      {isCritical ? 'Critical' : 'Warning'}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={() => onRemediateViolation(violation)}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <Wrench className="w-3 h-3" />
                    Remediate
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    if (primaryNodeId) onSelectNode(primaryNodeId);
                  }}
                  className="mt-1.5 block text-left font-semibold text-slate-900 dark:text-slate-100 hover:underline"
                >
                  {violation.title}
                </button>

                <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                  {violation.description}
                </p>

                <div className="mt-2 pt-2 border-t border-slate-200/60 dark:border-slate-800/60 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400 font-mono truncate">
                    Flagged:{' '}
                    {violation.affectedNodeIds
                      .map((id) => nodeNameById.get(id) ?? id)
                      .join(', ')}
                  </span>
                  {primaryNodeId && (
                    <button
                      type="button"
                      onClick={() => onSelectNode(primaryNodeId)}
                      className="text-sky-600 dark:text-sky-400 hover:underline font-medium whitespace-nowrap shrink-0"
                    >
                      Locate in Editor
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
