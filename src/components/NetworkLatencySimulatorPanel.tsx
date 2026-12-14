import React from 'react';
import {
  ChaosPresetId,
  NetworkLatencySimulationReport,
} from '../engine/networkLatencySimulator';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { DeploymentEnvironment } from '../types/architecture';
import {
  Activity,
  AlertTriangle,
  Flame,
  Network,
  RotateCcw,
  WifiOff,
} from 'lucide-react';

interface NetworkLatencySimulatorPanelProps {
  report: NetworkLatencySimulationReport;
  onChangeEdgeFault: (
    edgeId: string,
    patch: { addedLatencyMs?: number; packetLossPct?: number },
  ) => void;
  onApplyPreset: (preset: ChaosPresetId) => void;
  onResetAllFaults: () => void;
}

const PROVIDER_TEXT_CLASS: Record<DeploymentEnvironment, string> = {
  aws: 'text-amber-600 dark:text-amber-400',
  azure: 'text-sky-600 dark:text-sky-400',
  gcp: 'text-emerald-600 dark:text-emerald-400',
  'on-prem': 'text-slate-600 dark:text-slate-300',
  hybrid: 'text-teal-600 dark:text-teal-400',
};

export const NetworkLatencySimulatorPanel: React.FC<NetworkLatencySimulatorPanelProps> = ({
  report,
  onChangeEdgeFault,
  onApplyPreset,
  onResetAllFaults,
}) => {
  const hasActiveFaults = report.activeFaultCount > 0;
  const impactedNodes = report.downstreamImpacts.filter((n) => n.impacted);

  return (
    <section
      aria-label="Network Latency & Packet Loss Simulator"
      data-testid="network-latency-simulator"
      data-active-faults={report.activeFaultCount}
      data-simulated-p99={report.simulatedReport.endToEndP99Ms}
      data-baseline-p99={report.baselineReport.endToEndP99Ms}
      data-p99-delta={report.p99DeltaMs}
      className="rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden"
    >
      {/* Panel Header + One-Click Chaos Presets */}
      <div className="px-4 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-center justify-between gap-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Network className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Network Latency &amp; Packet Loss Simulator
            </h3>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Inject artificial delay (ms) or packet loss (%) into specific service edges and observe real-time downstream P99 impact.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            data-testid="chaos-preset-cross-region"
            onClick={() => onApplyPreset('cross-region-spike')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Activity className="w-3.5 h-3.5 text-amber-500" />
            <span>Cross-Region (+120ms)</span>
          </button>

          <button
            type="button"
            data-testid="chaos-preset-packet-storm"
            onClick={() => onApplyPreset('packet-loss-storm')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <WifiOff className="w-3.5 h-3.5 text-rose-500" />
            <span>Packet Storm (8% Loss)</span>
          </button>

          <button
            type="button"
            data-testid="chaos-preset-wan-brownout"
            onClick={() => onApplyPreset('wan-brownout')}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Flame className="w-3.5 h-3.5 text-red-500" />
            <span>WAN Brownout</span>
          </button>

          <button
            type="button"
            data-testid="reset-network-faults-btn"
            disabled={!hasActiveFaults}
            onClick={onResetAllFaults}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded bg-white dark:bg-slate-900 border border-slate-300 dark:border-slate-700 hover:border-sky-500 disabled:opacity-40 disabled:pointer-events-none text-slate-700 dark:text-slate-200 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Reset Faults</span>
          </button>
        </div>
      </div>

      {/* Real-Time Baseline vs. Simulated Telemetry Strip (Single-level structured grid) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800 border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50 text-xs">
        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            End-to-End Tail P99 (Baseline → Simulated)
          </div>
          <div
            data-testid="sim-p99-readout"
            className="mt-1 font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-baseline gap-1.5 flex-wrap"
          >
            <span>{report.baselineReport.endToEndP99Ms}ms</span>
            <span aria-hidden="true" className="text-slate-400">→</span>
            <span
              className={
                report.p99DeltaMs > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {report.simulatedReport.endToEndP99Ms}ms
            </span>
            <span
              data-testid="sim-p99-delta"
              className={`text-[11px] ${
                report.p99DeltaMs > 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              ({report.p99DeltaMs > 0 ? `+${report.p99DeltaMs}ms` : '0ms'})
            </span>
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            P95 / P50 Tail Shift
          </div>
          <div className="mt-1 font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
            {report.simulatedReport.endToEndP95Ms}ms / {report.simulatedReport.endToEndP50Ms}ms
            {report.p95DeltaMs > 0 && (
              <span className="ml-1.5 text-[11px] text-amber-600 dark:text-amber-400">
                (+{report.p95DeltaMs}ms P95)
              </span>
            )}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Availability Impact
          </div>
          <div
            data-testid="sim-availability-readout"
            className="mt-1 font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100"
          >
            {report.baselineReport.availabilityPct}% →{' '}
            <span
              className={
                report.availabilityDeltaPct < 0
                  ? 'text-red-600 dark:text-red-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              {report.simulatedReport.availabilityPct}%
            </span>
            {report.availabilityDeltaPct < 0 && (
              <span className="ml-1.5 text-[11px] text-red-600 dark:text-red-400">
                ({report.availabilityDeltaPct}%)
              </span>
            )}
          </div>
        </div>

        <div className="px-4 py-3">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            Active Edge Faults · Blast Radius
          </div>
          <div className="mt-1 font-mono tabular-nums font-semibold text-sm text-slate-900 dark:text-slate-100">
            {report.activeFaultCount} edge{report.activeFaultCount === 1 ? '' : 's'} ·{' '}
            <span
              className={
                impactedNodes.length > 0
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-600 dark:text-slate-400'
              }
            >
              {impactedNodes.length} downstream
            </span>
          </div>
        </div>
      </div>

      {/* Per-Edge Interactive Fault Injection Controls */}
      <div className="overflow-x-auto">
        {report.edgeSummaries.length > 0 ? (
          <table
            data-testid="latency-sim-edge-table"
            className="w-full text-left border-collapse text-xs"
          >
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="py-2.5 px-4 font-medium">Service Edge &amp; Path</th>
                <th className="py-2.5 px-3 font-medium">Injected Latency (0-400 ms)</th>
                <th className="py-2.5 px-3 font-medium">Packet Loss (0-35%)</th>
                <th className="py-2.5 px-3 font-medium text-right">Effective Hop P99</th>
                <th className="py-2.5 px-4 font-medium text-right">Fault</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {report.edgeSummaries.map((edge) => (
                <tr
                  key={edge.edgeId}
                  data-testid={`sim-edge-row-${edge.edgeId}`}
                  data-has-fault={edge.hasFault ? 'true' : 'false'}
                  className={`transition-colors ${
                    edge.hasFault
                      ? 'bg-red-50/50 dark:bg-red-950/20'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                  }`}
                >
                  <td className="py-2.5 px-4 min-w-[220px]">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {edge.sourceName}{' '}
                      <span aria-hidden="true" className="text-slate-400">→</span>{' '}
                      {edge.targetName}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                      <span>{edge.protocol}</span>
                      <span aria-hidden="true"> · </span>
                      <span>{edge.sync ? 'sync' : 'async'}</span>
                      <span aria-hidden="true"> · </span>
                      <span>base {edge.baseLatencyMs}ms</span>
                      {edge.onCriticalPath && (
                        <>
                          <span aria-hidden="true"> · </span>
                          <span className="text-red-600 dark:text-red-400 font-semibold">
                            critical path
                          </span>
                        </>
                      )}
                    </div>
                  </td>

                  <td className="py-2.5 px-3 min-w-[200px]">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="range"
                        aria-label={`Inject latency on ${edge.sourceName} to ${edge.targetName}`}
                        data-testid={`edge-latency-slider-${edge.edgeId}`}
                        min={0}
                        max={400}
                        step={5}
                        value={edge.addedLatencyMs}
                        onChange={(e) =>
                          onChangeEdgeFault(edge.edgeId, {
                            addedLatencyMs: Number(e.target.value),
                          })
                        }
                        className="w-28 sm:w-32 accent-amber-500"
                      />
                      <span
                        data-testid={`edge-latency-value-${edge.edgeId}`}
                        className={`font-mono tabular-nums w-16 text-right ${
                          edge.addedLatencyMs > 0
                            ? 'text-amber-700 dark:text-amber-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        +{edge.addedLatencyMs}ms
                      </span>
                    </div>
                  </td>

                  <td className="py-2.5 px-3 min-w-[190px]">
                    <div className="flex items-center gap-2.5">
                      <input
                        type="range"
                        aria-label={`Inject packet loss on ${edge.sourceName} to ${edge.targetName}`}
                        data-testid={`edge-loss-slider-${edge.edgeId}`}
                        min={0}
                        max={35}
                        step={1}
                        value={edge.packetLossPct}
                        onChange={(e) =>
                          onChangeEdgeFault(edge.edgeId, {
                            packetLossPct: Number(e.target.value),
                          })
                        }
                        className="w-24 sm:w-28 accent-rose-500"
                      />
                      <span
                        data-testid={`edge-loss-value-${edge.edgeId}`}
                        className={`font-mono tabular-nums w-12 text-right ${
                          edge.packetLossPct > 0
                            ? 'text-rose-600 dark:text-rose-400 font-semibold'
                            : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {edge.packetLossPct}%
                      </span>
                    </div>
                  </td>

                  <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                    <div
                      className={
                        edge.hasFault
                          ? 'text-red-600 dark:text-red-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                      }
                    >
                      {edge.effectiveP99LatencyMs} ms
                    </div>
                    {edge.packetLossPct > 0 && (
                      <div className="text-[10px] text-rose-600 dark:text-rose-400">
                        +{edge.retransmitTailP99Ms}ms RTO · {edge.retryLoadMultiplier}x retry
                      </div>
                    )}
                  </td>

                  <td className="py-2.5 px-4 text-right">
                    {edge.hasFault ? (
                      <button
                        type="button"
                        data-testid={`clear-edge-fault-${edge.edgeId}`}
                        onClick={() =>
                          onChangeEdgeFault(edge.edgeId, {
                            addedLatencyMs: 0,
                            packetLossPct: 0,
                          })
                        }
                        className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-medium whitespace-nowrap"
                      >
                        Clear
                      </button>
                    ) : (
                      <span className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                        Nominal
                      </span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
            No edges exist in the current blueprint. Connect two services on the 2D canvas to inject network latency or packet loss.
          </div>
        )}
      </div>

      {/* Real-Time Downstream Node Impact Breakdown when faults are active */}
      {hasActiveFaults && impactedNodes.length > 0 && (
        <div
          data-testid="downstream-impact-breakdown"
          className="border-t border-slate-200 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/40"
        >
          <div className="px-4 py-2.5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
              <AlertTriangle className="w-3.5 h-3.5 text-amber-500 shrink-0" />
              <span>Real-Time Downstream P99 &amp; Retry Amplification Impact</span>
            </div>
            <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
              {impactedNodes.length} impacted service{impactedNodes.length === 1 ? '' : 's'}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200/80 dark:border-slate-800/80 text-slate-500 dark:text-slate-400">
                  <th className="py-2 px-4 font-medium">Downstream Service</th>
                  <th className="py-2 px-3 font-medium text-right">Path P99 (Base → Sim)</th>
                  <th className="py-2 px-3 font-medium text-right">P99 Delta</th>
                  <th className="py-2 px-3 font-medium text-right">Retry Load</th>
                  <th className="py-2 px-4 font-medium text-right">Error Rate</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200/60 dark:divide-slate-800/60">
                {impactedNodes.map((node) => {
                  const prov = PROVIDER_META[node.provider];
                  return (
                    <tr key={node.nodeId} data-testid={`downstream-impact-row-${node.nodeId}`}>
                      <td className="py-2 px-4">
                        <span className="font-medium text-slate-900 dark:text-slate-100">
                          {node.nodeName}
                        </span>
                        <span
                          className={`ml-2 text-[11px] font-mono font-semibold ${PROVIDER_TEXT_CLASS[node.provider]}`}
                        >
                          {prov.shortLabel}
                        </span>
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {node.baselineCumulativeP99Ms}ms → {node.simulatedCumulativeP99Ms}ms
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums font-semibold text-red-600 dark:text-red-400">
                        +{node.cumulativeP99DeltaMs}ms
                      </td>
                      <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                        {node.retryExtraRps > 0 ? `+${node.retryExtraRps} RPS` : '-'}
                      </td>
                      <td className="py-2 px-4 text-right font-mono tabular-nums">
                        <span
                          className={
                            node.errorRateDelta > 0
                              ? 'text-rose-600 dark:text-rose-400 font-semibold'
                              : 'text-slate-600 dark:text-slate-400'
                          }
                        >
                          {node.simulatedErrorRate}%
                          {node.errorRateDelta > 0 ? ` (+${node.errorRateDelta}%)` : ''}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
};
