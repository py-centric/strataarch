import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  DeploymentEnvironment,
  PerformanceReport,
} from '../types/architecture';
import {
  BlueprintDiffReport,
  BlueprintVersionSnapshot,
  computeBlueprintDiff,
  DiffChangeStatus,
  EdgeDiffEntry,
  NodeDiffEntry,
} from './blueprintDiff';
import {
  BlueprintCostSummary,
  calculateBlueprintCostSummary,
  formatUsd,
} from './costCalculator';
import { evaluatePerformance } from './performanceModel';
import { evaluateCompliance } from './complianceEngine';
import {
  buildConnectorPath,
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  chooseBestPorts,
  computeProviderClusters,
  getPortPosition,
} from './canvasGeometry';
import { PROVIDER_META } from './catalogAndTemplates';

export interface ProviderComparisonRow {
  provider: DeploymentEnvironment;
  label: string;
  shortLabel: string;
  accentHex: string;
  baselineNodes: number;
  currentNodes: number;
  baselineReplicas: number;
  currentReplicas: number;
  baselineMonthlyUsd: number;
  currentMonthlyUsd: number;
  monthlyDeltaUsd: number;
}

export interface VisualComparisonModel {
  generatedAtIso: string;
  baselineSnapshot: BlueprintVersionSnapshot;
  currentBlueprint: ArchitectureBlueprint;
  targetRps: number;
  diff: BlueprintDiffReport;
  baselinePerf: PerformanceReport;
  currentPerf: PerformanceReport;
  baselineCompliance: ComplianceReport;
  currentCompliance: ComplianceReport;
  baselineCost: BlueprintCostSummary;
  currentCost: BlueprintCostSummary;
  deltas: {
    monthlyCostDeltaUsd: number;
    annualCostDeltaUsd: number;
    p99DeltaMs: number;
    availabilityDeltaPct: number;
    complianceScoreDeltaPct: number;
    nodeCountDelta: number;
    edgeCountDelta: number;
    replicaDelta: number;
  };
  providerComparison: ProviderComparisonRow[];
  changedNodes: NodeDiffEntry[];
  changedEdges: EdgeDiffEntry[];
  narrative: string;
}

function roundNum(value: number, digits = 2): number {
  if (!Number.isFinite(value)) return 0;
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function formatSignedUsd(delta: number): string {
  if (Math.abs(delta) < 0.01) return '$0';
  const prefix = delta > 0 ? '+' : '-';
  return `${prefix}${formatUsd(Math.abs(delta))}`;
}

function formatSignedNumber(delta: number, suffix = ''): string {
  if (Math.abs(delta) < 0.005) return `0${suffix}`;
  const rounded = Number.isInteger(delta) ? String(delta) : delta.toFixed(1);
  return `${delta > 0 ? '+' : ''}${rounded}${suffix}`;
}

function escapeXml(raw: string): string {
  return String(raw)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return `${text.slice(0, Math.max(1, maxChars - 1))}…`;
}

/**
 * Builds a complete, deterministic side-by-side architectural comparison model
 * evaluating both the selected baseline snapshot and current blueprint across
 * structural diff, performance telemetry, compliance posture, and cloud cost.
 */
export function buildVisualComparisonModel(
  baselineSnapshot: BlueprintVersionSnapshot,
  currentBlueprint: ArchitectureBlueprint,
  targetRps: number,
  regionalBudgets?: Record<string, number>,
  generatedAtIso = new Date().toISOString(),
): VisualComparisonModel {
  const baselineBp = baselineSnapshot.blueprint;
  const diff = computeBlueprintDiff(
    baselineBp,
    currentBlueprint,
    baselineSnapshot.label,
    currentBlueprint.name,
  );

  const baselinePerf = evaluatePerformance(baselineBp, targetRps);
  const currentPerf = evaluatePerformance(currentBlueprint, targetRps);
  const baselineCompliance = evaluateCompliance(baselineBp);
  const currentCompliance = evaluateCompliance(currentBlueprint);
  const baselineCost = calculateBlueprintCostSummary(baselineBp, regionalBudgets);
  const currentCost = calculateBlueprintCostSummary(currentBlueprint, regionalBudgets);

  const monthlyCostDeltaUsd = roundNum(
    currentCost.totalMonthlyCostUsd - baselineCost.totalMonthlyCostUsd,
    2,
  );
  const annualCostDeltaUsd = roundNum(monthlyCostDeltaUsd * 12, 2);
  const p99DeltaMs = roundNum(currentPerf.endToEndP99Ms - baselinePerf.endToEndP99Ms, 1);
  const availabilityDeltaPct = roundNum(
    currentPerf.availabilityPct - baselinePerf.availabilityPct,
    3,
  );
  const complianceScoreDeltaPct = Math.round(
    currentCompliance.scorePct - baselineCompliance.scorePct,
  );
  const nodeCountDelta = currentBlueprint.nodes.length - baselineBp.nodes.length;
  const edgeCountDelta = currentBlueprint.edges.length - baselineBp.edges.length;
  const replicaDelta = currentCost.totalReplicas - baselineCost.totalReplicas;

  // Merge cloud provider spend across baseline and current
  const providerOrder = Object.keys(PROVIDER_META) as DeploymentEnvironment[];
  const baseByProvider = new Map(
    baselineCost.providerBreakdown.map((item) => [item.provider, item]),
  );
  const currByProvider = new Map(
    currentCost.providerBreakdown.map((item) => [item.provider, item]),
  );

  const providerComparison: ProviderComparisonRow[] = [];
  for (const prov of providerOrder) {
    const baseItem = baseByProvider.get(prov);
    const currItem = currByProvider.get(prov);
    if (!baseItem && !currItem) continue;
    const meta = PROVIDER_META[prov];
    const baseUsd = baseItem?.monthlyCostUsd ?? 0;
    const currUsd = currItem?.monthlyCostUsd ?? 0;
    providerComparison.push({
      provider: prov,
      label: meta.label,
      shortLabel: meta.shortLabel,
      accentHex: meta.accentHex,
      baselineNodes: baseItem?.nodeCount ?? 0,
      currentNodes: currItem?.nodeCount ?? 0,
      baselineReplicas: baseItem?.replicaCount ?? 0,
      currentReplicas: currItem?.replicaCount ?? 0,
      baselineMonthlyUsd: roundNum(baseUsd, 2),
      currentMonthlyUsd: roundNum(currUsd, 2),
      monthlyDeltaUsd: roundNum(currUsd - baseUsd, 2),
    });
  }
  providerComparison.sort(
    (a, b) =>
      Math.max(b.currentMonthlyUsd, b.baselineMonthlyUsd) -
      Math.max(a.currentMonthlyUsd, a.baselineMonthlyUsd),
  );

  const statusOrder: Record<DiffChangeStatus, number> = {
    added: 0,
    modified: 1,
    removed: 2,
    unchanged: 3,
  };
  const changedNodes = diff.nodes
    .filter((entry) => entry.status !== 'unchanged')
    .sort((a, b) => {
      if (statusOrder[a.status] !== statusOrder[b.status]) {
        return statusOrder[a.status] - statusOrder[b.status];
      }
      return Math.abs(b.monthlyCostDeltaUsd) - Math.abs(a.monthlyCostDeltaUsd);
    });

  const changedEdges = diff.edges.filter((edge) => edge.status !== 'unchanged');

  const narrative = diff.hasDifferences
    ? `Comparing "${baselineSnapshot.label}" against current "${currentBlueprint.name}" reveals ${diff.addedCount} added, ${diff.modifiedCount} modified, and ${diff.removedCount} removed components (${formatSignedNumber(replicaDelta, 'x')} replicas). Net monthly infrastructure spend shifted by ${formatSignedUsd(monthlyCostDeltaUsd)}/mo (${formatSignedUsd(annualCostDeltaUsd)}/yr) while end-to-end P99 latency moved ${formatSignedNumber(p99DeltaMs, 'ms')} at ${targetRps.toLocaleString()} RPS.`
    : `"${baselineSnapshot.label}" and current "${currentBlueprint.name}" are structurally identical across all ${currentBlueprint.nodes.length} components (${currentCost.totalReplicas}x replicas) and ${currentBlueprint.edges.length} network links, maintaining ${formatUsd(currentCost.totalMonthlyCostUsd)}/mo spend and ${currentPerf.endToEndP99Ms}ms P99 latency.`;

  return {
    generatedAtIso,
    baselineSnapshot,
    currentBlueprint,
    targetRps,
    diff,
    baselinePerf,
    currentPerf,
    baselineCompliance,
    currentCompliance,
    baselineCost,
    currentCost,
    deltas: {
      monthlyCostDeltaUsd,
      annualCostDeltaUsd,
      p99DeltaMs,
      availabilityDeltaPct,
      complianceScoreDeltaPct,
      nodeCountDelta,
      edgeCountDelta,
      replicaDelta,
    },
    providerComparison,
    changedNodes,
    changedEdges,
    narrative,
  };
}

const CATEGORY_BADGE_HEX: Record<string, string> = {
  ingress: '#0284c7',
  compute: '#2563eb',
  messaging: '#7c3aed',
  database: '#059669',
  storage: '#d97706',
  observability: '#0891b2',
  security: '#dc2626',
};

function renderSingleComparisonPane(params: {
  side: 'baseline' | 'current';
  blueprint: ArchitectureBlueprint;
  diff: BlueprintDiffReport;
  paneX: number;
  paneY: number;
  paneW: number;
  paneH: number;
  clipId: string;
}): string {
  const { side, blueprint, diff, paneX, paneY, paneW, paneH, clipId } = params;
  const nodes: ArchNode[] = blueprint.nodes;
  const edges: ArchEdge[] = blueprint.edges;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const clusters = computeProviderClusters(nodes, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT);

  // Build edge diff status lookup by source->target key
  const edgeStatusByKey = new Map<string, EdgeDiffEntry>();
  for (const e of diff.edges) {
    edgeStatusByKey.set(`${e.source}->${e.target}`, e);
  }

  let minX = 0;
  let minY = 0;
  let maxX = 960;
  let maxY = 480;

  if (nodes.length > 0) {
    const xs = [...nodes.map((n) => n.x), ...clusters.map((c) => c.x)];
    const ys = [...nodes.map((n) => n.y), ...clusters.map((c) => c.y)];
    const maxXs = [
      ...nodes.map((n) => n.x + CANVAS_NODE_WIDTH),
      ...clusters.map((c) => c.x + c.width),
    ];
    const maxYs = [
      ...nodes.map((n) => n.y + CANVAS_NODE_HEIGHT),
      ...clusters.map((c) => c.y + c.height),
    ];
    minX = Math.min(...xs) - 20;
    minY = Math.min(...ys) - 20;
    maxX = Math.max(...maxXs) + 20;
    maxY = Math.max(...maxYs) + 20;
  }

  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxY - minY);
  const pad = 18;
  const scale = Math.min(
    (paneW - pad * 2) / worldW,
    (paneH - pad * 2) / worldH,
    0.92,
  );
  const offsetX = paneX + (paneW - worldW * scale) / 2 - minX * scale;
  const offsetY = paneY + (paneH - worldH * scale) / 2 - minY * scale;

  const clusterMarkup = clusters
    .map((cluster) => {
      const regionStr = truncateText(cluster.regions.join(', '), 24);
      return `
      <g>
        <rect x="${cluster.x}" y="${cluster.y}" width="${cluster.width}" height="${cluster.height}" rx="12"
          fill="${cluster.accentHex}" fill-opacity="0.05"
          stroke="${cluster.accentHex}" stroke-opacity="0.48" stroke-width="1.6" stroke-dasharray="7 5" />
        <rect x="${cluster.x + 12}" y="${cluster.y + 10}" width="${Math.min(cluster.width - 24, 210)}" height="22" rx="5"
          fill="#ffffff" fill-opacity="0.92" stroke="${cluster.accentHex}" stroke-opacity="0.35" stroke-width="1" />
        <circle cx="${cluster.x + 23}" cy="${cluster.y + 21}" r="3.8" fill="${cluster.accentHex}" />
        <text x="${cluster.x + 33}" y="${cluster.y + 25}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="10.5" font-weight="700" fill="#0f172a">
          ${escapeXml(cluster.shortLabel)} · ${escapeXml(regionStr)}
        </text>
      </g>`;
    })
    .join('');

  const edgeMarkup = edges
    .map((edge) => {
      const src = nodeById.get(edge.source);
      const dst = nodeById.get(edge.target);
      if (!src || !dst) return '';
      const { sourceSide, targetSide } = chooseBestPorts(src, dst);
      const sp = getPortPosition(src, sourceSide);
      const tp = getPortPosition(dst, targetSide);
      const routed = buildConnectorPath(sp, tp, sourceSide, targetSide, 'orthogonal');
      const diffEdge = edgeStatusByKey.get(`${edge.source}->${edge.target}`);
      const edgeStatus = diffEdge?.status ?? 'unchanged';

      let strokeColor = edge.sync ? '#64748b' : '#7c3aed';
      let markerId = edge.sync ? 'cmp-arrow-slate' : 'cmp-arrow-violet';
      let dashAttr = edge.sync ? '' : 'stroke-dasharray="6 4"';
      let strokeW = '1.7';

      if (side === 'baseline' && edgeStatus === 'removed') {
        strokeColor = '#dc2626';
        markerId = 'cmp-arrow-red';
        dashAttr = 'stroke-dasharray="5 4"';
        strokeW = '2.3';
      } else if (side === 'current' && edgeStatus === 'added') {
        strokeColor = '#059669';
        markerId = 'cmp-arrow-emerald';
        dashAttr = '';
        strokeW = '2.3';
      } else if (edgeStatus === 'modified') {
        strokeColor = '#d97706';
        markerId = 'cmp-arrow-amber';
        strokeW = '2.2';
      }

      const labelText = escapeXml(edge.protocol);
      const badgeW = Math.max(42, edge.protocol.length * 6.5 + 14);
      return `
      <g>
        <path d="${routed.pathD}" fill="none" stroke="${strokeColor}" stroke-width="${strokeW}" ${dashAttr} marker-end="url(#${markerId})" />
        <rect x="${(routed.labelX - badgeW / 2).toFixed(1)}" y="${(routed.labelY - 9).toFixed(1)}" width="${badgeW.toFixed(1)}" height="18" rx="4"
          fill="#ffffff" stroke="${strokeColor}" stroke-opacity="0.55" stroke-width="1" />
        <text x="${routed.labelX.toFixed(1)}" y="${(routed.labelY + 3.5).toFixed(1)}" text-anchor="middle"
          font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="600" fill="${strokeColor}">
          ${labelText}
        </text>
      </g>`;
    })
    .join('');

  const nodeMarkup = nodes
    .map((node) => {
      const meta = PROVIDER_META[node.provider];
      const catColor = CATEGORY_BADGE_HEX[node.category] ?? '#0284c7';
      const entry = diff.nodesById[node.id];
      const status: DiffChangeStatus = entry?.status ?? 'unchanged';
      const monthlyCost = node.replicas * node.monthlyCostPerReplica;

      let cardFill = '#ffffff';
      let borderColor = '#cbd5e1';
      let borderW = '1.4';
      let dashAttr = '';
      let statusBadge = '';

      if (side === 'baseline' && status === 'removed') {
        cardFill = '#fff1f2';
        borderColor = '#dc2626';
        borderW = '2.5';
        dashAttr = 'stroke-dasharray="6 4"';
        statusBadge = `<rect x="${node.x + CANVAS_NODE_WIDTH - 76}" y="${node.y - 10}" width="70" height="17" rx="4" fill="#dc2626" />
          <text x="${node.x + CANVAS_NODE_WIDTH - 41}" y="${node.y + 1.5}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5" font-weight="700" fill="#ffffff">- REMOVED</text>`;
      } else if (side === 'current' && status === 'added') {
        cardFill = '#ecfdf5';
        borderColor = '#059669';
        borderW = '2.5';
        statusBadge = `<rect x="${node.x + CANVAS_NODE_WIDTH - 66}" y="${node.y - 10}" width="60" height="17" rx="4" fill="#059669" />
          <text x="${node.x + CANVAS_NODE_WIDTH - 36}" y="${node.y + 1.5}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5" font-weight="700" fill="#ffffff">+ ADDED</text>`;
      } else if (status === 'modified') {
        cardFill = '#fffbeb';
        borderColor = '#d97706';
        borderW = '2.4';
        const tagText = side === 'baseline' ? '~ BEFORE' : '~ AFTER';
        statusBadge = `<rect x="${node.x + CANVAS_NODE_WIDTH - 68}" y="${node.y - 10}" width="62" height="17" rx="4" fill="#d97706" />
          <text x="${node.x + CANVAS_NODE_WIDTH - 37}" y="${node.y + 1.5}" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5" font-weight="700" fill="#ffffff">${tagText}</text>`;
      }

      return `
      <g>
        <rect x="${node.x + 2}" y="${node.y + 3}" width="${CANVAS_NODE_WIDTH}" height="${CANVAS_NODE_HEIGHT}" rx="10"
          fill="#0f172a" fill-opacity="0.06" />
        <rect x="${node.x}" y="${node.y}" width="${CANVAS_NODE_WIDTH}" height="${CANVAS_NODE_HEIGHT}" rx="10"
          fill="${cardFill}" stroke="${borderColor}" stroke-width="${borderW}" ${dashAttr} />
        <rect x="${node.x}" y="${node.y}" width="6" height="${CANVAS_NODE_HEIGHT}" rx="3" fill="${meta.accentHex}" />
        <rect x="${node.x + 14}" y="${node.y + 14}" width="26" height="26" rx="6" fill="${catColor}" fill-opacity="0.12" stroke="${catColor}" stroke-opacity="0.35" stroke-width="1" />
        <text x="${node.x + 27}" y="${node.y + 31}" text-anchor="middle"
          font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="700" fill="${catColor}">
          ${escapeXml(node.category.slice(0, 2).toUpperCase())}
        </text>
        <text x="${node.x + 48}" y="${node.y + 26}" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">
          ${escapeXml(truncateText(node.name, 20))}
        </text>
        <text x="${node.x + 48}" y="${node.y + 41}" font-family="Inter, system-ui, sans-serif" font-size="10" fill="#475569">
          ${escapeXml(truncateText(node.serviceType, 23))}
        </text>
        <line x1="${node.x + 14}" y1="${node.y + 53}" x2="${node.x + CANVAS_NODE_WIDTH - 12}" y2="${node.y + 53}" stroke="#e2e8f0" stroke-width="1" />
        <text x="${node.x + 14}" y="${node.y + 70}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" fill="#334155">
          ${escapeXml(truncateText(`${meta.shortLabel} · ${node.region}`, 18))}
        </text>
        <text x="${node.x + CANVAS_NODE_WIDTH - 12}" y="${node.y + 70}" text-anchor="end"
          font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" fill="#0f172a">
          ${node.replicas}x · ${escapeXml(formatUsd(monthlyCost))}/m
        </text>
        <text x="${node.x + 14}" y="${node.y + 86}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" fill="#64748b">
          ${escapeXml(truncateText(`${node.runtime} · ${node.environmentStage ?? 'production'}`, 24))}
        </text>
        ${statusBadge}
      </g>`;
    })
    .join('');

  return `
  <g clip-path="url(#${clipId})">
    <g transform="translate(${offsetX.toFixed(2)}, ${offsetY.toFixed(2)}) scale(${scale.toFixed(4)})">
      ${clusterMarkup}
      ${edgeMarkup}
      ${nodeMarkup}
    </g>
  </g>`;
}

/**
 * Generates a self-contained side-by-side visual SVG comparing the Baseline
 * blueprint (left pane) against the Current blueprint (right pane), highlighting
 * Added (emerald), Modified (amber), and Removed (crimson dashed) components
 * and network links.
 */
export function renderSideBySideComparisonSvg(
  model: VisualComparisonModel,
  width = 1280,
  height = 460,
): string {
  const headerH = 44;
  const footerH = 40;
  const bodyH = height - headerH - footerH;
  const halfW = Math.floor(width / 2);

  const baselinePane = renderSingleComparisonPane({
    side: 'baseline',
    blueprint: model.baselineSnapshot.blueprint,
    diff: model.diff,
    paneX: 0,
    paneY: headerH,
    paneW: halfW - 1,
    paneH: bodyH,
    clipId: 'cmp-clip-baseline',
  });

  const currentPane = renderSingleComparisonPane({
    side: 'current',
    blueprint: model.currentBlueprint,
    diff: model.diff,
    paneX: halfW + 1,
    paneY: headerH,
    paneW: width - halfW - 1,
    paneH: bodyH,
    clipId: 'cmp-clip-current',
  });

  const baseTitle = truncateText(model.baselineSnapshot.label, 38);
  const currTitle = truncateText(model.currentBlueprint.name, 38);
  const baseMeta = `${model.baselineSnapshot.blueprint.nodes.length} nodes · ${model.baselineCost.totalReplicas}x · ${formatUsd(model.baselineCost.totalMonthlyCostUsd)}/mo`;
  const currMeta = `${model.currentBlueprint.nodes.length} nodes · ${model.currentCost.totalReplicas}x · ${formatUsd(model.currentCost.totalMonthlyCostUsd)}/mo`;

  const deltaSummaryText = `Cost ${formatSignedUsd(model.deltas.monthlyCostDeltaUsd)}/mo  |  P99 ${formatSignedNumber(model.deltas.p99DeltaMs, 'ms')}  |  Replicas ${formatSignedNumber(model.deltas.replicaDelta, 'x')}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(
    `Side-by-side comparison: ${model.baselineSnapshot.label} vs ${model.currentBlueprint.name}`,
  )}">
  <defs>
    <pattern id="cmp-dot-grid" width="22" height="22" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="#cbd5e1" />
    </pattern>
    <clipPath id="cmp-clip-baseline">
      <rect x="0" y="${headerH}" width="${halfW - 1}" height="${bodyH}" />
    </clipPath>
    <clipPath id="cmp-clip-current">
      <rect x="${halfW + 1}" y="${headerH}" width="${width - halfW - 1}" height="${bodyH}" />
    </clipPath>
    <marker id="cmp-arrow-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748b" />
    </marker>
    <marker id="cmp-arrow-violet" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#7c3aed" />
    </marker>
    <marker id="cmp-arrow-emerald" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#059669" />
    </marker>
    <marker id="cmp-arrow-amber" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#d97706" />
    </marker>
    <marker id="cmp-arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
    </marker>
  </defs>

  <!-- Canvas Backdrop -->
  <rect x="0" y="0" width="${width}" height="${height}" fill="#f8fafc" />
  <rect x="0" y="${headerH}" width="${width}" height="${bodyH}" fill="url(#cmp-dot-grid)" />

  <!-- Top Dual-Pane Header Strip -->
  <rect x="0" y="0" width="${halfW}" height="${headerH}" fill="#f1f5f9" />
  <rect x="${halfW}" y="0" width="${width - halfW}" height="${headerH}" fill="#eef2ff" />
  <line x1="0" y1="${headerH}" x2="${width}" y2="${headerH}" stroke="#cbd5e1" stroke-width="1.2" />

  <!-- Baseline Header -->
  <rect x="14" y="12" width="66" height="20" rx="4" fill="#334155" />
  <text x="47" y="25.5" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" fill="#ffffff">BASELINE</text>
  <text x="90" y="26" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(baseTitle)}</text>
  <text x="${halfW - 22}" y="26" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#475569">${escapeXml(baseMeta)}</text>

  <!-- Current Header -->
  <rect x="${halfW + 22}" y="12" width="64" height="20" rx="4" fill="#0284c7" />
  <text x="${halfW + 54}" y="25.5" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" fill="#ffffff">CURRENT</text>
  <text x="${halfW + 96}" y="26" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">${escapeXml(currTitle)}</text>
  <text x="${width - 14}" y="26" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" fill="#334155">${escapeXml(currMeta)}</text>

  <!-- Visual Blueprint Panes -->
  ${baselinePane}
  ${currentPane}

  <!-- Center Divider + VS Medallion -->
  <line x1="${halfW}" y1="0" x2="${halfW}" y2="${height - footerH}" stroke="#94a3b8" stroke-width="1.5" stroke-dasharray="4 3" />
  <rect x="${halfW - 14}" y="11" width="28" height="22" rx="11" fill="#0f172a" />
  <text x="${halfW}" y="25.5" text-anchor="middle" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" fill="#f8fafc">VS</text>

  <!-- Bottom Diff Legend Bar -->
  <rect x="0" y="${height - footerH}" width="${width}" height="${footerH}" fill="#0f172a" />

  <rect x="18" y="${height - footerH + 14}" width="11" height="11" rx="2.5" fill="#059669" />
  <text x="35" y="${height - footerH + 23.5}" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="#ecfdf5">Added (+${model.diff.addedCount})</text>

  <rect x="132" y="${height - footerH + 14}" width="11" height="11" rx="2.5" fill="#d97706" />
  <text x="149" y="${height - footerH + 23.5}" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="#fef3c7">Modified (~${model.diff.modifiedCount})</text>

  <rect x="266" y="${height - footerH + 14}" width="11" height="11" rx="2.5" fill="#dc2626" />
  <text x="283" y="${height - footerH + 23.5}" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="600" fill="#ffe4e6">Removed (-${model.diff.removedCount})</text>

  <rect x="402" y="${height - footerH + 14}" width="11" height="11" rx="2.5" fill="#64748b" />
  <text x="419" y="${height - footerH + 23.5}" font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="500" fill="#cbd5e1">Unchanged (${model.diff.unchangedCount})</text>

  <text x="${width - 18}" y="${height - footerH + 23.5}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" font-weight="600" fill="#e2e8f0">
    ${escapeXml(deltaSummaryText)}
  </text>
</svg>`;
}

async function rasterizeSvgToPngDataUrl(
  svgString: string,
  pixelWidth = 2560,
  pixelHeight = 1120,
): Promise<string | null> {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return null;
  }
  return new Promise((resolve) => {
    const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = pixelWidth;
        canvas.height = pixelHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          URL.revokeObjectURL(url);
          resolve(null);
          return;
        }
        ctx.fillStyle = '#f8fafc';
        ctx.fillRect(0, 0, pixelWidth, pixelHeight);
        ctx.drawImage(img, 0, 0, pixelWidth, pixelHeight);
        const pngDataUrl = canvas.toDataURL('image/png');
        URL.revokeObjectURL(url);
        resolve(pngDataUrl);
      } catch {
        URL.revokeObjectURL(url);
        resolve(null);
      }
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    img.src = url;
  });
}

export function buildComparisonPdfFilename(blueprintId: string): string {
  const clean = blueprintId
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${clean || 'strataarch-blueprint'}-comparison-report.pdf`;
}

/**
 * Generates and downloads a 2-page A4 landscape Visual PDF Comparison Report:
 *  - Page 1: Baseline vs. Current executive banner, 5 KPI Delta cards, embedded
 *    2x DPI Side-by-Side Visual Blueprint Comparison diagram, and diff narrative.
 *  - Page 2: Component-by-Component Change Ledger (Added, Modified, Removed with
 *    exact before -> after field diffs and monthly cost deltas), Side-by-Side
 *    Cloud Provider Spend table, and Network Link/Protocol Diffs.
 */
export async function exportSideBySideComparisonPdf(
  baselineSnapshot: BlueprintVersionSnapshot,
  currentBlueprint: ArchitectureBlueprint,
  targetRps: number,
  regionalBudgets?: Record<string, number>,
): Promise<{ filename: string; pageCount: number; model: VisualComparisonModel }> {
  const model = buildVisualComparisonModel(
    baselineSnapshot,
    currentBlueprint,
    targetRps,
    regionalBudgets,
  );
  const comparisonSvg = renderSideBySideComparisonSvg(model, 1280, 460);
  const comparisonPng = await rasterizeSvgToPngDataUrl(comparisonSvg, 2560, 920);

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  const pageW = doc.internal.pageSize.getWidth(); // 841.89 pt
  const pageH = doc.internal.pageSize.getHeight(); // 595.28 pt
  const margin = 32;
  const contentW = pageW - margin * 2;
  const generatedStamp = new Date(model.generatedAtIso).toLocaleString('en-US', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });

  // =========================================================================
  // PAGE 1: Executive Comparison Header + KPI Deltas + Side-by-Side Diagram
  // =========================================================================
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 64, 'F');
  doc.setFillColor(2, 132, 199);
  doc.rect(0, 61, pageW, 3, 'F');

  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.text('STRATAARCH  ·  VISUAL BLUEPRINT COMPARISON REPORT', margin, 22);

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14.5);
  doc.text(
    truncateText(
      `${model.baselineSnapshot.label}  vs.  ${model.currentBlueprint.name}`,
      72,
    ),
    margin,
    43,
  );

  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.text(`Generated ${generatedStamp}`, pageW - margin, 24, { align: 'right' });
  doc.text(
    `Load Profile: ${model.targetRps.toLocaleString()} RPS · ${model.currentBlueprint.deploymentStrategy}`,
    pageW - margin,
    42,
    { align: 'right' },
  );

  // KPI Delta Strip (5 cards)
  const kpiY = 78;
  const kpiH = 54;
  const kpiGap = 10;
  const kpiW = (contentW - kpiGap * 4) / 5;

  const costDeltaColor: [number, number, number] =
    model.deltas.monthlyCostDeltaUsd > 0
      ? [220, 38, 38]
      : model.deltas.monthlyCostDeltaUsd < 0
        ? [5, 150, 105]
        : [15, 23, 42];
  const p99DeltaColor: [number, number, number] =
    model.deltas.p99DeltaMs > 0
      ? [217, 119, 6]
      : model.deltas.p99DeltaMs < 0
        ? [5, 150, 105]
        : [15, 23, 42];
  const compDeltaColor: [number, number, number] =
    model.deltas.complianceScoreDeltaPct > 0
      ? [5, 150, 105]
      : model.deltas.complianceScoreDeltaPct < 0
        ? [220, 38, 38]
        : [15, 23, 42];

  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    accent: [number, number, number];
  }> = [
    {
      label: 'MONTHLY SPEND DELTA',
      value: `${formatSignedUsd(model.deltas.monthlyCostDeltaUsd)}/mo`,
      sub: `${formatUsd(model.baselineCost.totalMonthlyCostUsd)} -> ${formatUsd(model.currentCost.totalMonthlyCostUsd)}`,
      accent: costDeltaColor,
    },
    {
      label: 'END-TO-END P99 DELTA',
      value: formatSignedNumber(model.deltas.p99DeltaMs, 'ms'),
      sub: `${model.baselinePerf.endToEndP99Ms}ms -> ${model.currentPerf.endToEndP99Ms}ms`,
      accent: p99DeltaColor,
    },
    {
      label: 'STRUCTURAL CHANGES',
      value: `+${model.diff.addedCount}  ~${model.diff.modifiedCount}  -${model.diff.removedCount}`,
      sub: `${model.diff.unchangedCount} unchanged · ${model.changedEdges.length} link diffs`,
      accent: [2, 132, 199],
    },
    {
      label: 'CAPACITY & REPLICAS',
      value: `${model.currentBlueprint.nodes.length} Nodes (${formatSignedNumber(model.deltas.nodeCountDelta)})`,
      sub: `${model.baselineCost.totalReplicas}x -> ${model.currentCost.totalReplicas}x replicas`,
      accent: [15, 23, 42],
    },
    {
      label: 'COMPLIANCE & SLA',
      value: `${model.currentCompliance.scorePct}% (${formatSignedNumber(model.deltas.complianceScoreDeltaPct, '%')})`,
      sub: `SLA ${model.baselinePerf.availabilityPct.toFixed(2)}% -> ${model.currentPerf.availabilityPct.toFixed(2)}%`,
      accent: compDeltaColor,
    },
  ];

  kpiCards.forEach((card, idx) => {
    const cx = margin + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.8);
    doc.roundedRect(cx, kpiY, kpiW, kpiH, 5, 5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, cx + 9, kpiY + 14);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(12);
    doc.setTextColor(card.accent[0], card.accent[1], card.accent[2]);
    doc.text(card.value, cx + 9, kpiY + 32);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(truncateText(card.sub, 28), cx + 9, kpiY + 46);
  });

  // Side-by-Side Visual Blueprint Comparison Snapshot
  const snapTitleY = 148;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Side-by-Side Visual Architecture Comparison (Baseline vs. Current)', margin, snapTitleY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Color-coded diff overlay: Emerald = Added · Amber = Modified · Red Dashed = Removed',
    pageW - margin,
    snapTitleY,
    { align: 'right' },
  );

  const snapBoxY = 156;
  const snapBoxH = 338;
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(1);
  doc.roundedRect(margin, snapBoxY, contentW, snapBoxH, 6, 6, 'FD');

  if (comparisonPng) {
    // 1280 x 460 aspect ratio = 2.7826
    const targetAspect = 1280 / 460;
    const innerPad = 4;
    let imgW = contentW - innerPad * 2;
    let imgH = imgW / targetAspect;
    if (imgH > snapBoxH - innerPad * 2) {
      imgH = snapBoxH - innerPad * 2;
      imgW = imgH * targetAspect;
    }
    const imgX = margin + (contentW - imgW) / 2;
    const imgY = snapBoxY + (snapBoxH - imgH) / 2;
    doc.addImage(comparisonPng, 'PNG', imgX, imgY, imgW, imgH, undefined, 'FAST');
  } else {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(
      'Side-by-side visual snapshot rendered in browser canvas mode.',
      margin + contentW / 2,
      snapBoxY + snapBoxH / 2,
      { align: 'center' },
    );
  }

  // Executive Diff Narrative box
  const narY = 504;
  const narH = 54;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, narY, contentW, narH, 5, 5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('COMPARISON EXECUTIVE SUMMARY', margin + 12, narY + 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const narLines = doc.splitTextToSize(model.narrative, contentW - 24) as string[];
  doc.text(narLines.slice(0, 3), margin + 12, narY + 29);

  // Page 1 Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `StrataArch Visual Comparison · ${model.baselineSnapshot.label} -> ${model.currentBlueprint.name}`,
    margin,
    pageH - 16,
  );
  doc.text('Page 1 of 2', pageW - margin, pageH - 16, { align: 'right' });

  // =========================================================================
  // PAGE 2: Component Change Ledger + Cloud Provider Spend & Link Diffs
  // =========================================================================
  doc.addPage('a4', 'landscape');

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 46, 'F');
  doc.setTextColor(56, 189, 248);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.text('STRATAARCH  ·  CHANGE LEDGER & PROVIDER SPEND DELTA', margin, 18);
  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.text(
    truncateText(`${model.baselineSnapshot.label}  vs.  ${model.currentBlueprint.name}`, 78),
    margin,
    35,
  );
  doc.setTextColor(148, 163, 184);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(
    `+${model.diff.addedCount} Added · ~${model.diff.modifiedCount} Modified · -${model.diff.removedCount} Removed`,
    pageW - margin,
    30,
    { align: 'right' },
  );

  // Two-column layout: Left 65% Component Change Ledger, Right 33% Provider Spend + Link Diffs
  const leftW = Math.round(contentW * 0.65);
  const colGap = 16;
  const rightX = margin + leftW + colGap;
  const rightW = contentW - leftW - colGap;
  const sectionTopY = 66;

  // --- LEFT COLUMN: COMPONENT CHANGE LEDGER ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Component-by-Component Change Ledger', margin, sectionTopY);

  const tableTopY = sectionTopY + 10;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, tableTopY, leftW, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('STATUS', margin + 8, tableTopY + 13);
  doc.text('COMPONENT / REGION', margin + 68, tableTopY + 13);
  doc.text('CHANGES (BASELINE -> CURRENT)', margin + 215, tableTopY + 13);
  doc.text('COST DELTA', margin + leftW - 8, tableTopY + 13, { align: 'right' });

  let rowY = tableTopY + 20;
  if (model.changedNodes.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(margin, rowY + 8, leftW, 52, 5, 5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text('Zero Component Differences Detected', margin + 14, rowY + 28);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `All ${model.currentBlueprint.nodes.length} components match the selected baseline snapshot across replicas, regions, runtimes, and costs.`,
      margin + 14,
      rowY + 44,
    );
  } else {
    const maxRows = 14;
    const rowsToShow = model.changedNodes.slice(0, maxRows);
    rowsToShow.forEach((entry, idx) => {
      const rowH = 30;
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(margin, rowY, leftW, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.line(margin, rowY + rowH, margin + leftW, rowY + rowH);

      // Status pill
      let badgeFill: [number, number, number] = [5, 150, 105];
      let badgeText = 'ADDED';
      if (entry.status === 'modified') {
        badgeFill = [217, 119, 6];
        badgeText = 'MODIFIED';
      } else if (entry.status === 'removed') {
        badgeFill = [220, 38, 38];
        badgeText = 'REMOVED';
      }
      doc.setFillColor(badgeFill[0], badgeFill[1], badgeFill[2]);
      doc.roundedRect(margin + 6, rowY + 8, 52, 13, 2.5, 2.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.5);
      doc.setTextColor(255, 255, 255);
      doc.text(badgeText, margin + 32, rowY + 17, { align: 'center' });

      // Component name + provider/region
      const nodeRef = entry.currentNode ?? entry.baselineNode ?? entry.renderNode;
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.setTextColor(15, 23, 42);
      doc.text(truncateText(entry.nodeName, 24), margin + 68, rowY + 13);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(100, 116, 139);
      doc.text(
        truncateText(
          `${PROVIDER_META[nodeRef.provider].shortLabel} · ${nodeRef.region} · ${nodeRef.replicas}x`,
          28,
        ),
        margin + 68,
        rowY + 24,
      );

      // Exact diff details
      let detailStr = entry.summaryLabel;
      if (entry.status === 'modified' && entry.changes.length > 0) {
        detailStr = entry.changes
          .slice(0, 3)
          .map((ch) => `${ch.label}: ${ch.before} -> ${ch.after}`)
          .join('  |  ');
      } else if (entry.status === 'added' && entry.currentNode) {
        detailStr = `Added ${entry.currentNode.serviceType} (${entry.currentNode.replicas}x @ ${formatUsd(entry.currentNode.monthlyCostPerReplica)}/u)`;
      } else if (entry.status === 'removed' && entry.baselineNode) {
        detailStr = `Removed ${entry.baselineNode.serviceType} (${entry.baselineNode.replicas}x @ ${formatUsd(entry.baselineNode.monthlyCostPerReplica)}/u)`;
      }
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(51, 65, 85);
      const detailLines = doc.splitTextToSize(detailStr, leftW - 285) as string[];
      doc.text(detailLines.slice(0, 2), margin + 215, rowY + 13);

      // Monthly cost delta
      const deltaUsd = entry.monthlyCostDeltaUsd;
      if (deltaUsd > 0) doc.setTextColor(220, 38, 38);
      else if (deltaUsd < 0) doc.setTextColor(5, 150, 105);
      else doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.2);
      doc.text(`${formatSignedUsd(deltaUsd)}/mo`, margin + leftW - 8, rowY + 17, {
        align: 'right',
      });

      rowY += rowH;
    });

    if (model.changedNodes.length > maxRows) {
      doc.setFont('helvetica', 'italic');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `+ ${model.changedNodes.length - maxRows} additional changed component(s) omitted for single-page fit.`,
        margin + 8,
        rowY + 14,
      );
    }
  }

  // --- RIGHT COLUMN TOP: CLOUD PROVIDER SPEND COMPARISON ---
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Cloud Provider Spend Delta', rightX, sectionTopY);

  const provTableY = sectionTopY + 10;
  doc.setFillColor(241, 245, 249);
  doc.rect(rightX, provTableY, rightW, 20, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(71, 85, 105);
  doc.text('PROVIDER', rightX + 6, provTableY + 13);
  doc.text('BASELINE', rightX + rightW - 114, provTableY + 13, { align: 'right' });
  doc.text('CURRENT', rightX + rightW - 58, provTableY + 13, { align: 'right' });
  doc.text('DELTA', rightX + rightW - 6, provTableY + 13, { align: 'right' });

  let provY = provTableY + 20;
  model.providerComparison.forEach((row) => {
    const rH = 24;
    doc.setDrawColor(226, 232, 240);
    doc.line(rightX, provY + rH, rightX + rightW, provY + rH);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(15, 23, 42);
    doc.text(row.shortLabel, rightX + 6, provY + 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.8);
    doc.setTextColor(100, 116, 139);
    doc.text(`${row.baselineNodes}->${row.currentNodes} nodes`, rightX + 6, provY + 21);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    doc.text(formatUsd(row.baselineMonthlyUsd), rightX + rightW - 114, provY + 15, {
      align: 'right',
    });
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatUsd(row.currentMonthlyUsd), rightX + rightW - 58, provY + 15, {
      align: 'right',
    });

    if (row.monthlyDeltaUsd > 0) doc.setTextColor(220, 38, 38);
    else if (row.monthlyDeltaUsd < 0) doc.setTextColor(5, 150, 105);
    else doc.setTextColor(100, 116, 139);
    doc.text(formatSignedUsd(row.monthlyDeltaUsd), rightX + rightW - 6, provY + 15, {
      align: 'right',
    });

    provY += rH;
  });

  // Total row
  doc.setFillColor(241, 245, 249);
  doc.rect(rightX, provY, rightW, 22, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(15, 23, 42);
  doc.text('TOTAL / MO', rightX + 6, provY + 14);
  doc.text(
    formatUsd(model.baselineCost.totalMonthlyCostUsd),
    rightX + rightW - 114,
    provY + 14,
    { align: 'right' },
  );
  doc.text(
    formatUsd(model.currentCost.totalMonthlyCostUsd),
    rightX + rightW - 58,
    provY + 14,
    { align: 'right' },
  );
  doc.setTextColor(costDeltaColor[0], costDeltaColor[1], costDeltaColor[2]);
  doc.text(
    formatSignedUsd(model.deltas.monthlyCostDeltaUsd),
    rightX + rightW - 6,
    provY + 14,
    { align: 'right' },
  );

  // --- RIGHT COLUMN BOTTOM: NETWORK LINK & PROTOCOL DIFFS ---
  const linkTitleY = provY + 42;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Network Link & Protocol Diffs', rightX, linkTitleY);

  const nodeNameLookup = new Map<string, string>();
  for (const n of model.baselineSnapshot.blueprint.nodes) {
    nodeNameLookup.set(n.id, n.name);
  }
  for (const n of model.currentBlueprint.nodes) {
    nodeNameLookup.set(n.id, n.name);
  }

  let linkY = linkTitleY + 12;
  if (model.changedEdges.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(rightX, linkY, rightW, 38, 4, 4, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `All ${model.currentBlueprint.edges.length} network links & protocols match baseline.`,
      rightX + 10,
      linkY + 22,
    );
  } else {
    model.changedEdges.slice(0, 8).forEach((edgeDiff) => {
      const srcName = truncateText(nodeNameLookup.get(edgeDiff.source) ?? edgeDiff.source, 14);
      const dstName = truncateText(nodeNameLookup.get(edgeDiff.target) ?? edgeDiff.target, 14);
      const prefix =
        edgeDiff.status === 'added'
          ? '[+]'
          : edgeDiff.status === 'removed'
            ? '[-]'
            : '[~]';
      const protoInfo =
        edgeDiff.status === 'modified' && edgeDiff.beforeProtocol && edgeDiff.afterProtocol
          ? `${edgeDiff.beforeProtocol} -> ${edgeDiff.afterProtocol}`
          : edgeDiff.renderEdge.protocol;

      doc.setFillColor(248, 250, 252);
      doc.setDrawColor(226, 232, 240);
      doc.roundedRect(rightX, linkY, rightW, 24, 3, 3, 'FD');

      if (edgeDiff.status === 'added') doc.setTextColor(5, 150, 105);
      else if (edgeDiff.status === 'removed') doc.setTextColor(220, 38, 38);
      else doc.setTextColor(217, 119, 6);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.5);
      doc.text(prefix, rightX + 7, linkY + 15);

      doc.setTextColor(15, 23, 42);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.text(truncateText(`${srcName} -> ${dstName}`, 28), rightX + 24, linkY + 15);

      doc.setTextColor(71, 85, 105);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.text(truncateText(protoInfo, 16), rightX + rightW - 7, linkY + 15, {
        align: 'right',
      });

      linkY += 28;
    });
  }

  // Page 2 Footer
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `StrataArch Visual Comparison · ${model.baselineSnapshot.label} -> ${model.currentBlueprint.name}`,
    margin,
    pageH - 16,
  );
  doc.text('Page 2 of 2', pageW - margin, pageH - 16, { align: 'right' });

  const filename = buildComparisonPdfFilename(model.currentBlueprint.id);
  doc.save(filename);
  return { filename, pageCount: 2, model };
}
