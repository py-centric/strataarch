import React, { useState } from 'react';
import { ArchitectureBlueprint, DeploymentEnvironment } from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { formatUsd } from '../engine/costCalculator';
import {
  ArchitectureSpecInput,
  GeneratedArchitectureCandidate,
  SPEC_REQUIREMENT_PRESETS,
  SpecAvailabilityTarget,
  SpecComplianceLevel,
  validateArchitectureSpecInput,
} from '../engine/specArchitectureGenerator';
import { generateArchitecturesFromSpec } from '../services/cloudAndHealthClient';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  GitCompare,
  Layers,
  Loader2,
  Wand2,
} from 'lucide-react';

interface SpecArchitectViewProps {
  currentBlueprint: ArchitectureBlueprint;
  onLoadCandidate: (blueprint: ArchitectureBlueprint, targetRps: number) => void;
  onCompareCandidateInDiff: (blueprint: ArchitectureBlueprint, targetRps: number) => void;
}

const ALL_ENVIRONMENTS: readonly DeploymentEnvironment[] = [
  'aws',
  'gcp',
  'azure',
  'on-prem',
  'hybrid',
];

const CandidateMiniTopologySvg: React.FC<{ blueprint: ArchitectureBlueprint }> = ({
  blueprint,
}) => {
  const nodes = blueprint.nodes;
  if (nodes.length === 0) return null;

  const nodeW = 160;
  const nodeH = 54;
  const minX = Math.min(...nodes.map((n) => n.x)) - 28;
  const minY = Math.min(...nodes.map((n) => n.y)) - 24;
  const maxX = Math.max(...nodes.map((n) => n.x + nodeW)) + 28;
  const maxY = Math.max(...nodes.map((n) => n.y + nodeH)) + 24;
  const vbW = Math.max(480, maxX - minX);
  const vbH = Math.max(210, maxY - minY);

  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  return (
    <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-950 p-2 overflow-hidden">
      <svg
        viewBox={`${minX} ${minY} ${vbW} ${vbH}`}
        role="img"
        aria-label={`Visual topology preview for ${blueprint.name}`}
        className="w-full h-[148px] block"
      >
        <defs>
          <marker
            id={`spec-arrow-${blueprint.id}`}
            viewBox="0 0 10 10"
            refX="8.5"
            refY="5"
            markerWidth="5.5"
            markerHeight="5.5"
            orient="auto-start-reverse"
          >
            <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
          </marker>
        </defs>

        {blueprint.edges.map((edge) => {
          const src = nodeMap.get(edge.source);
          const dst = nodeMap.get(edge.target);
          if (!src || !dst) return null;
          const x1 = src.x + nodeW;
          const y1 = src.y + nodeH / 2;
          const x2 = dst.x;
          const y2 = dst.y + nodeH / 2;
          const midX = (x1 + x2) / 2;
          const pathD =
            src.x <= dst.x
              ? `M ${x1} ${y1} C ${midX} ${y1}, ${midX} ${y2}, ${x2} ${y2}`
              : `M ${src.x} ${y1} L ${dst.x + nodeW} ${y2}`;
          return (
            <path
              key={edge.id}
              d={pathD}
              fill="none"
              stroke="#64748b"
              strokeWidth={2}
              strokeDasharray={edge.sync ? undefined : '5 4'}
              markerEnd={`url(#spec-arrow-${blueprint.id})`}
            />
          );
        })}

        {nodes.map((node) => {
          const prov = PROVIDER_META[node.provider];
          const label =
            node.name.length > 18 ? `${node.name.slice(0, 17)}…` : node.name;
          return (
            <g key={node.id}>
              <rect
                x={node.x}
                y={node.y}
                width={nodeW}
                height={nodeH}
                rx={7}
                fill="#0f172a"
                stroke={prov.accentHex}
                strokeWidth={2}
              />
              <text
                x={node.x + 10}
                y={node.y + 22}
                fill="#f8fafc"
                fontSize={12}
                fontWeight={600}
                fontFamily="Plus Jakarta Sans, sans-serif"
              >
                {label}
              </text>
              <text
                x={node.x + 10}
                y={node.y + 40}
                fill={prov.accentHex}
                fontSize={10.5}
                fontFamily="JetBrains Mono, monospace"
              >
                {prov.shortLabel} · {node.replicas}x · {node.category}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};

export const SpecArchitectView: React.FC<SpecArchitectViewProps> = ({
  currentBlueprint,
  onLoadCandidate,
  onCompareCandidateInDiff,
}) => {
  const defaultPreset = SPEC_REQUIREMENT_PRESETS[0];
  const [specForm, setSpecForm] = useState<ArchitectureSpecInput>(() => ({
    ...defaultPreset.input,
    preferredProviders: [...defaultPreset.input.preferredProviders],
  }));
  const [activePresetId, setActivePresetId] = useState<string>(defaultPreset.id);
  const [candidates, setCandidates] = useState<GeneratedArchitectureCandidate[]>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [generatedMeta, setGeneratedMeta] = useState<{
    generatedAt: string;
    targetRps: number;
    budgetCapUsd: number;
    latencySlaMs: number;
  } | null>(null);

  const handleApplyPreset = (presetId: string) => {
    const found = SPEC_REQUIREMENT_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setActivePresetId(found.id);
    setError(null);
    setSpecForm({
      ...found.input,
      preferredProviders: [...found.input.preferredProviders],
    });
  };

  const handleToggleProvider = (prov: DeploymentEnvironment) => {
    setSpecForm((prev) => {
      const exists = prev.preferredProviders.includes(prov);
      if (exists && prev.preferredProviders.length === 1) {
        return prev;
      }
      const next = exists
        ? prev.preferredProviders.filter((p) => p !== prov)
        : [...prev.preferredProviders, prov];
      return { ...prev, preferredProviders: next };
    });
  };

  const handleSubmitSpec = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const validation = validateArchitectureSpecInput(specForm);
    if (!validation.valid || !validation.sanitized) {
      setError(validation.error ?? 'Please enter valid specification requirements.');
      return;
    }

    setLoading(true);
    try {
      const res = await generateArchitecturesFromSpec(validation.sanitized);
      setCandidates(res.candidates);
      setGeneratedMeta({
        generatedAt: res.generatedAt,
        targetRps: validation.sanitized.targetRps,
        budgetCapUsd: validation.sanitized.maxMonthlyBudgetUsd,
        latencySlaMs: validation.sanitized.latencySlaP99Ms,
      });
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Failed to synthesize candidate architectures from specification.',
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      data-testid="spec-architect-view"
      className="h-full w-full overflow-y-auto bg-slate-50 dark:bg-slate-950"
    >
      <div className="max-w-[1360px] mx-auto px-6 py-6 space-y-6">
        {/* Specification Input Card */}
        <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden">
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-0.5 max-w-2xl">
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                Architecture from Specification
              </h1>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Define functional requirements, throughput, latency SLAs, budget caps, and cloud
                preferences to synthesize multiple distinct candidate architectures evaluated
                against real queueing and cost models.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <span className="text-xs text-slate-500 dark:text-slate-400 mr-1">
                Example specs:
              </span>
              {SPEC_REQUIREMENT_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  data-testid={`spec-preset-btn-${preset.id}`}
                  onClick={() => handleApplyPreset(preset.id)}
                  className={`px-2.5 py-1.5 rounded-md text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
                    activePresetId === preset.id
                      ? 'bg-slate-900 dark:bg-sky-600 border-slate-900 dark:border-sky-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          <form
            data-testid="spec-architect-form"
            noValidate
            onSubmit={(e) => void handleSubmitSpec(e)}
            className="p-6 space-y-5"
          >
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="spec-title-input"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  System Name
                </label>
                <input
                  id="spec-title-input"
                  data-testid="spec-title-input"
                  type="text"
                  value={specForm.title}
                  onChange={(e) => {
                    setActivePresetId('custom');
                    setSpecForm((prev) => ({ ...prev, title: e.target.value }));
                  }}
                  placeholder="e.g., Global Order Settlement API"
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
                />
              </div>

              <div className="lg:col-span-2 space-y-1.5">
                <span className="block text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Preferred Deployment Environments
                </span>
                <div
                  role="group"
                  aria-label="Preferred Deployment Environments"
                  className="flex flex-wrap items-center gap-2"
                >
                  {ALL_ENVIRONMENTS.map((prov) => {
                    const selected = specForm.preferredProviders.includes(prov);
                    const meta = PROVIDER_META[prov];
                    return (
                      <button
                        key={prov}
                        type="button"
                        data-testid={`spec-provider-toggle-${prov}`}
                        aria-pressed={selected}
                        onClick={() => handleToggleProvider(prov)}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                          selected
                            ? 'bg-sky-600 border-sky-600 text-white'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-slate-400'
                        }`}
                      >
                        <span>{meta.shortLabel}</span>
                        <span
                          className={`font-mono text-[10px] ${
                            selected ? 'text-sky-100' : 'text-slate-400'
                          }`}
                        >
                          ({meta.defaultRegion})
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="spec-body-textarea"
                  className="block text-xs font-semibold text-slate-800 dark:text-slate-200"
                >
                  Functional &amp; Non-Functional Specification
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {specForm.specification.trim().length} / 4000 chars
                </span>
              </div>
              <textarea
                id="spec-body-textarea"
                data-testid="spec-body-textarea"
                rows={3}
                value={specForm.specification}
                onChange={(e) => {
                  setActivePresetId('custom');
                  if (error) setError(null);
                  setSpecForm((prev) => ({ ...prev, specification: e.target.value }));
                }}
                placeholder="Describe workload traffic patterns, data consistency requirements, regional residency rules, async pipelines, and failure recovery expectations..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs leading-relaxed text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-sky-500"
              />
            </div>

            {/* Quantitative Requirements & Action Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 pt-1">
              <div className="space-y-1">
                <label
                  htmlFor="spec-target-rps"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Target Throughput (RPS)
                </label>
                <input
                  id="spec-target-rps"
                  data-testid="spec-target-rps"
                  type="number"
                  min={50}
                  max={100000}
                  step={1}
                  value={specForm.targetRps}
                  onChange={(e) =>
                    setSpecForm((prev) => ({
                      ...prev,
                      targetRps: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="spec-max-budget"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Monthly Budget Cap ($)
                </label>
                <input
                  id="spec-max-budget"
                  data-testid="spec-max-budget"
                  type="number"
                  min={150}
                  max={250000}
                  step={1}
                  value={specForm.maxMonthlyBudgetUsd}
                  onChange={(e) =>
                    setSpecForm((prev) => ({
                      ...prev,
                      maxMonthlyBudgetUsd: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="spec-latency-sla"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Max P99 Latency SLA (ms)
                </label>
                <input
                  id="spec-latency-sla"
                  data-testid="spec-latency-sla"
                  type="number"
                  min={5}
                  max={1000}
                  step={1}
                  value={specForm.latencySlaP99Ms}
                  onChange={(e) =>
                    setSpecForm((prev) => ({
                      ...prev,
                      latencySlaP99Ms: Number(e.target.value) || 0,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono tabular-nums text-slate-900 dark:text-slate-100"
                />
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="spec-availability-select"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Availability Target
                </label>
                <select
                  id="spec-availability-select"
                  data-testid="spec-availability-select"
                  value={specForm.availabilityTarget}
                  onChange={(e) =>
                    setSpecForm((prev) => ({
                      ...prev,
                      availabilityTarget: e.target.value as SpecAvailabilityTarget,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  <option value="99.9%">99.9% (Standard HA)</option>
                  <option value="99.95%">99.95% (Multi-AZ)</option>
                  <option value="99.99%">99.99% (Active-Active)</option>
                </select>
              </div>

              <div className="space-y-1">
                <label
                  htmlFor="spec-compliance-select"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Compliance Posture
                </label>
                <select
                  id="spec-compliance-select"
                  data-testid="spec-compliance-select"
                  value={specForm.complianceLevel}
                  onChange={(e) =>
                    setSpecForm((prev) => ({
                      ...prev,
                      complianceLevel: e.target.value as SpecComplianceLevel,
                    }))
                  }
                  className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
                >
                  <option value="standard">Standard Cloud Security</option>
                  <option value="soc2">SOC2 Type II</option>
                  <option value="pci-dss">PCI-DSS Financial</option>
                  <option value="hipaa-sovereign">HIPAA / Data Sovereign</option>
                </select>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                data-testid="spec-architect-error"
                className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300"
              >
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400">
                Active Studio baseline: <strong>{currentBlueprint.name}</strong> (
                <span className="font-mono tabular-nums">
                  {currentBlueprint.nodes.length} nodes / {currentBlueprint.edges.length} edges
                </span>
                )
              </div>

              <button
                type="submit"
                data-testid="generate-spec-architectures-btn"
                disabled={loading}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-55 disabled:pointer-events-none text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Synthesizing 3 Candidate Topologies...</span>
                  </>
                ) : (
                  <>
                    <Wand2 className="w-4 h-4" />
                    <span>Generate Architectures</span>
                  </>
                )}
              </button>
            </div>
          </form>
        </section>

        {/* Loading Skeleton State */}
        {loading && (
          <section
            data-testid="spec-architect-loading"
            aria-label="Synthesizing candidate architectures"
            className="grid grid-cols-1 lg:grid-cols-3 gap-5"
          >
            {[1, 2, 3].map((slot) => (
              <div
                key={slot}
                className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 animate-pulse"
              >
                <div className="h-4 w-2/3 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-3 w-1/2 rounded bg-slate-200 dark:bg-slate-800" />
                <div className="h-[148px] rounded bg-slate-200 dark:bg-slate-800" />
                <div className="grid grid-cols-2 gap-2">
                  <div className="h-12 rounded bg-slate-200 dark:bg-slate-800" />
                  <div className="h-12 rounded bg-slate-200 dark:bg-slate-800" />
                </div>
                <div className="h-9 rounded bg-slate-200 dark:bg-slate-800" />
              </div>
            ))}
          </section>
        )}

        {/* Empty Initial Guidance State */}
        {!loading && candidates.length === 0 && (
          <section
            data-testid="spec-architect-empty"
            className="rounded-lg border border-dashed border-slate-300 dark:border-slate-800 bg-white/70 dark:bg-slate-900/50 p-8 text-center space-y-2"
          >
            <div className="mx-auto w-9 h-9 rounded-lg bg-sky-500/10 text-sky-600 dark:text-sky-400 flex items-center justify-center">
              <Layers className="w-5 h-5" />
            </div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Multi-Option Architecture Synthesis Ready
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400 max-w-xl mx-auto">
              Submit your specification above to generate three contrasting candidate blueprints -
              low-latency performance mesh, cost-optimized serverless/managed, and fault-isolated
              high-resilience - each scored against M/M/c queueing latency, monthly cloud spend, and
              network policy compliance.
            </p>
          </section>
        )}

        {/* Generated Multi-Option Candidate Comparison Grid */}
        {!loading && candidates.length > 0 && (
          <section data-testid="spec-architect-results" className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                Synthesized Candidate Architectures ({candidates.length} options)
              </div>
              {generatedMeta && (
                <div className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Evaluated @ {generatedMeta.targetRps.toLocaleString()} RPS · Cap{' '}
                  {formatUsd(generatedMeta.budgetCapUsd)}/mo · SLA ≤{generatedMeta.latencySlaMs}ms
                  P99
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
              {candidates.map((cand, idx) => {
                const targetRpsForLoad = generatedMeta?.targetRps ?? specForm.targetRps;
                const indexLabel = String(idx + 1).padStart(2, '0');
                return (
                  <article
                    key={cand.id}
                    data-testid={`spec-candidate-card-${idx}`}
                    className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-3.5">
                      <div className="space-y-1">
                        <div className="text-xs font-mono text-sky-600 dark:text-sky-400">
                          {indexLabel}. {cand.strategyLabel}
                        </div>
                        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                          {cand.blueprint.name}
                        </h3>
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          <span>{cand.blueprint.paradigm}</span>
                          <span aria-hidden="true">·</span>
                          <span>{cand.blueprint.nodes.length} nodes</span>
                          <span aria-hidden="true">·</span>
                          <span>{cand.blueprint.edges.length} links</span>
                          <span aria-hidden="true">·</span>
                          <span className="text-slate-800 dark:text-slate-200 font-semibold">
                            Spec Fit {cand.requirementFitScore}%
                          </span>
                        </div>
                      </div>

                      {/* Visual Topology Preview */}
                      <CandidateMiniTopologySvg blueprint={cand.blueprint} />

                      {/* Quantitative SLA Verification Grid */}
                      <div className="grid grid-cols-2 gap-2.5 pt-1 border-t border-slate-100 dark:border-slate-800/80 text-xs">
                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Est. Monthly Cost
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {formatUsd(cand.estimatedMonthlyCostUsd)}/mo
                          </div>
                          <div
                            className={`text-[11px] inline-flex items-center gap-1 ${
                              cand.meetsBudget
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {cand.meetsBudget ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                                <span>Within budget cap</span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Above budget cap</span>
                              </>
                            )}
                          </div>
                        </div>

                        <div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            Simulated P99 / Availability
                          </div>
                          <div className="font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100">
                            {cand.estimatedP99Ms}ms · {cand.estimatedAvailabilityPct}%
                          </div>
                          <div
                            className={`text-[11px] inline-flex items-center gap-1 ${
                              cand.meetsLatencySla
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-amber-600 dark:text-amber-400'
                            }`}
                          >
                            {cand.meetsLatencySla ? (
                              <>
                                <CheckCircle2 className="w-3 h-3 shrink-0" />
                                <span>Meets P99 SLA</span>
                              </>
                            ) : (
                              <>
                                <AlertTriangle className="w-3 h-3 shrink-0" />
                                <span>Exceeds P99 SLA</span>
                              </>
                            )}
                          </div>
                        </div>
                      </div>

                      <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                        {cand.rationale}
                      </p>

                      {cand.blueprint.tradeoffs.strengths.length > 0 && (
                        <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-400">
                          <div className="font-semibold text-slate-800 dark:text-slate-200">
                            Key Strengths
                          </div>
                          <ul className="list-disc pl-4 space-y-0.5">
                            {cand.blueprint.tradeoffs.strengths.slice(0, 2).map((s, sIdx) => (
                              <li key={sIdx}>{s}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>

                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center gap-2">
                      <button
                        type="button"
                        data-testid={`spec-compare-candidate-btn-${idx}`}
                        onClick={() => onCompareCandidateInDiff(cand.blueprint, targetRpsForLoad)}
                        className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                      >
                        <GitCompare className="w-3.5 h-3.5" />
                        <span>Compare Diff</span>
                      </button>

                      <button
                        type="button"
                        data-testid={`spec-load-candidate-btn-${idx}`}
                        onClick={() => onLoadCandidate(cand.blueprint, targetRpsForLoad)}
                        className="flex-1 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <span>Load into Studio</span>
                        <ArrowRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
