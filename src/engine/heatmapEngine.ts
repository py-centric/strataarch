import {
  ArchitectureBlueprint,
  ComplianceReport,
  NodeTelemetryMetrics,
  PerformanceReport,
} from '../types/architecture';
import { evaluateComplianceHeatmap } from './complianceAndSecurityEngine';
import { BlueprintCostSummary } from './costCalculator';
import {
  CrossBorderCorridorSummary,
  evaluateDataCompliance,
} from './dataComplianceEngine';

export type HeatmapMode =
  | 'off'
  | 'intensity'
  | 'latency'
  | 'throughput'
  | 'compliance'
  | 'data-compliance';

export type HeatmapBand = 'cool' | 'moderate' | 'warm' | 'hot';

export interface NodeHeatmapVisual {
  nodeId: string;
  nodeName: string;
  mode: Exclude<HeatmapMode, 'off'>;
  band: HeatmapBand;
  /** Normalized intensity in [0, 1] */
  intensity: number;
  /** Primary metric number (composite score 0..100 for intensity, p99Ms for latency, utilization pct 0..100 for throughput, issue score for compliance) */
  metricValue: number;
  /** Real-time percentage (0..100) of total system P99 latency contributed by this component */
  latencyContributionPct?: number;
  /** Real-time incoming traffic volume in requests per second (RPS) */
  trafficVolumeRps?: number;
  /** Percentage (0..100) of ingress traffic volume carried by this component */
  trafficSharePct?: number;
  /** Concise top-right color-coded marker badge overlaid on the component card */
  markerBadge?: string;
  /** Jurisdiction code (e.g., BE, US, DE, GLB) when in data-compliance mode */
  jurisdictionCode?: string;
  /** At-rest / transit encryption badge (e.g., KMS-CMK, NO KMS, UNENC, TLS OK) */
  encryptionBadge?: string;
  /** Data residency badge (e.g., LEAVES BE, BORDER RISK, RESIDENCY OK) */
  residencyBadge?: string;
  primaryLabel: string;
  secondaryLabel: string;
  reasons?: string[];
  fillHex: string;
  strokeHex: string;
}

export interface EdgeHeatmapVisual {
  edgeId: string;
  band: HeatmapBand;
  intensity: number;
  strokeHex: string;
  routeBadge?: string;
  reason?: string;
  trafficVolumeRps?: number;
  latencyDeltaMs?: number;
  crossesCountryBorder?: boolean;
  isUnencryptedTransit?: boolean;
  fromCountryCode?: string;
  toCountryCode?: string;
  encryptionLabel?: string;
}

export interface DataComplianceCanvasSummary {
  scorePct: number;
  crossBorderTransferCount: number;
  unencryptedTransitCount: number;
  unencryptedAtRestCount: number;
  encryptedTransitCount: number;
  kmsProtectedStoreCount: number;
  corridors: CrossBorderCorridorSummary[];
}

export interface HeatmapOverlayReport {
  mode: HeatmapMode;
  active: boolean;
  nodesById: Record<string, NodeHeatmapVisual>;
  edgesById: Record<string, EdgeHeatmapVisual>;
  hotNodeCount: number;
  warmNodeCount: number;
  moderateNodeCount: number;
  coolNodeCount: number;
  peakNode: NodeHeatmapVisual | null;
  rankedNodes: NodeHeatmapVisual[];
  dataComplianceSummary?: DataComplianceCanvasSummary;
}

const BAND_PALETTE: Record<HeatmapBand, { fillHex: string; strokeHex: string }> = {
  cool: { fillHex: '#10b981', strokeHex: '#059669' },
  moderate: { fillHex: '#0ea5e9', strokeHex: '#0284c7' },
  warm: { fillHex: '#eab308', strokeHex: '#ca8a04' },
  hot: { fillHex: '#ef4444', strokeHex: '#dc2626' },
};

export function formatCompactRps(rps: number): string {
  if (rps >= 1000) {
    const k = rps / 1000;
    return `${k >= 10 ? Math.round(k) : Number(k.toFixed(1))}k RPS`;
  }
  return `${Math.round(rps)} RPS`;
}

export function classifyLatencyBand(metric: NodeTelemetryMetrics): {
  band: HeatmapBand;
  intensity: number;
} {
  const p99 = metric.p99Ms;
  const intensity = Math.max(0.06, Math.min(1, Number((p99 / 80).toFixed(3))));
  if (metric.status === 'bottleneck' || p99 >= 65) {
    return { band: 'hot', intensity: Math.max(0.82, intensity) };
  }
  if (p99 >= 38) {
    return { band: 'warm', intensity: Math.max(0.55, intensity) };
  }
  if (p99 >= 18) {
    return { band: 'moderate', intensity: Math.max(0.28, intensity) };
  }
  return { band: 'cool', intensity };
}

export function classifyThroughputBand(metric: NodeTelemetryMetrics): {
  band: HeatmapBand;
  intensity: number;
} {
  const util = metric.utilization;
  const intensity = Math.max(0.06, Math.min(1, Number(util.toFixed(3))));
  if (metric.status === 'bottleneck' || util >= 0.8) {
    return { band: 'hot', intensity: Math.max(0.82, intensity) };
  }
  if (util >= 0.58) {
    return { band: 'warm', intensity: Math.max(0.58, intensity) };
  }
  if (util >= 0.32) {
    return { band: 'moderate', intensity: Math.max(0.32, intensity) };
  }
  return { band: 'cool', intensity };
}

/**
 * Classifies a component's combined Performance Intensity based on its real-time
 * P99 latency contribution (%) and traffic volume (RPS + capacity utilization).
 */
export function classifyPerformanceIntensityBand(
  metric: NodeTelemetryMetrics,
  totalActiveP99Ms: number,
  targetRps: number,
): {
  band: HeatmapBand;
  intensity: number;
  compositeScore: number;
  latencyContributionPct: number;
  trafficSharePct: number;
} {
  const latencyContributionPct = Math.max(
    1,
    Math.min(100, Math.round((metric.p99Ms / Math.max(1, totalActiveP99Ms)) * 100)),
  );
  const trafficSharePct = Math.max(
    0,
    Math.min(100, Math.round((metric.incomingRps / Math.max(1, targetRps)) * 100)),
  );

  // Latency component blends absolute tail latency (vs 70ms budget) and relative share (vs 32% share)
  const latencyNorm = Math.min(
    1,
    (metric.p99Ms / 70) * 0.65 + (latencyContributionPct / 32) * 0.35,
  );
  // Traffic volume component blends ingress volume share and replica queue utilization
  const trafficNorm = Math.min(
    1,
    (metric.incomingRps / Math.max(1, targetRps)) * 0.45 + metric.utilization * 0.55,
  );

  const rawIntensity = Math.max(
    0.08,
    Math.min(1, Number((latencyNorm * 0.55 + trafficNorm * 0.45).toFixed(3))),
  );
  const compositeScore = Math.round(rawIntensity * 100);

  if (
    metric.status === 'bottleneck' ||
    rawIntensity >= 0.76 ||
    (metric.p99Ms >= 55 && metric.incomingRps >= targetRps * 0.35)
  ) {
    return {
      band: 'hot',
      intensity: Math.max(0.84, rawIntensity),
      compositeScore: Math.max(84, compositeScore),
      latencyContributionPct,
      trafficSharePct,
    };
  }
  if (rawIntensity >= 0.52 || metric.p99Ms >= 32 || metric.utilization >= 0.58) {
    return {
      band: 'warm',
      intensity: Math.max(0.58, rawIntensity),
      compositeScore: Math.max(58, compositeScore),
      latencyContributionPct,
      trafficSharePct,
    };
  }
  if (rawIntensity >= 0.28 || metric.p99Ms >= 16 || trafficSharePct >= 55) {
    return {
      band: 'moderate',
      intensity: Math.max(0.32, rawIntensity),
      compositeScore: Math.max(32, compositeScore),
      latencyContributionPct,
      trafficSharePct,
    };
  }
  return {
    band: 'cool',
    intensity: rawIntensity,
    compositeScore,
    latencyContributionPct,
    trafficSharePct,
  };
}

function bandFromIntensity(intensity: number): HeatmapBand {
  if (intensity >= 0.8) return 'hot';
  if (intensity >= 0.55) return 'warm';
  if (intensity >= 0.3) return 'moderate';
  return 'cool';
}

/**
 * Computes per-node and per-edge visual classifications for the 2D Canvas Heatmap Overlay
 * across Performance Intensity (`intensity`), P99 tail latency (`latency`),
 * RPS capacity saturation (`throughput`), Security/Budget Policy (`compliance`),
 * or Cross-Border Data Residency & Encryption (`data-compliance`).
 */
export function evaluateCanvasHeatmap(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  mode: HeatmapMode,
  complianceReport?: ComplianceReport,
  costSummary?: BlueprintCostSummary,
): HeatmapOverlayReport {
  if (mode === 'off' || blueprint.nodes.length === 0) {
    return {
      mode,
      active: false,
      nodesById: {},
      edgesById: {},
      hotNodeCount: 0,
      warmNodeCount: 0,
      moderateNodeCount: 0,
      coolNodeCount: 0,
      peakNode: null,
      rankedNodes: [],
    };
  }

  if (mode === 'compliance') {
    const compHeat = evaluateComplianceHeatmap(blueprint, complianceReport, costSummary);
    const nodesById: Record<string, NodeHeatmapVisual> = {};
    for (const [nodeId, item] of Object.entries(compHeat.nodesById)) {
      const mappedBand: HeatmapBand =
        item.band === 'violation' ? 'hot' : item.band === 'warning' ? 'warm' : 'cool';
      nodesById[nodeId] = {
        nodeId: item.nodeId,
        nodeName: item.nodeName,
        mode: 'compliance',
        band: mappedBand,
        intensity: item.intensity,
        metricValue: item.violationCount * 100 + item.warningCount * 10,
        markerBadge: item.primaryBadge,
        primaryLabel: item.primaryBadge,
        secondaryLabel: item.secondaryLabel,
        reasons: item.reasons,
        fillHex: item.fillHex,
        strokeHex: item.strokeHex,
      };
    }

    const edgesById: Record<string, EdgeHeatmapVisual> = {};
    for (const [edgeId, eItem] of Object.entries(compHeat.edgesById)) {
      const mappedBand: HeatmapBand =
        eItem.band === 'violation' ? 'hot' : eItem.band === 'warning' ? 'warm' : 'cool';
      edgesById[edgeId] = {
        edgeId,
        band: mappedBand,
        intensity: mappedBand === 'hot' ? 0.9 : mappedBand === 'warm' ? 0.58 : 0.2,
        strokeHex: eItem.strokeHex,
      };
    }

    const rankedNodes = Object.values(nodesById).sort(
      (a, b) => b.metricValue - a.metricValue || b.intensity - a.intensity,
    );

    return {
      mode: 'compliance',
      active: true,
      nodesById,
      edgesById,
      hotNodeCount: compHeat.violationNodeCount,
      warmNodeCount: compHeat.warningNodeCount,
      moderateNodeCount: 0,
      coolNodeCount: compHeat.compliantNodeCount,
      peakNode: compHeat.topOffender ? nodesById[compHeat.topOffender.nodeId] ?? null : null,
      rankedNodes,
    };
  }

  if (mode === 'data-compliance') {
    const dataHeat = evaluateDataCompliance(blueprint);
    const nodesById: Record<string, NodeHeatmapVisual> = {};
    let kmsProtectedStoreCount = 0;

    for (const [nodeId, item] of Object.entries(dataHeat.nodesById)) {
      const mappedBand: HeatmapBand =
        item.band === 'violation' ? 'hot' : item.band === 'warning' ? 'warm' : 'cool';
      if (item.encryptionBadge === 'KMS-CMK') {
        kmsProtectedStoreCount += 1;
      }
      nodesById[nodeId] = {
        nodeId: item.nodeId,
        nodeName: item.nodeName,
        mode: 'data-compliance',
        band: mappedBand,
        intensity: item.intensity,
        metricValue: item.violationCount * 100 + item.warningCount * 15,
        markerBadge: item.markerBadge,
        jurisdictionCode: item.jurisdiction.countryCode,
        encryptionBadge: item.encryptionBadge,
        residencyBadge: item.residencyBadge,
        primaryLabel: item.primaryBadge,
        secondaryLabel: item.secondaryLabel,
        reasons: item.reasons,
        fillHex: item.fillHex,
        strokeHex: item.strokeHex,
      };
    }

    const edgesById: Record<string, EdgeHeatmapVisual> = {};
    let encryptedTransitCount = 0;
    for (const [edgeId, eItem] of Object.entries(dataHeat.edgesById)) {
      const mappedBand: HeatmapBand =
        eItem.band === 'violation' ? 'hot' : eItem.band === 'warning' ? 'warm' : 'cool';
      if (!eItem.isUnencryptedTransit) {
        encryptedTransitCount += 1;
      }
      edgesById[edgeId] = {
        edgeId,
        band: mappedBand,
        intensity: mappedBand === 'hot' ? 0.92 : mappedBand === 'warm' ? 0.6 : 0.2,
        strokeHex: eItem.strokeHex,
        routeBadge: eItem.routeBadge,
        reason: eItem.reason,
        crossesCountryBorder: eItem.crossesCountryBorder,
        isUnencryptedTransit: eItem.isUnencryptedTransit,
        fromCountryCode: eItem.fromCountryCode,
        toCountryCode: eItem.toCountryCode,
        encryptionLabel: eItem.encryptionLabel,
      };
    }

    const rankedNodes = Object.values(nodesById).sort(
      (a, b) => b.metricValue - a.metricValue || b.intensity - a.intensity,
    );

    return {
      mode: 'data-compliance',
      active: true,
      nodesById,
      edgesById,
      hotNodeCount: dataHeat.violationNodeCount,
      warmNodeCount: dataHeat.warningNodeCount,
      moderateNodeCount: 0,
      coolNodeCount: dataHeat.compliantNodeCount,
      peakNode: dataHeat.topOffender ? nodesById[dataHeat.topOffender.nodeId] ?? null : null,
      rankedNodes,
      dataComplianceSummary: {
        scorePct: dataHeat.scorePct,
        crossBorderTransferCount: dataHeat.crossBorderTransferCount,
        unencryptedTransitCount: dataHeat.unencryptedTransitCount,
        unencryptedAtRestCount: dataHeat.unencryptedAtRestCount,
        encryptedTransitCount,
        kmsProtectedStoreCount,
        corridors: dataHeat.crossBorderCorridors,
      },
    };
  }

  const metricMap = new Map<string, NodeTelemetryMetrics>(
    perfReport.nodeMetrics.map((m) => [m.nodeId, m]),
  );

  const totalActiveP99Ms = Math.max(
    1,
    perfReport.nodeMetrics.reduce((acc, m) => acc + m.p99Ms, 0),
  );
  const targetRps = Math.max(1, perfReport.targetRps);

  const nodesById: Record<string, NodeHeatmapVisual> = {};
  let hotNodeCount = 0;
  let warmNodeCount = 0;
  let moderateNodeCount = 0;
  let coolNodeCount = 0;
  let peakNode: NodeHeatmapVisual | null = null;

  for (const node of blueprint.nodes) {
    const metric = metricMap.get(node.id);
    if (!metric) continue;

    const intensityMeta = classifyPerformanceIntensityBand(
      metric,
      totalActiveP99Ms,
      targetRps,
    );
    const classification =
      mode === 'intensity'
        ? { band: intensityMeta.band, intensity: intensityMeta.intensity }
        : mode === 'latency'
          ? classifyLatencyBand(metric)
          : classifyThroughputBand(metric);
    const palette = BAND_PALETTE[classification.band];

    const utilPct = Math.round(metric.utilization * 100);
    const compactRps = formatCompactRps(metric.incomingRps);
    const markerBadge = `${intensityMeta.latencyContributionPct}% P99 · ${compactRps}`;

    const visual: NodeHeatmapVisual =
      mode === 'intensity'
        ? {
            nodeId: node.id,
            nodeName: node.name,
            mode: 'intensity',
            band: classification.band,
            intensity: classification.intensity,
            metricValue: intensityMeta.compositeScore,
            latencyContributionPct: intensityMeta.latencyContributionPct,
            trafficVolumeRps: metric.incomingRps,
            trafficSharePct: intensityMeta.trafficSharePct,
            markerBadge,
            primaryLabel: `${intensityMeta.latencyContributionPct}% P99 (${metric.p99Ms}ms)`,
            secondaryLabel: compactRps,
            reasons: [
              `Latency share: ${intensityMeta.latencyContributionPct}% of topology P99 (${metric.p99Ms}ms)`,
              `Traffic volume: ${metric.incomingRps} RPS (${intensityMeta.trafficSharePct}% of ingress, ${utilPct}% cap)`,
            ],
            fillHex: palette.fillHex,
            strokeHex: palette.strokeHex,
          }
        : mode === 'latency'
          ? {
              nodeId: node.id,
              nodeName: node.name,
              mode: 'latency',
              band: classification.band,
              intensity: classification.intensity,
              metricValue: metric.p99Ms,
              latencyContributionPct: intensityMeta.latencyContributionPct,
              trafficVolumeRps: metric.incomingRps,
              trafficSharePct: intensityMeta.trafficSharePct,
              markerBadge,
              primaryLabel: `P99 ${metric.p99Ms}ms (${intensityMeta.latencyContributionPct}%)`,
              secondaryLabel: `P50 ${metric.p50Ms}ms`,
              fillHex: palette.fillHex,
              strokeHex: palette.strokeHex,
            }
          : {
              nodeId: node.id,
              nodeName: node.name,
              mode: 'throughput',
              band: classification.band,
              intensity: classification.intensity,
              metricValue: utilPct,
              latencyContributionPct: intensityMeta.latencyContributionPct,
              trafficVolumeRps: metric.incomingRps,
              trafficSharePct: intensityMeta.trafficSharePct,
              markerBadge,
              primaryLabel: `${utilPct}% cap · ${compactRps}`,
              secondaryLabel: `${intensityMeta.trafficSharePct}% vol`,
              fillHex: palette.fillHex,
              strokeHex: palette.strokeHex,
            };

    nodesById[node.id] = visual;
    if (visual.band === 'hot') hotNodeCount += 1;
    else if (visual.band === 'warm') warmNodeCount += 1;
    else if (visual.band === 'moderate') moderateNodeCount += 1;
    else if (visual.band === 'cool') coolNodeCount += 1;

    if (
      !peakNode ||
      visual.metricValue > peakNode.metricValue ||
      (visual.metricValue === peakNode.metricValue && visual.intensity > peakNode.intensity)
    ) {
      peakNode = visual;
    }
  }

  const outDegreeByNodeId = new Map<string, number>();
  for (const edge of blueprint.edges) {
    outDegreeByNodeId.set(edge.source, (outDegreeByNodeId.get(edge.source) ?? 0) + 1);
  }

  const edgesById: Record<string, EdgeHeatmapVisual> = {};
  for (const edge of blueprint.edges) {
    const srcHeat = nodesById[edge.source];
    const dstHeat = nodesById[edge.target];
    if (!srcHeat && !dstHeat) continue;

    const srcMetric = metricMap.get(edge.source);
    const dstMetric = metricMap.get(edge.target);
    const outDeg = Math.max(1, outDegreeByNodeId.get(edge.source) ?? 1);
    const estimatedEdgeRps = Math.round(
      Math.min(
        dstMetric?.incomingRps ?? 0,
        (srcMetric?.incomingRps ?? dstMetric?.incomingRps ?? 0) / (outDeg > 1 ? 1.25 : 1),
      ) ||
        dstMetric?.incomingRps ||
        0,
    );
    const dstLatencyMs = dstMetric?.p99Ms ?? 0;

    const maxIntensity = Math.max(srcHeat?.intensity ?? 0, dstHeat?.intensity ?? 0);
    const edgeBand = bandFromIntensity(maxIntensity);

    const routeBadge =
      mode === 'intensity'
        ? `${formatCompactRps(estimatedEdgeRps)} · +${dstLatencyMs}ms`
        : mode === 'latency'
          ? `${edge.protocol} · +${dstLatencyMs}ms`
          : `${edge.protocol} · ${formatCompactRps(estimatedEdgeRps)}`;

    edgesById[edge.id] = {
      edgeId: edge.id,
      band: edgeBand,
      intensity: maxIntensity,
      strokeHex: BAND_PALETTE[edgeBand].strokeHex,
      routeBadge,
      trafficVolumeRps: estimatedEdgeRps,
      latencyDeltaMs: dstLatencyMs,
    };
  }

  const rankedNodes = Object.values(nodesById).sort(
    (a, b) => b.metricValue - a.metricValue || b.intensity - a.intensity,
  );

  return {
    mode,
    active: true,
    nodesById,
    edgesById,
    hotNodeCount,
    warmNodeCount,
    moderateNodeCount,
    coolNodeCount,
    peakNode,
    rankedNodes,
  };
}
