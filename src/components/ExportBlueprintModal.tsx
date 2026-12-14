import React, { useEffect, useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  ComplianceReport,
  PerformanceReport,
} from '../types/architecture';
import { BlueprintCostSummary, formatUsd } from '../engine/costCalculator';
import {
  buildExportBundle,
  DEFAULT_EXPORT_ARTIFACT_VISIBILITY,
  ExportArtifactId,
  ExportArtifactVisibility,
  formatBytes,
  GeneratedExportArtifact,
  TERRAFORM_PROVIDER_PRESETS,
  TerraformProviderPresetId,
} from '../engine/exportBundle';
import { BlueprintVersionSnapshot } from '../engine/blueprintDiff';
import {
  buildExecutiveSummaryModel,
  exportExecutiveSummaryPdf,
  renderArchitectureSnapshotSvg,
} from '../engine/pdfExecutiveReport';
import {
  buildVisualComparisonModel,
  exportSideBySideComparisonPdf,
  renderSideBySideComparisonSvg,
} from '../engine/pdfComparisonReport';
import {
  buildComplianceReportPdfModel,
  exportComplianceReportPdf,
  renderCompliancePostureHistorySvg,
} from '../engine/pdfComplianceReport';
import { generateCsvInventory } from '../engine/csvInventoryExport';
import {
  DEFAULT_DOT_EXPORT_OPTIONS,
  DotExportOptions,
  DotRankDirection,
  DotSplineRouting,
  generateGraphvizDotExport,
} from '../engine/dotGraphvizExport';
import {
  buildStrataArchToArchifyIrV2Json,
  ResourceConstraintsReport,
} from '../engine/resourceConstraintsEngine';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  FileCode2,
  FileSpreadsheet,
  FileText,
  GitCompare,
  Loader2,
  RotateCcw,
  Share2,
  ShieldCheck,
  X,
} from 'lucide-react';

interface ExportBlueprintModalProps {
  open: boolean;
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  complianceReport: ComplianceReport;
  constraintsReport?: ResourceConstraintsReport;
  onWaiveConstraint?: (nodeId: string, ruleCode: string, reason: string) => void;
  costSummary: BlueprintCostSummary;
  healthReport: ArchitectureHealthScoreReport | null;
  comparableVersions: BlueprintVersionSnapshot[];
  selectedBaselineId: string;
  onSelectBaselineId: (id: string) => void;
  targetRps: number;
  regionalBudgets: Record<string, number>;
  onClose: () => void;
  onDownloaded: (summary: {
    filename: string;
    artifactCount: number;
    presetLabel: string;
  }) => void;
}

type ExportFormatMode =
  | 'bundle'
  | 'dot-graphviz'
  | 'pdf-summary'
  | 'pdf-comparison'
  | 'pdf-compliance';
type PreviewLayoutMode = 'stacked' | 'tabbed';

export const ExportBlueprintModal: React.FC<ExportBlueprintModalProps> = ({
  open,
  blueprint,
  perfReport,
  complianceReport,
  constraintsReport,
  onWaiveConstraint,
  costSummary,
  healthReport,
  comparableVersions,
  selectedBaselineId,
  onSelectBaselineId,
  targetRps,
  regionalBudgets,
  onClose,
  onDownloaded,
}) => {
  const [exportFormat, setExportFormat] = useState<ExportFormatMode>('bundle');
  const [providerPresetId, setProviderPresetId] = useState<TerraformProviderPresetId>('all');
  const [visibility, setVisibility] = useState<ExportArtifactVisibility>(() => ({
    ...DEFAULT_EXPORT_ARTIFACT_VISIBILITY,
  }));
  const [previewLayout, setPreviewLayout] = useState<PreviewLayoutMode>('stacked');
  const [focusedTabId, setFocusedTabId] = useState<ExportArtifactId>('terraform');
  const [dotOptions, setDotOptions] = useState<DotExportOptions>(() => ({
    ...DEFAULT_DOT_EXPORT_OPTIONS,
  }));
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [generatingPdf, setGeneratingPdf] = useState<boolean>(false);
  const [pdfError, setPdfError] = useState<string | null>(null);

  const bundle = useMemo(
    () => buildExportBundle(blueprint, perfReport, providerPresetId, visibility),
    [blueprint, perfReport, providerPresetId, visibility],
  );

  const dotExport = useMemo(
    () => generateGraphvizDotExport(blueprint, dotOptions, perfReport, costSummary),
    [blueprint, dotOptions, perfReport, costSummary],
  );

  const executiveModel = useMemo(
    () =>
      buildExecutiveSummaryModel(
        blueprint,
        perfReport,
        complianceReport,
        costSummary,
        healthReport,
      ),
    [blueprint, perfReport, complianceReport, costSummary, healthReport],
  );

  const activeBaselineSnapshot = useMemo<BlueprintVersionSnapshot>(() => {
    const matched =
      comparableVersions.find((v) => v.id === selectedBaselineId) ??
      comparableVersions[0];
    if (matched) return matched;
    return {
      id: 'current-self',
      label: `${blueprint.name} (Baseline)`,
      category: 'current',
      timestampMs: Date.now(),
      blueprint,
    };
  }, [comparableVersions, selectedBaselineId, blueprint]);

  const comparisonModel = useMemo(
    () =>
      buildVisualComparisonModel(
        activeBaselineSnapshot,
        blueprint,
        targetRps,
        regionalBudgets,
      ),
    [activeBaselineSnapshot, blueprint, targetRps, regionalBudgets],
  );

  const snapshotSvgDataUrl = useMemo(() => {
    if (!open || exportFormat !== 'pdf-summary') return '';
    const svg = renderArchitectureSnapshotSvg(
      blueprint,
      perfReport,
      complianceReport,
      costSummary,
      1200,
      560,
    );
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [open, exportFormat, blueprint, perfReport, complianceReport, costSummary]);

  const comparisonSvgDataUrl = useMemo(() => {
    if (!open || exportFormat !== 'pdf-comparison') return '';
    const svg = renderSideBySideComparisonSvg(comparisonModel, 1280, 460);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [open, exportFormat, comparisonModel]);

  const compliancePdfModel = useMemo(
    () =>
      buildComplianceReportPdfModel(
        blueprint,
        complianceReport,
        costSummary,
        comparableVersions,
        regionalBudgets,
      ),
    [blueprint, complianceReport, costSummary, comparableVersions, regionalBudgets],
  );

  const compliancePostureSvgDataUrl = useMemo(() => {
    if (!open || exportFormat !== 'pdf-compliance') return '';
    const svg = renderCompliancePostureHistorySvg(compliancePdfModel, 1200, 380);
    return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  }, [open, exportFormat, compliancePdfModel]);

  // Keep focusedTabId pointing to a currently visible artifact
  useEffect(() => {
    if (bundle.visibleArtifacts.length === 0) return;
    if (!bundle.visibleArtifacts.some((a) => a.id === focusedTabId)) {
      setFocusedTabId(bundle.visibleArtifacts[0].id);
    }
  }, [bundle.visibleArtifacts, focusedTabId]);

  // Close on Escape key
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose]);

  if (!open) return null;

  const hiddenCount = bundle.artifacts.length - bundle.visibleArtifacts.length;

  const handleToggleArtifact = (id: ExportArtifactId) => {
    setVisibility((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  const handleShowAllArtifacts = () => {
    setVisibility({ ...DEFAULT_EXPORT_ARTIFACT_VISIBILITY });
  };

  const handleCopyText = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      // Clipboard API may be unavailable in restricted iframe contexts
    }
    setCopiedId(key);
    window.setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  const handleDownloadBundle = () => {
    if (bundle.visibleArtifacts.length === 0) return;
    const blob = new Blob([bundle.combinedMarkdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = bundle.downloadFilename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onDownloaded({
      filename: bundle.downloadFilename,
      artifactCount: bundle.visibleArtifacts.length,
      presetLabel: bundle.preset.shortLabel,
    });
    onClose();
  };

  const handleDownloadPdfSummary = async () => {
    setGeneratingPdf(true);
    setPdfError(null);
    try {
      const result = await exportExecutiveSummaryPdf(
        blueprint,
        perfReport,
        complianceReport,
        costSummary,
        healthReport,
      );
      onDownloaded({
        filename: result.filename,
        artifactCount: result.pageCount,
        presetLabel: 'PDF Executive Summary',
      });
      onClose();
    } catch (err: unknown) {
      setPdfError(
        err instanceof Error ? err.message : 'Unable to generate PDF executive summary.',
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadPdfComparison = async () => {
    setGeneratingPdf(true);
    setPdfError(null);
    try {
      const result = await exportSideBySideComparisonPdf(
        activeBaselineSnapshot,
        blueprint,
        targetRps,
        regionalBudgets,
      );
      onDownloaded({
        filename: result.filename,
        artifactCount: result.pageCount,
        presetLabel: 'PDF Comparison Report',
      });
      onClose();
    } catch (err: unknown) {
      setPdfError(
        err instanceof Error
          ? err.message
          : 'Unable to generate side-by-side PDF comparison report.',
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadCompliancePdf = async () => {
    setGeneratingPdf(true);
    setPdfError(null);
    try {
      const result = await exportComplianceReportPdf(
        blueprint,
        complianceReport,
        costSummary,
        comparableVersions,
        regionalBudgets,
      );
      onDownloaded({
        filename: result.filename,
        artifactCount: result.pageCount,
        presetLabel: 'Compliance Report PDF',
      });
      onClose();
    } catch (err: unknown) {
      setPdfError(
        err instanceof Error
          ? err.message
          : 'Unable to generate Compliance Report PDF.',
      );
    } finally {
      setGeneratingPdf(false);
    }
  };

  const handleDownloadCsvInventory = () => {
    const csvResult = generateCsvInventory(
      blueprint,
      costSummary,
      perfReport,
      complianceReport,
    );
    const blob = new Blob([csvResult.csvContent], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvResult.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onDownloaded({
      filename: csvResult.filename,
      artifactCount: csvResult.rowCount,
      presetLabel: 'CSV Inventory',
    });
  };

  const handleDownloadDotFile = () => {
    const blob = new Blob([dotExport.dotContent], {
      type: 'text/vnd.graphviz;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = dotExport.filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onDownloaded({
      filename: dotExport.filename,
      artifactCount: dotExport.nodeCount,
      presetLabel: 'DOT / Graphviz',
    });
  };

  const isExportBlocked = Boolean(constraintsReport?.exportBlocked);
  const blockedViolations = (constraintsReport?.evaluations ?? []).filter(
    (e) => e.status === 'exceeded' && !e.waived,
  );

  const handleDownloadArchifyIrV2 = () => {
    if (!constraintsReport || isExportBlocked) return;
    const jsonContent = buildStrataArchToArchifyIrV2Json(blueprint, constraintsReport);
    const filename = `${blueprint.id || 'strataarch'}.archify.v2.json`;
    const blob = new Blob([jsonContent], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    onDownloaded({
      filename,
      artifactCount: blueprint.nodes.length,
      presetLabel: 'ArchifyIR v2',
    });
  };

  const renderArtifactBlock = (artifact: GeneratedExportArtifact, isSingleView: boolean) => {
    const isTerraformEmpty =
      artifact.id === 'terraform' && bundle.matchedTerraformNodes.length === 0;

    return (
      <section
        key={artifact.id}
        data-testid={`export-preview-section-${artifact.id}`}
        aria-label={`${artifact.label} preview`}
        className={`flex flex-col ${
          isSingleView ? 'h-full' : 'border-b border-slate-800 last:border-b-0'
        }`}
      >
        <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-slate-900 border-b border-slate-800 shrink-0">
          <div className="flex items-center gap-2 min-w-0 text-xs">
            <span className="font-semibold text-slate-100 whitespace-nowrap shrink-0">
              {artifact.label}
            </span>
            <span aria-hidden="true" className="text-slate-600">
              ·
            </span>
            <code className="font-mono text-[11px] text-sky-400 truncate">
              {artifact.filePath}
            </code>
            <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
              ·
            </span>
            <span className="font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap shrink-0 hidden sm:inline">
              {artifact.lineCount} lines
            </span>
            {artifact.id === 'terraform' && (
              <>
                <span aria-hidden="true" className="text-slate-600 hidden md:inline">
                  ·
                </span>
                <span
                  data-testid="terraform-preview-preset-meta"
                  className={`font-mono tabular-nums text-[11px] whitespace-nowrap shrink-0 hidden md:inline ${
                    isTerraformEmpty ? 'text-amber-400' : 'text-emerald-400'
                  }`}
                >
                  {bundle.preset.shortLabel} ({bundle.matchedTerraformNodes.length}/
                  {blueprint.nodes.length})
                </span>
              </>
            )}
          </div>

          <button
            type="button"
            onClick={() => handleCopyText(artifact.id, artifact.content)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedId === artifact.id ? (
              <>
                <Check className="w-3 h-3 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </>
            )}
          </button>
        </div>

        {isTerraformEmpty && (
          <div
            data-testid="terraform-empty-preset-notice"
            className="flex items-center justify-between gap-3 px-3.5 py-2.5 bg-amber-950/60 border-b border-amber-900/70 text-xs text-amber-200"
          >
            <div className="flex items-center gap-2 min-w-0">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
              <span className="truncate">
                No nodes in this blueprint match <strong>{bundle.preset.shortLabel}</strong>.
                Available providers: {bundle.availableProviderLabels.join(', ') || 'None'}.
              </span>
            </div>
            <button
              type="button"
              onClick={() => setProviderPresetId('all')}
              className="px-2.5 py-1 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[11px] font-medium text-amber-100 whitespace-nowrap shrink-0 transition-colors"
            >
              Reset to All Providers
            </button>
          </div>
        )}

        <pre
          className={`p-3.5 bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-x-auto ${
            isSingleView ? 'flex-1 overflow-y-auto' : 'max-h-56 overflow-y-auto'
          }`}
        >
          {artifact.content}
        </pre>
      </section>
    );
  };

  const activeSingleArtifact =
    bundle.visibleArtifacts.find((a) => a.id === focusedTabId) ??
    bundle.visibleArtifacts[0] ??
    null;

  const healthScoreColorClass =
    executiveModel.overallHealthScore >= 82
      ? 'text-emerald-600 dark:text-emerald-400'
      : executiveModel.overallHealthScore >= 60
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-5xl h-[86vh] max-h-[840px] flex flex-col rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden">
        {/* Modal Header + Format Switcher */}
        <div className="flex items-center justify-between gap-4 px-6 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0 flex-1">
            <h2
              id="export-dialog-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              Export Multi-Cloud Architecture
            </h2>
            <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 truncate">
              {blueprint.name} · Terraform bundle, executive PDF, or visual diff comparison
            </p>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <div
              role="tablist"
              aria-label="Export format"
              className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                role="tab"
                data-testid="export-mode-bundle-tab"
                aria-selected={exportFormat === 'bundle'}
                onClick={() => {
                  setPdfError(null);
                  setExportFormat('bundle');
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportFormat === 'bundle'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5" />
                <span>Code &amp; Docs</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="export-mode-dot-tab"
                aria-selected={exportFormat === 'dot-graphviz'}
                onClick={() => {
                  setPdfError(null);
                  setExportFormat('dot-graphviz');
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportFormat === 'dot-graphviz'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>DOT / Graphviz</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="export-mode-pdf-tab"
                aria-selected={exportFormat === 'pdf-summary'}
                onClick={() => {
                  setPdfError(null);
                  setExportFormat('pdf-summary');
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportFormat === 'pdf-summary'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <FileText className="w-3.5 h-3.5" />
                <span>Executive PDF</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="export-mode-pdf-comparison-tab"
                aria-selected={exportFormat === 'pdf-comparison'}
                onClick={() => {
                  setPdfError(null);
                  setExportFormat('pdf-comparison');
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportFormat === 'pdf-comparison'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <GitCompare className="w-3.5 h-3.5" />
                <span>Comparison PDF</span>
              </button>
              <button
                type="button"
                role="tab"
                data-testid="export-mode-pdf-compliance-tab"
                aria-selected={exportFormat === 'pdf-compliance'}
                onClick={() => {
                  setPdfError(null);
                  setExportFormat('pdf-compliance');
                }}
                className={`inline-flex items-center gap-1.5 px-2 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  exportFormat === 'pdf-compliance'
                    ? 'bg-sky-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                <span>Compliance PDF</span>
              </button>
            </div>

            <button
              type="button"
              aria-label="Close export modal"
              onClick={onClose}
              className="p-1.5 rounded text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* ================================================================= */}
        {/* MODE 1: CODE & DOCS BUNDLE (Provider Preset + Artifact Toggles)   */}
        {/* ================================================================= */}
        {exportFormat === 'bundle' && (
          <>
            <div className="px-6 py-4 space-y-4 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0">
              {/* Row 1: Terraform Provider Preset Selector */}
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
                  <label
                    htmlFor="export-provider-preset"
                    className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                  >
                    Provider Preset
                  </label>
                  <select
                    id="export-provider-preset"
                    data-testid="export-provider-preset-select"
                    value={providerPresetId}
                    onChange={(e) =>
                      setProviderPresetId(e.target.value as TerraformProviderPresetId)
                    }
                    className="px-3 py-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 min-w-[260px]"
                  >
                    {TERRAFORM_PROVIDER_PRESETS.map((preset) => (
                      <option key={preset.id} value={preset.id}>
                        {preset.label}
                      </option>
                    ))}
                  </select>
                </div>

                {/* Clean unboxed match metadata */}
                <div
                  data-testid="export-provider-match-summary"
                  className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums"
                >
                  <span
                    className={
                      bundle.matchedTerraformNodes.length === 0
                        ? 'text-amber-600 dark:text-amber-400 font-semibold'
                        : 'text-slate-900 dark:text-slate-100 font-semibold'
                    }
                  >
                    {bundle.matchedTerraformNodes.length} of {blueprint.nodes.length} Terraform
                    resources
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>
                    {bundle.matchedProviderLabels.length > 0
                      ? bundle.matchedProviderLabels.join(', ')
                      : 'No matched providers'}
                  </span>
                  {bundle.excludedTerraformNodes.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-slate-500 dark:text-slate-400">
                        {bundle.excludedTerraformNodes.length} filtered out
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Row 2: Interactive Artifact Visibility Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 mr-1 whitespace-nowrap">
                    Artifacts:
                  </span>
                  {bundle.artifacts.map((artifact) => {
                    const isVisible = visibility[artifact.id];
                    return (
                      <button
                        key={artifact.id}
                        type="button"
                        data-testid={`toggle-artifact-${artifact.id}`}
                        aria-pressed={isVisible}
                        onClick={() => handleToggleArtifact(artifact.id)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium whitespace-nowrap shrink-0 ${
                          isVisible
                            ? 'bg-sky-600 border-sky-600 text-white hover:bg-sky-500'
                            : 'bg-white dark:bg-slate-800 border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {isVisible ? (
                          <Eye className="w-3.5 h-3.5 shrink-0" />
                        ) : (
                          <EyeOff className="w-3.5 h-3.5 shrink-0" />
                        )}
                        <span>{artifact.label}</span>
                        <span
                          className={`font-mono tabular-nums text-[11px] ${
                            isVisible ? 'text-sky-100' : 'text-slate-400 dark:text-slate-500'
                          }`}
                        >
                          ({artifact.lineCount}L)
                        </span>
                      </button>
                    );
                  })}
                </div>

                {hiddenCount > 0 && (
                  <button
                    type="button"
                    onClick={handleShowAllArtifacts}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium text-sky-600 dark:text-sky-400 hover:bg-sky-50 dark:hover:bg-sky-950/50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Show All</span>
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Code Preview Window */}
            <div className="flex-1 min-h-0 flex flex-col px-6 py-4 overflow-hidden">
              <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 bg-slate-900 border-b border-slate-800 shrink-0">
                  <div className="flex items-center gap-2 text-xs text-slate-300 min-w-0">
                    <span className="font-semibold text-slate-100 whitespace-nowrap">
                      Interactive Artifact Preview
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <span
                      data-testid="preview-visible-count"
                      className="font-mono tabular-nums text-slate-400 whitespace-nowrap"
                    >
                      {bundle.visibleArtifacts.length} of {bundle.artifacts.length} visible
                    </span>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <div
                      role="group"
                      aria-label="Preview layout mode"
                      className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-800 border border-slate-700"
                    >
                      <button
                        type="button"
                        aria-pressed={previewLayout === 'stacked'}
                        onClick={() => setPreviewLayout('stacked')}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          previewLayout === 'stacked'
                            ? 'bg-slate-950 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        All Visible
                      </button>
                      <button
                        type="button"
                        aria-pressed={previewLayout === 'tabbed'}
                        onClick={() => setPreviewLayout('tabbed')}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          previewLayout === 'tabbed'
                            ? 'bg-slate-950 text-white'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Single Tab
                      </button>
                    </div>

                    <button
                      type="button"
                      disabled={bundle.visibleArtifacts.length === 0}
                      onClick={() => handleCopyText('all-bundle', bundle.combinedMarkdown)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none text-[11px] font-medium text-slate-200 transition-colors whitespace-nowrap shrink-0"
                    >
                      {copiedId === 'all-bundle' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied Preview</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy Preview</span>
                        </>
                      )}
                    </button>
                  </div>
                </div>

                {previewLayout === 'tabbed' && bundle.visibleArtifacts.length > 0 && (
                  <div
                    role="tablist"
                    aria-label="Visible export artifacts"
                    className="flex items-center gap-1 px-3 py-1.5 bg-slate-900/80 border-b border-slate-800 overflow-x-auto shrink-0"
                  >
                    {bundle.visibleArtifacts.map((artifact) => {
                      const isActive = activeSingleArtifact?.id === artifact.id;
                      return (
                        <button
                          key={artifact.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setFocusedTabId(artifact.id)}
                          className={`px-3 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            isActive
                              ? 'bg-sky-600 text-white'
                              : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800'
                          }`}
                        >
                          {artifact.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {bundle.visibleArtifacts.length === 0 ? (
                  <div
                    data-testid="export-preview-empty-state"
                    className="flex-1 flex flex-col items-center justify-center p-8 text-center space-y-3 bg-slate-950"
                  >
                    <EyeOff className="w-6 h-6 text-slate-500" />
                    <div className="space-y-1 max-w-md">
                      <p className="text-sm font-medium text-slate-200">
                        All generated artifacts are currently hidden
                      </p>
                      <p className="text-xs text-slate-400">
                        Toggle at least one artifact above (Archify Docs, Terraform HCL, Python
                        Diagrams, or Graphviz DOT) to preview and enable bundle download.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleShowAllArtifacts}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      <span>Show All Artifacts</span>
                    </button>
                  </div>
                ) : previewLayout === 'tabbed' && activeSingleArtifact ? (
                  <div className="flex-1 min-h-0 flex flex-col">
                    {renderArtifactBlock(activeSingleArtifact, true)}
                  </div>
                ) : (
                  <div className="flex-1 min-h-0 overflow-y-auto">
                    {bundle.visibleArtifacts.map((artifact) =>
                      renderArtifactBlock(artifact, false),
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ================================================================= */}
        {/* MODE 1B: STANDALONE DOT / GRAPHVIZ EXPORT (.dot)                  */}
        {/* ================================================================= */}
        {exportFormat === 'dot-graphviz' && (
          <div
            data-testid="dot-graphviz-export-panel"
            className="flex-1 min-h-0 flex flex-col overflow-hidden"
          >
            {/* DOT Graphviz Layout Controls */}
            <div className="px-6 py-4 space-y-3 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-4 text-xs">
                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="dot-rankdir-select"
                      className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
                    >
                      Direction
                    </label>
                    <select
                      id="dot-rankdir-select"
                      data-testid="dot-rankdir-select"
                      value={dotOptions.rankdir}
                      onChange={(e) =>
                        setDotOptions((prev) => ({
                          ...prev,
                          rankdir: e.target.value as DotRankDirection,
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="LR">Left → Right (LR)</option>
                      <option value="TB">Top → Bottom (TB)</option>
                    </select>
                  </div>

                  <div className="flex items-center gap-2">
                    <label
                      htmlFor="dot-splines-select"
                      className="font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap"
                    >
                      Edges
                    </label>
                    <select
                      id="dot-splines-select"
                      data-testid="dot-splines-select"
                      value={dotOptions.splines}
                      onChange={(e) =>
                        setDotOptions((prev) => ({
                          ...prev,
                          splines: e.target.value as DotSplineRouting,
                        }))
                      }
                      className="px-2.5 py-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                    >
                      <option value="ortho">Orthogonal</option>
                      <option value="polyline">Polyline</option>
                      <option value="curved">Curved</option>
                    </select>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-4 text-xs text-slate-700 dark:text-slate-300">
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="dot-cluster-toggle"
                      checked={dotOptions.groupByProvider}
                      onChange={(e) =>
                        setDotOptions((prev) => ({
                          ...prev,
                          groupByProvider: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Provider Clusters</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="dot-telemetry-toggle"
                      checked={dotOptions.includeTelemetryAndCost}
                      onChange={(e) =>
                        setDotOptions((prev) => ({
                          ...prev,
                          includeTelemetryAndCost: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Latency &amp; Cost Labels</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid="dot-tags-toggle"
                      checked={dotOptions.includeMetadataTags}
                      onChange={(e) =>
                        setDotOptions((prev) => ({
                          ...prev,
                          includeMetadataTags: e.target.checked,
                        }))
                      }
                      className="rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                    />
                    <span>Metadata Tags</span>
                  </label>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200/80 dark:border-slate-800 text-[11px] font-mono text-slate-500 dark:text-slate-400">
                <span>
                  Compatible with Graphviz CLI (<code>dot</code>, <code>neato</code>, <code>fdp</code>), GraphvizOnline, Edotor, and VS Code Graphviz Preview.
                </span>
                <span className="text-slate-700 dark:text-slate-300">
                  dot -Tsvg {dotExport.filename} -o architecture.svg
                </span>
              </div>
            </div>

            {/* Live Graphviz DOT Source Preview */}
            <div className="flex-1 min-h-0 flex flex-col px-6 py-4 overflow-hidden">
              <div className="flex-1 min-h-0 flex flex-col rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 overflow-hidden">
                <div className="flex items-center justify-between gap-3 px-3.5 py-2 bg-slate-900 border-b border-slate-800 shrink-0">
                  <div className="flex items-center gap-2 text-xs min-w-0">
                    <span className="font-semibold text-slate-100 whitespace-nowrap">
                      Graphviz DOT Topology
                    </span>
                    <span aria-hidden="true" className="text-slate-600">
                      ·
                    </span>
                    <code className="font-mono text-[11px] text-sky-400 truncate">
                      {dotExport.filename}
                    </code>
                    <span aria-hidden="true" className="text-slate-600 hidden sm:inline">
                      ·
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-slate-400 whitespace-nowrap hidden sm:inline">
                      {dotExport.nodeCount} nodes · {dotExport.edgeCount} edges
                      {dotExport.clusterCount > 0 ? ` · ${dotExport.clusterCount} clusters` : ''}
                    </span>
                  </div>

                  <button
                    type="button"
                    data-testid="export-dot-copy-btn"
                    onClick={() => handleCopyText('dot-graphviz', dotExport.dotContent)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-medium text-slate-300 hover:text-white hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    {copiedId === 'dot-graphviz' ? (
                      <>
                        <Check className="w-3 h-3 text-emerald-400" />
                        <span>Copied DOT</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy DOT</span>
                      </>
                    )}
                  </button>
                </div>

                <pre
                  data-testid="export-dot-preview-code"
                  className="flex-1 p-4 bg-slate-950 text-slate-200 font-mono text-[11px] leading-relaxed overflow-auto"
                >
                  {dotExport.dotContent}
                </pre>
              </div>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MODE 2: PDF EXECUTIVE SUMMARY (Health + Cost + Visual Snapshot)   */}
        {/* ================================================================= */}
        {exportFormat === 'pdf-summary' && (
          <div
            data-testid="pdf-executive-summary-preview"
            className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50 dark:bg-slate-950"
          >
            {pdfError && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{pdfError}</span>
              </div>
            )}

            {/* Executive KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Health Score
                </div>
                <div className={`mt-1 text-xl font-bold font-mono tabular-nums ${healthScoreColorClass}`}>
                  {executiveModel.overallHealthScore}/100
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {executiveModel.postureLabel}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Monthly Spend
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {formatUsd(executiveModel.kpis.totalMonthlyCostUsd)}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {formatUsd(executiveModel.kpis.projectedAnnualCostUsd)}/yr projected
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  End-to-End P99
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {executiveModel.kpis.endToEndP99Ms}ms
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {executiveModel.kpis.availabilityPct.toFixed(2)}% SLA @{' '}
                  {executiveModel.kpis.targetRps.toLocaleString()} RPS
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Topology Scope
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {executiveModel.kpis.nodeCount} Nodes
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {executiveModel.kpis.edgeCount} links · {executiveModel.kpis.totalReplicas}x replicas
                </div>
              </div>
            </div>

            {/* Embedded Visual Canvas Snapshot Preview */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Visual Architecture Canvas Snapshot (Included on Page 1)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  2x DPI Vector Render · Cloud Zones + Connectors
                </span>
              </div>
              <div className="p-3 bg-slate-100/70 dark:bg-slate-950/70">
                {snapshotSvgDataUrl && (
                  <img
                    src={snapshotSvgDataUrl}
                    alt={`${blueprint.name} visual canvas snapshot`}
                    data-testid="pdf-canvas-snapshot-img"
                    className="w-full h-auto rounded border border-slate-200 dark:border-slate-800 bg-slate-50"
                  />
                )}
              </div>
            </section>

            {/* Well-Architected Health Pillars + Cost Breakdown Side-by-Side */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {/* Well-Architected Health Score Pillars */}
              <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Well-Architected Health Pillars (Page 2)
                  </h3>
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    {executiveModel.healthSource === 'llm-audit'
                      ? 'LLM Audited'
                      : 'Deterministic Baseline'}
                  </span>
                </div>

                <div className="space-y-2.5">
                  {[
                    executiveModel.pillars.security,
                    executiveModel.pillars.reliability,
                    executiveModel.pillars.costOptimization,
                  ].map((pillar) => (
                    <div
                      key={pillar.label}
                      className="p-2.5 rounded-md bg-slate-50 dark:bg-slate-950/60 border border-slate-200/80 dark:border-slate-800 space-y-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800 dark:text-slate-200">
                          {pillar.label}
                        </span>
                        <span className="font-mono tabular-nums font-bold text-slate-900 dark:text-slate-100">
                          {pillar.score}/100
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-400">
                        {pillar.bullets[0] || pillar.summary}
                      </p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Provider & Regional Budget Cost Breakdown */}
              <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Cost Breakdown &amp; Regional Caps (Page 2)
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {executiveModel.budgetAlerts.length} over-budget alert
                    {executiveModel.budgetAlerts.length === 1 ? '' : 's'}
                  </span>
                </div>

                <div className="space-y-1.5 text-xs">
                  {executiveModel.providerBreakdown.map((prov) => (
                    <div
                      key={prov.provider}
                      className="flex items-center justify-between py-1 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      <span className="text-slate-700 dark:text-slate-300 font-medium">
                        {prov.label}{' '}
                        <span className="text-[11px] text-slate-500 font-mono">
                          ({prov.nodeCount} nodes)
                        </span>
                      </span>
                      <span className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                        {formatUsd(prov.monthlyCostUsd)}/mo ({prov.sharePct}%)
                      </span>
                    </div>
                  ))}
                </div>

                {executiveModel.regionalBreakdown.length > 0 && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-1 text-[11px] font-mono tabular-nums">
                    {executiveModel.regionalBreakdown.slice(0, 4).map((reg) => (
                      <div key={reg.region} className="flex items-center justify-between">
                        <span className="text-slate-600 dark:text-slate-400">{reg.region}</span>
                        <span
                          className={
                            reg.exceeded
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-emerald-600 dark:text-emerald-400'
                          }
                        >
                          {formatUsd(reg.monthlyCostUsd)} / {formatUsd(reg.budgetLimitUsd)}
                          {reg.exceeded ? ` (+${formatUsd(reg.overageUsd)})` : ' OK'}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MODE 3: SIDE-BY-SIDE VISUAL PDF COMPARISON REPORT                 */}
        {/* ================================================================= */}
        {exportFormat === 'pdf-comparison' && (
          <div
            data-testid="pdf-comparison-preview"
            className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50 dark:bg-slate-950"
          >
            {pdfError && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{pdfError}</span>
              </div>
            )}

            {/* Baseline Selector + Live Diff Summary Bar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 min-w-0">
                <label
                  htmlFor="export-comparison-baseline"
                  className="text-xs font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  Baseline Version
                </label>
                <select
                  id="export-comparison-baseline"
                  data-testid="export-comparison-baseline-select"
                  value={activeBaselineSnapshot.id}
                  onChange={(e) => onSelectBaselineId(e.target.value)}
                  className="px-3 py-1.5 rounded-md bg-white dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500 min-w-[270px] max-w-full"
                >
                  {comparableVersions.length > 0 ? (
                    comparableVersions.map((ver) => (
                      <option key={ver.id} value={ver.id}>
                        [{ver.category.toUpperCase()}] {ver.label}
                      </option>
                    ))
                  ) : (
                    <option value={activeBaselineSnapshot.id}>
                      {activeBaselineSnapshot.label}
                    </option>
                  )}
                </select>
              </div>

              <div
                data-testid="export-comparison-diff-summary"
                className="flex flex-wrap items-center gap-2.5 text-xs font-mono tabular-nums"
              >
                <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                  +{comparisonModel.diff.addedCount} added
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-semibold text-amber-600 dark:text-amber-400">
                  ~{comparisonModel.diff.modifiedCount} modified
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="font-semibold text-rose-600 dark:text-rose-400">
                  -{comparisonModel.diff.removedCount} removed
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                  ·
                </span>
                <span className="text-slate-600 dark:text-slate-400">
                  {comparisonModel.diff.unchangedCount} unchanged
                </span>
              </div>
            </div>

            {/* 4-Card Side-by-Side KPI Delta Strip */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Monthly Spend Delta
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    comparisonModel.deltas.monthlyCostDeltaUsd > 0
                      ? 'text-rose-600 dark:text-rose-400'
                      : comparisonModel.deltas.monthlyCostDeltaUsd < 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {comparisonModel.deltas.monthlyCostDeltaUsd > 0 ? '+' : comparisonModel.deltas.monthlyCostDeltaUsd < 0 ? '-' : ''}
                  {formatUsd(Math.abs(comparisonModel.deltas.monthlyCostDeltaUsd))}/mo
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  {formatUsd(comparisonModel.baselineCost.totalMonthlyCostUsd)} &rarr;{' '}
                  {formatUsd(comparisonModel.currentCost.totalMonthlyCostUsd)}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  End-to-End P99 Delta
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    comparisonModel.deltas.p99DeltaMs > 0
                      ? 'text-amber-600 dark:text-amber-400'
                      : comparisonModel.deltas.p99DeltaMs < 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {comparisonModel.deltas.p99DeltaMs > 0 ? '+' : ''}
                  {comparisonModel.deltas.p99DeltaMs}ms
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  {comparisonModel.baselinePerf.endToEndP99Ms}ms &rarr;{' '}
                  {comparisonModel.currentPerf.endToEndP99Ms}ms @{' '}
                  {comparisonModel.targetRps.toLocaleString()} RPS
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Topology &amp; Replicas
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {comparisonModel.currentBlueprint.nodes.length} Nodes{' '}
                  <span className="text-sm font-semibold text-slate-500 dark:text-slate-400">
                    ({comparisonModel.deltas.nodeCountDelta >= 0 ? '+' : ''}
                    {comparisonModel.deltas.nodeCountDelta})
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  {comparisonModel.baselineCost.totalReplicas}x &rarr;{' '}
                  {comparisonModel.currentCost.totalReplicas}x replicas
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Compliance &amp; SLA
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                  {comparisonModel.currentCompliance.scorePct}%{' '}
                  <span
                    className={`text-sm font-semibold ${
                      comparisonModel.deltas.complianceScoreDeltaPct > 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : comparisonModel.deltas.complianceScoreDeltaPct < 0
                          ? 'text-rose-600 dark:text-rose-400'
                          : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    ({comparisonModel.deltas.complianceScoreDeltaPct >= 0 ? '+' : ''}
                    {comparisonModel.deltas.complianceScoreDeltaPct}%)
                  </span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                  SLA {comparisonModel.baselinePerf.availabilityPct.toFixed(2)}% &rarr;{' '}
                  {comparisonModel.currentPerf.availabilityPct.toFixed(2)}%
                </div>
              </div>
            </div>

            {/* Live Side-by-Side Visual Blueprint Comparison Preview */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Side-by-Side Visual Architecture Comparison (Included on Page 1)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Baseline (Left) vs. Current (Right) · 2x DPI Vector Render
                </span>
              </div>
              <div className="p-3 bg-slate-100/70 dark:bg-slate-950/70">
                {comparisonSvgDataUrl && (
                  <img
                    src={comparisonSvgDataUrl}
                    alt={`Side-by-side comparison of ${activeBaselineSnapshot.label} vs ${blueprint.name}`}
                    data-testid="pdf-comparison-snapshot-img"
                    className="w-full h-auto rounded border border-slate-200 dark:border-slate-800 bg-slate-50"
                  />
                )}
              </div>
            </section>

            {/* Page 2 Preview: Component Change Ledger & Provider Spend Delta */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <section
                data-testid="pdf-comparison-change-ledger"
                className="lg:col-span-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
              >
                <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                  <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Component Change Ledger (Page 2)
                  </h3>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {comparisonModel.changedNodes.length} component diff
                    {comparisonModel.changedNodes.length === 1 ? '' : 's'} ·{' '}
                    {comparisonModel.changedEdges.length} link diff
                    {comparisonModel.changedEdges.length === 1 ? '' : 's'}
                  </span>
                </div>

                {comparisonModel.changedNodes.length === 0 ? (
                  <div className="px-4 py-6 text-xs text-slate-600 dark:text-slate-400">
                    Selected baseline matches the current blueprint with zero component differences.
                    Switch to an earlier timeline milestone or checkpoint above to inspect structural diffs.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[10px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-2 pl-4 pr-2">Status</th>
                          <th className="py-2 px-2">Component</th>
                          <th className="py-2 px-2">Before &rarr; After</th>
                          <th className="py-2 pl-2 pr-4 text-right">Cost Delta</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                        {comparisonModel.changedNodes.slice(0, 8).map((entry) => {
                          const statusTone =
                            entry.status === 'added'
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : entry.status === 'removed'
                                ? 'text-rose-700 dark:text-rose-400'
                                : 'text-amber-700 dark:text-amber-400';
                          const detailText =
                            entry.status === 'modified' && entry.changes.length > 0
                              ? entry.changes
                                  .slice(0, 2)
                                  .map((c) => `${c.label}: ${c.before} -> ${c.after}`)
                                  .join(' · ')
                              : entry.summaryLabel;
                          return (
                            <tr key={entry.nodeId}>
                              <td className={`py-2 pl-4 pr-2 font-mono text-[11px] font-bold uppercase ${statusTone}`}>
                                {entry.status}
                              </td>
                              <td className="py-2 px-2 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {entry.nodeName}
                              </td>
                              <td className="py-2 px-2 text-[11px] font-mono text-slate-600 dark:text-slate-400">
                                {detailText}
                              </td>
                              <td
                                className={`py-2 pl-2 pr-4 text-right font-mono tabular-nums font-semibold whitespace-nowrap ${
                                  entry.monthlyCostDeltaUsd > 0
                                    ? 'text-rose-600 dark:text-rose-400'
                                    : entry.monthlyCostDeltaUsd < 0
                                      ? 'text-emerald-600 dark:text-emerald-400'
                                      : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {entry.monthlyCostDeltaUsd > 0 ? '+' : entry.monthlyCostDeltaUsd < 0 ? '-' : ''}
                                {formatUsd(Math.abs(entry.monthlyCostDeltaUsd))}/mo
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-4 space-y-3">
                <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Provider Spend Delta (Page 2)
                </h3>
                <div className="space-y-2 text-xs">
                  {comparisonModel.providerComparison.map((row) => (
                    <div
                      key={row.provider}
                      className="flex items-center justify-between gap-2 py-1 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-800 dark:text-slate-200 truncate">
                          {row.shortLabel}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {formatUsd(row.baselineMonthlyUsd)} &rarr; {formatUsd(row.currentMonthlyUsd)}
                        </div>
                      </div>
                      <span
                        className={`font-mono tabular-nums font-semibold whitespace-nowrap ${
                          row.monthlyDeltaUsd > 0
                            ? 'text-rose-600 dark:text-rose-400'
                            : row.monthlyDeltaUsd < 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {row.monthlyDeltaUsd > 0 ? '+' : row.monthlyDeltaUsd < 0 ? '-' : ''}
                        {formatUsd(Math.abs(row.monthlyDeltaUsd))}
                      </span>
                    </div>
                  ))}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* ================================================================= */}
        {/* MODE 5: COMPLIANCE REPORT PDF (Violations + Remediation + History)*/}
        {/* ================================================================= */}
        {exportFormat === 'pdf-compliance' && (
          <div
            data-testid="pdf-compliance-report-preview"
            data-posture-score={compliancePdfModel.overallPostureScorePct}
            data-active-violations={compliancePdfModel.totalActiveViolations}
            className="flex-1 min-h-0 overflow-y-auto px-6 py-5 space-y-5 bg-slate-50 dark:bg-slate-950"
          >
            {pdfError && (
              <div className="flex items-center gap-2 p-3 rounded-lg border border-rose-500/40 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>{pdfError}</span>
              </div>
            )}

            {/* Compliance Audit KPI Row */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Combined Compliance Posture
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    compliancePdfModel.overallPostureScorePct >= 85
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : compliancePdfModel.overallPostureScorePct >= 60
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-red-600 dark:text-red-400'
                  }`}
                >
                  {compliancePdfModel.overallPostureScorePct}%
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                  {compliancePdfModel.postureStatus}
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Data Sovereignty &amp; KMS
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    compliancePdfModel.dataComplianceScorePct >= 85
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {compliancePdfModel.dataComplianceScorePct}%
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {compliancePdfModel.crossBorderTransferCount} cross-border ·{' '}
                  {compliancePdfModel.unencryptedFindingCount} enc findings
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Active Policy Violations
                </div>
                <div
                  className={`mt-1 text-xl font-bold font-mono tabular-nums ${
                    compliancePdfModel.criticalViolationCount > 0
                      ? 'text-red-600 dark:text-red-400'
                      : compliancePdfModel.warningViolationCount > 0
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {compliancePdfModel.totalActiveViolations} Open
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {compliancePdfModel.criticalViolationCount} critical ·{' '}
                  {compliancePdfModel.warningViolationCount} advisory
                </div>
              </div>

              <div className="p-3.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  Control Remediation
                </div>
                <div className="mt-1 text-xl font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400">
                  {compliancePdfModel.passingControlsCount}/
                  {compliancePdfModel.totalControlsEvaluated} Passing
                </div>
                <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {compliancePdfModel.remediatedControlsCount} remediated since baseline
                </div>
              </div>
            </div>

            {/* Embedded Posture History & Data Residency Vector Graphic */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Compliance Posture History &amp; Cross-Country Data Corridors (Page 1 Visual)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  {compliancePdfModel.activeCountriesSummary}
                </span>
              </div>
              <div className="p-3 bg-slate-100/70 dark:bg-slate-950/70">
                {compliancePostureSvgDataUrl && (
                  <img
                    src={compliancePostureSvgDataUrl}
                    alt="Compliance posture history and data residency visual"
                    data-testid="pdf-compliance-posture-svg-img"
                    className="w-full h-auto rounded border border-slate-200 dark:border-slate-800 bg-slate-50"
                  />
                )}
              </div>
            </section>

            {/* Active Policy, Budget & Data Compliance Violations Ledger */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Active Policy, Budget &amp; Data Sovereignty Violations ({compliancePdfModel.findings.length})
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Infrastructure Policy · GDPR Residency · KMS &amp; TLS Encryption
                </span>
              </div>

              {compliancePdfModel.findings.length === 0 ? (
                <div className="p-5 flex items-center gap-2.5 text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    Zero active policy, data residency, encryption, or budget violations detected - blueprint is Audit-Ready.
                  </span>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table
                    data-testid="pdf-compliance-violations-table"
                    className="w-full text-left border-collapse text-xs"
                  >
                    <thead>
                      <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                        <th className="py-2.5 px-4 font-medium w-28">Rule</th>
                        <th className="py-2.5 px-3 font-medium w-40">Remediation Status</th>
                        <th className="py-2.5 px-3 font-medium">Violation &amp; Affected Components</th>
                        <th className="py-2.5 px-3 font-medium w-36">Jurisdiction</th>
                        <th className="py-2.5 px-4 font-medium">Required Remediation</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
                      {compliancePdfModel.findings.map((finding) => (
                        <tr
                          key={finding.id}
                          className="hover:bg-slate-50 dark:hover:bg-slate-800/40"
                        >
                          <td className="py-2.5 px-4 font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {finding.ruleCode}
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] whitespace-nowrap">
                            <span
                              className={
                                finding.severity === 'critical'
                                  ? 'text-red-600 dark:text-red-400 font-semibold'
                                  : 'text-amber-600 dark:text-amber-400 font-semibold'
                              }
                            >
                              {finding.statusLabel}
                            </span>
                          </td>
                          <td className="py-2.5 px-3">
                            <div className="font-medium text-slate-900 dark:text-slate-100">
                              {finding.title}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                              {finding.domain}
                              {finding.affectedComponents.length > 0
                                ? ` · ${finding.affectedComponents.join(', ')}`
                                : ''}
                            </div>
                          </td>
                          <td className="py-2.5 px-3 font-mono text-[11px] text-slate-700 dark:text-slate-300 whitespace-nowrap">
                            {finding.jurisdictionNote}
                          </td>
                          <td className="py-2.5 px-4 text-slate-600 dark:text-slate-300 leading-snug">
                            {finding.remediationAction}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Compliance Posture History Table */}
            <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
              <div className="flex items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
                <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  Compliance Posture History ({compliancePdfModel.postureHistory.length} Versions)
                </span>
                <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  Chronological audit trail across checkpoints &amp; rollout stages
                </span>
              </div>
              <div className="overflow-x-auto">
                <table
                  data-testid="pdf-compliance-history-table"
                  className="w-full text-left border-collapse text-xs"
                >
                  <thead>
                    <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                      <th className="py-2 px-4 font-medium">Blueprint Snapshot</th>
                      <th className="py-2 px-3 font-medium">Timestamp</th>
                      <th className="py-2 px-3 font-medium text-right">Infra Policy</th>
                      <th className="py-2 px-3 font-medium text-right">Data Sovereignty</th>
                      <th className="py-2 px-3 font-medium text-right">Combined Score</th>
                      <th className="py-2 px-4 font-medium text-right">Violations</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono tabular-nums">
                    {compliancePdfModel.postureHistory.map((row) => (
                      <tr
                        key={row.snapshotId}
                        className={
                          row.category === 'current'
                            ? 'bg-sky-50/40 dark:bg-sky-950/20 font-semibold'
                            : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                        }
                      >
                        <td className="py-2 px-4 font-sans text-slate-900 dark:text-slate-100">
                          {row.versionLabel}
                        </td>
                        <td className="py-2 px-3 text-slate-500 dark:text-slate-400">
                          {row.timestampShort}
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                          {row.infraComplianceScorePct}%
                        </td>
                        <td className="py-2 px-3 text-right text-slate-700 dark:text-slate-300">
                          {row.dataComplianceScorePct}%
                        </td>
                        <td className="py-2 px-3 text-right text-slate-900 dark:text-slate-100">
                          {row.combinedPostureScorePct}%
                          {row.deltaFromPriorPct !== 0 && (
                            <span
                              className={`ml-1.5 text-[11px] ${
                                row.deltaFromPriorPct > 0
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-red-600 dark:text-red-400'
                              }`}
                            >
                              ({row.deltaFromPriorPct > 0 ? '+' : ''}
                              {row.deltaFromPriorPct}%)
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-4 text-right text-slate-600 dark:text-slate-400">
                          {row.criticalViolations} crit · {row.warningViolations} warn
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          </div>
        )}

        {/* Modal Footer */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-6 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/60 shrink-0">
          {exportFormat === 'bundle' ? (
            <div
              data-testid="export-footer-summary"
              className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums"
            >
              <span>
                {bundle.visibleArtifacts.length} artifact
                {bundle.visibleArtifacts.length === 1 ? '' : 's'}
              </span>
              <span aria-hidden="true">·</span>
              <span>{bundle.totalLines} lines</span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(bundle.totalBytes)}</span>
              <span aria-hidden="true" className="hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                {bundle.downloadFilename}
              </span>
            </div>
          ) : exportFormat === 'dot-graphviz' ? (
            <div
              data-testid="export-dot-footer-summary"
              className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums"
            >
              <span>Graphviz DOT ({dotOptions.rankdir})</span>
              <span aria-hidden="true">·</span>
              <span>
                {dotExport.nodeCount} nodes / {dotExport.edgeCount} edges
              </span>
              <span aria-hidden="true">·</span>
              <span>{formatBytes(dotExport.byteSize)}</span>
              <span aria-hidden="true" className="hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                {dotExport.filename}
              </span>
            </div>
          ) : exportFormat === 'pdf-summary' ? (
            <div
              data-testid="export-pdf-footer-summary"
              className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums"
            >
              <span>2-page A4 Landscape PDF</span>
              <span aria-hidden="true">·</span>
              <span>Health {executiveModel.overallHealthScore}/100</span>
              <span aria-hidden="true">·</span>
              <span>{formatUsd(executiveModel.kpis.totalMonthlyCostUsd)}/mo</span>
              <span aria-hidden="true" className="hidden md:inline">
                ·
              </span>
              <span className="hidden md:inline text-slate-500 dark:text-slate-400">
                Includes Visual Canvas Snapshot
              </span>
            </div>
          ) : exportFormat === 'pdf-compliance' ? (
            <div
              data-testid="export-compliance-pdf-footer-summary"
              className="flex flex-wrap items-center gap-2 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums"
            >
              <span>2-page A4 Landscape PDF</span>
              <span aria-hidden="true">·</span>
              <span>Posture {compliancePdfModel.overallPostureScorePct}%</span>
              <span aria-hidden="true">·</span>
              <span>{compliancePdfModel.totalActiveViolations} active violations</span>
              <span aria-hidden="true" className="hidden lg:inline">
                ·
              </span>
              <span className="hidden lg:inline text-slate-500 dark:text-slate-400">
                {compliancePdfModel.passingControlsCount}/
                {compliancePdfModel.totalControlsEvaluated} controls passing
              </span>
            </div>
          ) : (
            <div
              data-testid="export-comparison-pdf-footer-summary"
              className="flex items-center gap-2 min-w-0 text-xs text-slate-600 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap overflow-hidden"
            >
              <span className="shrink-0">2-page A4 Landscape PDF</span>
              <span aria-hidden="true" className="shrink-0">
                ·
              </span>
              <span className="shrink-0">
                +{comparisonModel.diff.addedCount} / ~{comparisonModel.diff.modifiedCount} / -
                {comparisonModel.diff.removedCount} nodes
              </span>
              <span aria-hidden="true" className="shrink-0">
                ·
              </span>
              <span className="shrink-0">
                {comparisonModel.deltas.monthlyCostDeltaUsd > 0 ? '+' : comparisonModel.deltas.monthlyCostDeltaUsd < 0 ? '-' : ''}
                {formatUsd(Math.abs(comparisonModel.deltas.monthlyCostDeltaUsd))}/mo
              </span>
              <span aria-hidden="true" className="hidden lg:inline shrink-0">
                ·
              </span>
              <span className="hidden lg:inline text-slate-500 dark:text-slate-400 truncate">
                vs. {activeBaselineSnapshot.label}
              </span>
            </div>
          )}

          <div className="flex items-center justify-end gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
            >
              Cancel
            </button>

            <button
              type="button"
              data-testid="export-download-csv-btn"
              onClick={handleDownloadCsvInventory}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-emerald-500/45 bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
              <span>Download CSV Inventory</span>
            </button>

            {constraintsReport && (
              <button
                type="button"
                data-testid="export-download-archify-v2-btn"
                disabled={isExportBlocked}
                onClick={handleDownloadArchifyIrV2}
                title="Export pc_sitemap / ArchifyIR v2 JSON with resource-constraint annotations"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-sky-500/45 bg-sky-50 dark:bg-sky-950/50 hover:bg-sky-100 dark:hover:bg-sky-900/60 disabled:opacity-40 disabled:pointer-events-none text-sky-700 dark:text-sky-300 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5 shrink-0" />
                <span>Export ArchifyIR v2 (.json)</span>
              </button>
            )}

            {isExportBlocked && (
              <div
                data-testid="export-strict-gate-blocker"
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-red-500/60 bg-red-500/15 text-red-700 dark:text-red-300 text-[11px] font-semibold"
              >
                <span>Strict Gate: {blockedViolations.length} Quota Violation(s)</span>
                {onWaiveConstraint && blockedViolations[0] && (
                  <button
                    type="button"
                    data-testid="export-waive-first-btn"
                    onClick={() =>
                      onWaiveConstraint(
                        blockedViolations[0].nodeId,
                        blockedViolations[0].ruleCode,
                        'Waived in Export Modal',
                      )
                    }
                    className="px-2 py-0.5 rounded bg-red-600 text-white hover:bg-red-500 text-[10px]"
                  >
                    Waive {blockedViolations[0].ruleCode}
                  </button>
                )}
              </div>
            )}

            {exportFormat === 'bundle' ? (
              <button
                type="button"
                data-testid="export-download-bundle-btn"
                disabled={bundle.visibleArtifacts.length === 0 || isExportBlocked}
                onClick={handleDownloadBundle}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-40 disabled:pointer-events-none text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Download className="w-3.5 h-3.5" />
                <span>
                  {bundle.visibleArtifacts.length > 0
                    ? `Download Bundle (${bundle.visibleArtifacts.length})`
                    : 'Select Artifacts to Download'}
                </span>
              </button>
            ) : exportFormat === 'dot-graphviz' ? (
              <button
                type="button"
                data-testid="export-download-dot-btn"
                onClick={handleDownloadDotFile}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                <Share2 className="w-3.5 h-3.5" />
                <span>Download DOT / Graphviz (.dot)</span>
              </button>
            ) : exportFormat === 'pdf-summary' ? (
              <button
                type="button"
                data-testid="export-download-pdf-btn"
                disabled={generatingPdf}
                onClick={handleDownloadPdfSummary}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {generatingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating PDF...</span>
                  </>
                ) : (
                  <>
                    <FileText className="w-3.5 h-3.5" />
                    <span>Download PDF Executive Summary</span>
                  </>
                )}
              </button>
            ) : exportFormat === 'pdf-compliance' ? (
              <button
                type="button"
                data-testid="export-download-compliance-pdf-btn"
                disabled={generatingPdf}
                onClick={handleDownloadCompliancePdf}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {generatingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating Compliance PDF...</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Download Compliance Report PDF</span>
                  </>
                )}
              </button>
            ) : (
              <button
                type="button"
                data-testid="export-download-comparison-pdf-btn"
                disabled={generatingPdf}
                onClick={handleDownloadPdfComparison}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                {generatingPdf ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Generating Comparison PDF...</span>
                  </>
                ) : (
                  <>
                    <GitCompare className="w-3.5 h-3.5" />
                    <span>Download Side-by-Side Comparison PDF</span>
                  </>
                )}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
