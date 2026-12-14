import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  ComplianceReport,
  ComplianceViolation,
  PerformanceReport,
} from '../types/architecture';
import {
  BlueprintCostSummary,
  formatUsd,
  NodeCostLineItem,
  ProviderCostSummaryItem,
  RegionalBudgetStatus,
  RegionalCostAlert,
} from './costCalculator';
import {
  buildConnectorPath,
  CANVAS_NODE_HEIGHT,
  CANVAS_NODE_WIDTH,
  chooseBestPorts,
  computeProviderClusters,
  getPortPosition,
} from './canvasGeometry';
import { PROVIDER_META } from './catalogAndTemplates';
import { formatMetadataTagsSummary } from './nodeMetadata';

export interface ExecutiveHealthPillarSummary {
  label: string;
  score: number;
  summary: string;
  bullets: string[];
}

export interface ExecutiveSummaryModel {
  generatedAtIso: string;
  blueprintId: string;
  blueprintName: string;
  blueprintSubtitle: string;
  paradigm: string;
  deploymentStrategy: string;
  healthSource: 'llm-audit' | 'deterministic-baseline';
  healthModelLabel: string;
  overallHealthScore: number;
  postureLabel: 'Well-Architected' | 'Needs Hardening' | 'Critical Risk';
  executiveNarrative: string;
  pillars: {
    security: ExecutiveHealthPillarSummary;
    reliability: ExecutiveHealthPillarSummary;
    costOptimization: ExecutiveHealthPillarSummary;
  };
  kpis: {
    totalMonthlyCostUsd: number;
    projectedAnnualCostUsd: number;
    endToEndP50Ms: number;
    endToEndP95Ms: number;
    endToEndP99Ms: number;
    availabilityPct: number;
    targetRps: number;
    nodeCount: number;
    edgeCount: number;
    totalReplicas: number;
    complianceScorePct: number;
    bottleneckCount: number;
    budgetAlertCount: number;
  };
  providerBreakdown: ProviderCostSummaryItem[];
  regionalBreakdown: RegionalBudgetStatus[];
  budgetAlerts: RegionalCostAlert[];
  topCostNodes: NodeCostLineItem[];
  complianceViolations: ComplianceViolation[];
}

function clampScore(value: number): number {
  return Math.max(0, Math.min(100, Math.round(value)));
}

function derivePostureLabel(
  score: number,
): 'Well-Architected' | 'Needs Hardening' | 'Critical Risk' {
  if (score >= 82) return 'Well-Architected';
  if (score >= 60) return 'Needs Hardening';
  return 'Critical Risk';
}

/**
 * Builds a complete, deterministic Executive Summary model combining live
 * telemetry, compliance, regional cost caps, and Well-Architected health scores
 * (using the LLM-audited report when present for the current blueprint, or
 * falling back to a transparent deterministic Well-Architected baseline).
 */
export function buildExecutiveSummaryModel(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  complianceReport: ComplianceReport,
  costSummary: BlueprintCostSummary,
  healthReport?: ArchitectureHealthScoreReport | null,
  generatedAtIso = new Date().toISOString(),
): ExecutiveSummaryModel {
  const hasMatchingLlmReport = Boolean(
    healthReport && healthReport.blueprintId === blueprint.id,
  );

  let overallHealthScore: number;
  let postureLabel: 'Well-Architected' | 'Needs Hardening' | 'Critical Risk';
  let executiveNarrative: string;
  let healthSource: 'llm-audit' | 'deterministic-baseline';
  let healthModelLabel: string;
  let pillars: ExecutiveSummaryModel['pillars'];

  if (hasMatchingLlmReport && healthReport) {
    healthSource = 'llm-audit';
    healthModelLabel = healthReport.modelUsed;
    overallHealthScore = clampScore(healthReport.overallScore);
    postureLabel = healthReport.postureLabel;
    executiveNarrative = healthReport.executiveSummary;
    pillars = {
      security: {
        label: healthReport.pillars.security.label || 'Security',
        score: clampScore(healthReport.pillars.security.score),
        summary: healthReport.pillars.security.summary,
        bullets: healthReport.pillars.security.bullets
          .slice(0, 4)
          .map((b) => `${b.title}: ${b.recommendation}`),
      },
      reliability: {
        label: healthReport.pillars.reliability.label || 'Reliability',
        score: clampScore(healthReport.pillars.reliability.score),
        summary: healthReport.pillars.reliability.summary,
        bullets: healthReport.pillars.reliability.bullets
          .slice(0, 4)
          .map((b) => `${b.title}: ${b.recommendation}`),
      },
      costOptimization: {
        label: healthReport.pillars.costOptimization.label || 'Cost Optimization',
        score: clampScore(healthReport.pillars.costOptimization.score),
        summary: healthReport.pillars.costOptimization.summary,
        bullets: healthReport.pillars.costOptimization.bullets
          .slice(0, 4)
          .map((b) => `${b.title}: ${b.recommendation}`),
      },
    };
  } else {
    healthSource = 'deterministic-baseline';
    healthModelLabel = 'Deterministic Well-Architected Baseline';

    // Security Pillar from live compliance validation
    const hasSecurityNode = blueprint.nodes.some((n) => n.category === 'security');
    const securityScore = clampScore(
      complianceReport.scorePct - (hasSecurityNode ? 0 : 6),
    );
    const securityBullets: string[] = [];
    for (const v of complianceReport.violations.slice(0, 3)) {
      securityBullets.push(`[${v.ruleCode}] ${v.title} - ${v.remediationHint}`);
    }
    if (!hasSecurityNode) {
      securityBullets.push(
        'Perimeter hardening: Add a dedicated WAF / KMS / Security gateway ahead of public ingress.',
      );
    }
    if (securityBullets.length === 0) {
      securityBullets.push(
        'All environment isolation, encryption-in-transit, and data-tier boundary rules are passing.',
      );
    }

    // Reliability Pillar from SLA, bottlenecks, and single-replica components
    const singleReplicaNodes = blueprint.nodes.filter((n) => n.replicas <= 1);
    const reliabilityScore = clampScore(
      100 -
        perfReport.bottleneckCount * 16 -
        singleReplicaNodes.length * 9 -
        (perfReport.availabilityPct < 99.9 ? 10 : 0),
    );
    const reliabilityBullets: string[] = [];
    if (perfReport.bottleneckCount > 0) {
      const hottest = perfReport.nodeMetrics
        .filter((m) => m.status === 'bottleneck')
        .slice(0, 2)
        .map((m) => `${m.nodeName} (${Math.round(m.utilization * 100)}% load)`)
        .join(', ');
      reliabilityBullets.push(
        `Scale saturated components (${hottest}) to keep end-to-end P99 latency below SLA at ${perfReport.targetRps.toLocaleString()} RPS.`,
      );
    }
    if (singleReplicaNodes.length > 0) {
      reliabilityBullets.push(
        `Eliminate single points of failure on ${singleReplicaNodes
          .slice(0, 3)
          .map((n) => n.name)
          .join(', ')} by raising replicas to >= 2x.`,
      );
    }
    if (reliabilityBullets.length === 0) {
      reliabilityBullets.push(
        `Topology sustains ${perfReport.targetRps.toLocaleString()} RPS with ${perfReport.availabilityPct.toFixed(
          2,
        )}% availability and ${perfReport.endToEndP99Ms}ms P99 latency.`,
      );
    }

    // Cost Optimization Pillar from regional budget caps & idle over-provisioning
    const totalOverage = costSummary.budgetAlerts.reduce((acc, a) => acc + a.overageUsd, 0);
    const underUtilizedNodes = perfReport.nodeMetrics.filter(
      (m) => m.utilization < 0.25 && m.monthlyCostUsd >= 200,
    );
    const costScore = clampScore(
      100 -
        costSummary.budgetAlerts.length * 18 -
        Math.min(20, Math.round(totalOverage / 120)) -
        underUtilizedNodes.length * 5,
    );
    const costBullets: string[] = [];
    for (const alert of costSummary.budgetAlerts.slice(0, 2)) {
      costBullets.push(
        `Regional budget alert (${alert.region}): ${formatUsd(alert.monthlyCostUsd)}/mo exceeds ${formatUsd(
          alert.budgetLimitUsd,
        )}/mo cap by ${formatUsd(alert.overageUsd)}.`,
      );
    }
    if (underUtilizedNodes.length > 0) {
      costBullets.push(
        `Right-size low-utilization services (${underUtilizedNodes
          .slice(0, 2)
          .map((n) => `${n.nodeName} @ ${Math.round(n.utilization * 100)}%`)
          .join(', ')}) to reclaim monthly cloud spend.`,
      );
    }
    if (costBullets.length === 0) {
      costBullets.push(
        `All ${costSummary.regionalBreakdown.length} deployment regions operate within configured monthly budget caps (${formatUsd(
          costSummary.totalMonthlyCostUsd,
        )}/mo total).`,
      );
    }

    overallHealthScore = clampScore((securityScore + reliabilityScore + costScore) / 3);
    postureLabel = derivePostureLabel(overallHealthScore);
    executiveNarrative = `${blueprint.name} deploys ${blueprint.nodes.length} components (${costSummary.totalReplicas} replicas) across ${costSummary.providerBreakdown.length} cloud environment${
      costSummary.providerBreakdown.length === 1 ? '' : 's'
    } under a ${blueprint.deploymentStrategy} strategy. Projected infrastructure spend is ${formatUsd(
      costSummary.totalMonthlyCostUsd,
    )}/month (${formatUsd(costSummary.projectedAnnualCostUsd)}/year) with ${
      perfReport.endToEndP99Ms
    }ms P99 latency at ${perfReport.targetRps.toLocaleString()} RPS and ${
      complianceReport.violations.length
    } active compliance flag${complianceReport.violations.length === 1 ? '' : 's'}.`;

    pillars = {
      security: {
        label: 'Security',
        score: securityScore,
        summary:
          complianceReport.violations.length === 0
            ? 'Zero active policy violations across boundaries.'
            : `${complianceReport.violations.length} compliance finding(s) require attention.`,
        bullets: securityBullets,
      },
      reliability: {
        label: 'Reliability',
        score: reliabilityScore,
        summary: `${perfReport.availabilityPct.toFixed(2)}% availability · ${
          perfReport.bottleneckCount
        } bottleneck(s) at ${perfReport.targetRps.toLocaleString()} RPS.`,
        bullets: reliabilityBullets,
      },
      costOptimization: {
        label: 'Cost Optimization',
        score: costScore,
        summary:
          costSummary.budgetAlerts.length === 0
            ? 'All regional monthly caps satisfied.'
            : `${costSummary.budgetAlerts.length} region(s) exceed budget limits.`,
        bullets: costBullets,
      },
    };
  }

  return {
    generatedAtIso,
    blueprintId: blueprint.id,
    blueprintName: blueprint.name,
    blueprintSubtitle: blueprint.subtitle,
    paradigm: blueprint.paradigm,
    deploymentStrategy: blueprint.deploymentStrategy,
    healthSource,
    healthModelLabel,
    overallHealthScore,
    postureLabel,
    executiveNarrative,
    pillars,
    kpis: {
      totalMonthlyCostUsd: costSummary.totalMonthlyCostUsd,
      projectedAnnualCostUsd: costSummary.projectedAnnualCostUsd,
      endToEndP50Ms: perfReport.endToEndP50Ms,
      endToEndP95Ms: perfReport.endToEndP95Ms,
      endToEndP99Ms: perfReport.endToEndP99Ms,
      availabilityPct: perfReport.availabilityPct,
      targetRps: perfReport.targetRps,
      nodeCount: blueprint.nodes.length,
      edgeCount: blueprint.edges.length,
      totalReplicas: costSummary.totalReplicas,
      complianceScorePct: complianceReport.scorePct,
      bottleneckCount: perfReport.bottleneckCount,
      budgetAlertCount: costSummary.budgetAlerts.length,
    },
    providerBreakdown: costSummary.providerBreakdown,
    regionalBreakdown: costSummary.regionalBreakdown,
    budgetAlerts: costSummary.budgetAlerts,
    topCostNodes: costSummary.nodeLineItems.slice(0, 8),
    complianceViolations: complianceReport.violations,
  };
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

const CATEGORY_BADGE_HEX: Record<string, string> = {
  ingress: '#0284c7',
  compute: '#2563eb',
  messaging: '#7c3aed',
  database: '#059669',
  storage: '#d97706',
  observability: '#0891b2',
  security: '#dc2626',
};

/**
 * Generates a self-contained, high-clarity SVG snapshot of the current visual
 * architecture canvas (cloud provider boundary zones, component shapes,
 * orthogonal connectors with protocol badges, and budget/policy alerts)
 * suitable for both interactive modal preview and embedding into the PDF.
 */
export function renderArchitectureSnapshotSvg(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  complianceReport: ComplianceReport,
  costSummary: BlueprintCostSummary,
  width = 1200,
  height = 560,
): string {
  const nodes = blueprint.nodes;
  const edges = blueprint.edges;
  const nodeById = new Map(nodes.map((n) => [n.id, n]));
  const metricById = new Map(perfReport.nodeMetrics.map((m) => [m.nodeId, m]));
  const overBudgetIds = new Set(costSummary.overBudgetNodeIds);
  const clusters = computeProviderClusters(nodes, CANVAS_NODE_WIDTH, CANVAS_NODE_HEIGHT);

  // Compute world bounds including provider cluster boxes
  const footerHeight = 40;
  const usableHeight = height - footerHeight;

  let minX = 0;
  let minY = 0;
  let maxX = 1100;
  let maxY = 500;

  if (nodes.length > 0) {
    const xs = [
      ...nodes.map((n) => n.x),
      ...clusters.map((c) => c.x),
    ];
    const ys = [
      ...nodes.map((n) => n.y),
      ...clusters.map((c) => c.y),
    ];
    const maxXs = [
      ...nodes.map((n) => n.x + CANVAS_NODE_WIDTH),
      ...clusters.map((c) => c.x + c.width),
    ];
    const maxYs = [
      ...nodes.map((n) => n.y + CANVAS_NODE_HEIGHT),
      ...clusters.map((c) => c.y + c.height),
    ];
    minX = Math.min(...xs) - 24;
    minY = Math.min(...ys) - 24;
    maxX = Math.max(...maxXs) + 24;
    maxY = Math.max(...maxYs) + 24;
  }

  const worldW = Math.max(1, maxX - minX);
  const worldH = Math.max(1, maxY - minY);
  const pad = 24;
  const scale = Math.min(
    (width - pad * 2) / worldW,
    (usableHeight - pad * 2) / worldH,
    1.08,
  );
  const offsetX = Math.round((width - worldW * scale) / 2 - minX * scale);
  const offsetY = Math.round((usableHeight - worldH * scale) / 2 - minY * scale);

  const clusterMarkup = clusters
    .map((cluster) => {
      const regionStr = truncateText(cluster.regions.join(', '), 34);
      return `
      <g>
        <rect x="${cluster.x}" y="${cluster.y}" width="${cluster.width}" height="${cluster.height}" rx="12"
          fill="${cluster.accentHex}" fill-opacity="0.06"
          stroke="${cluster.accentHex}" stroke-opacity="0.55" stroke-width="1.6" stroke-dasharray="7 5" />
        <rect x="${cluster.x + 12}" y="${cluster.y + 10}" width="${Math.min(cluster.width - 24, 240)}" height="22" rx="5"
          fill="#ffffff" fill-opacity="0.92" stroke="${cluster.accentHex}" stroke-opacity="0.35" stroke-width="1" />
        <circle cx="${cluster.x + 24}" cy="${cluster.y + 21}" r="4" fill="${cluster.accentHex}" />
        <text x="${cluster.x + 34}" y="${cluster.y + 25}" font-family="Inter, system-ui, -apple-system, sans-serif" font-size="11" font-weight="700" fill="#0f172a">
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
      const isViolating = complianceReport.violatingEdgeIds.includes(edge.id);
      const strokeColor = isViolating
        ? '#dc2626'
        : edge.sync
          ? '#475569'
          : '#7c3aed';
      const dashAttr = edge.sync ? '' : 'stroke-dasharray="6 4"';
      const labelText = escapeXml(edge.protocol);
      const badgeW = Math.max(44, edge.protocol.length * 6.8 + 14);
      return `
      <g>
        <path d="${routed.pathD}" fill="none" stroke="${strokeColor}" stroke-width="1.8" ${dashAttr} marker-end="url(#${
          isViolating ? 'arrow-red' : edge.sync ? 'arrow-slate' : 'arrow-violet'
        })" />
        <rect x="${(routed.labelX - badgeW / 2).toFixed(1)}" y="${(routed.labelY - 9).toFixed(1)}" width="${badgeW.toFixed(1)}" height="18" rx="4"
          fill="#ffffff" stroke="${strokeColor}" stroke-opacity="0.45" stroke-width="1" />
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
      const metric = metricById.get(node.id);
      const hasViol = (complianceReport.violationsByNodeId[node.id]?.length ?? 0) > 0;
      const isOverBudget = overBudgetIds.has(node.id);
      const borderColor = isOverBudget
        ? '#dc2626'
        : hasViol
          ? '#e11d48'
          : metric?.status === 'bottleneck'
            ? '#d97706'
            : '#cbd5e1';
      const borderW = isOverBudget || hasViol ? '2.2' : '1.4';
      const monthlyCost = node.replicas * node.monthlyCostPerReplica;
      const utilPct = metric ? Math.round(metric.utilization * 100) : 0;

      return `
      <g>
        <rect x="${node.x + 2}" y="${node.y + 3}" width="${CANVAS_NODE_WIDTH}" height="${CANVAS_NODE_HEIGHT}" rx="10"
          fill="#0f172a" fill-opacity="0.06" />
        <rect x="${node.x}" y="${node.y}" width="${CANVAS_NODE_WIDTH}" height="${CANVAS_NODE_HEIGHT}" rx="10"
          fill="#ffffff" stroke="${borderColor}" stroke-width="${borderW}" />
        <rect x="${node.x}" y="${node.y}" width="6" height="${CANVAS_NODE_HEIGHT}" rx="3" fill="${meta.accentHex}" />
        <rect x="${node.x + 14}" y="${node.y + 13}" width="26" height="26" rx="6" fill="${catColor}" fill-opacity="0.12" stroke="${catColor}" stroke-opacity="0.35" stroke-width="1" />
        <text x="${node.x + 27}" y="${node.y + 30}" text-anchor="middle"
          font-family="Inter, system-ui, sans-serif" font-size="11" font-weight="700" fill="${catColor}">
          ${escapeXml(node.category.slice(0, 2).toUpperCase())}
        </text>
        <text x="${node.x + 48}" y="${node.y + 25}" font-family="Inter, system-ui, sans-serif" font-size="12" font-weight="700" fill="#0f172a">
          ${escapeXml(truncateText(node.name, 22))}
        </text>
        <text x="${node.x + 48}" y="${node.y + 40}" font-family="Inter, system-ui, sans-serif" font-size="10" fill="#475569">
          ${escapeXml(truncateText(node.serviceType, 25))}
        </text>
        <line x1="${node.x + 14}" y1="${node.y + 52}" x2="${node.x + CANVAS_NODE_WIDTH - 12}" y2="${node.y + 52}" stroke="#e2e8f0" stroke-width="1" />
        <text x="${node.x + 14}" y="${node.y + 69}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" fill="#334155">
          ${escapeXml(truncateText(`${meta.shortLabel} · ${node.region}`, 18))}
        </text>
        <text x="${node.x + CANVAS_NODE_WIDTH - 12}" y="${node.y + 69}" text-anchor="end"
          font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" fill="${
            isOverBudget ? '#dc2626' : '#0f172a'
          }">
          ${node.replicas}x · ${escapeXml(formatUsd(monthlyCost))}/m
        </text>
        <text x="${node.x + 14}" y="${node.y + 85}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" fill="#64748b">
          Load ${utilPct}% · P99 ${metric?.p99Ms ?? node.baseLatencyMs}ms
        </text>
        ${
          isOverBudget || hasViol
            ? `<text x="${node.x + CANVAS_NODE_WIDTH - 12}" y="${node.y + 85}" text-anchor="end"
                font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5" font-weight="700" fill="#dc2626">
                ${isOverBudget ? 'OVER BUDGET' : 'POLICY FLAG'}
              </text>`
            : ''
        }
      </g>`;
    })
    .join('');

  const legendItems = costSummary.providerBreakdown
    .map(
      (p) => `${p.shortLabel}: ${p.nodeCount} nodes (${formatUsd(p.monthlyCostUsd)}/mo)`,
    )
    .join('   |   ');

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${escapeXml(
    `${blueprint.name} architecture canvas snapshot`,
  )}">
  <defs>
    <pattern id="arch-dot-grid" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1" fill="#cbd5e1" />
    </pattern>
    <marker id="arrow-slate" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#475569" />
    </marker>
    <marker id="arrow-violet" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#7c3aed" />
    </marker>
    <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 1 L 10 5 L 0 9 z" fill="#dc2626" />
    </marker>
  </defs>
  <rect x="0" y="0" width="${width}" height="${height}" fill="#f8fafc" />
  <rect x="0" y="0" width="${width}" height="${usableHeight}" fill="url(#arch-dot-grid)" />
  <g transform="translate(${offsetX}, ${offsetY}) scale(${scale.toFixed(4)})">
    ${clusterMarkup}
    ${edgeMarkup}
    ${nodeMarkup}
  </g>
  <rect x="0" y="${usableHeight}" width="${width}" height="${footerHeight}" fill="#0f172a" />
  <text x="18" y="${usableHeight + 24}" font-family="Inter, system-ui, sans-serif" font-size="11.5" font-weight="600" fill="#f8fafc">
    ${escapeXml(truncateText(blueprint.name, 42))} · ${nodes.length} Components · ${edges.length} Links
  </text>
  <text x="${width - 18}" y="${usableHeight + 24}" text-anchor="end" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" fill="#94a3b8">
    ${escapeXml(truncateText(legendItems || 'Multi-Cloud Architecture Snapshot', 92))}
  </text>
</svg>`;
}

async function rasterizeSvgToPngDataUrl(
  svgString: string,
  pixelWidth = 2400,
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

function sanitizePdfFilename(blueprintId: string): string {
  const clean = blueprintId
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${clean || 'strataarch-blueprint'}-executive-summary.pdf`;
}

/**
 * Generates and downloads a multi-page Executive Summary PDF document containing:
 *  - Page 1: Executive header, KPI strip, embedded high-DPI Visual Canvas Snapshot,
 *    and executive architectural narrative.
 *  - Page 2: Well-Architected Health Score pillar breakdown (Security, Reliability,
 *    Cost Optimization), Cloud Provider & Regional Budget Cost Breakdown, and top
 *    component cost/capacity ledger.
 */
export async function exportExecutiveSummaryPdf(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  complianceReport: ComplianceReport,
  costSummary: BlueprintCostSummary,
  healthReport?: ArchitectureHealthScoreReport | null,
): Promise<{ filename: string; pageCount: number; model: ExecutiveSummaryModel }> {
  const model = buildExecutiveSummaryModel(
    blueprint,
    perfReport,
    complianceReport,
    costSummary,
    healthReport,
  );
  const snapshotSvg = renderArchitectureSnapshotSvg(
    blueprint,
    perfReport,
    complianceReport,
    costSummary,
    1200,
    560,
  );
  const snapshotPng = await rasterizeSvgToPngDataUrl(snapshotSvg, 2400, 1120);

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

  // =========================================================================
  // PAGE 1: Executive Header + KPI Strip + Visual Architecture Canvas Snapshot
  // =========================================================================
  doc.setFillColor(15, 23, 42); // slate-900
  doc.rect(0, 0, pageW, 64, 'F');

  doc.setTextColor(248, 250, 252);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.text('StrataArch  |  Architecture Executive Summary', margin, 28);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `${model.blueprintName}  ·  ${model.deploymentStrategy}  ·  ${model.paradigm}`,
    margin,
    46,
  );

  const generatedLabel = `Generated ${new Date(model.generatedAtIso).toLocaleString()}`;
  doc.text(generatedLabel, pageW - margin, 28, { align: 'right' });
  doc.text(
    `Health Source: ${model.healthModelLabel}`,
    pageW - margin,
    46,
    { align: 'right' },
  );

  // KPI Strip (5 cards across top)
  const kpiY = 78;
  const kpiH = 54;
  const kpiGap = 10;
  const kpiW = (contentW - kpiGap * 4) / 5;
  const scoreColor: [number, number, number] =
    model.overallHealthScore >= 82
      ? [5, 150, 105]
      : model.overallHealthScore >= 60
        ? [217, 119, 6]
        : [220, 38, 38];

  const kpiCards: Array<{
    label: string;
    value: string;
    sub: string;
    accent?: [number, number, number];
  }> = [
    {
      label: 'ARCHITECTURE HEALTH',
      value: `${model.overallHealthScore} / 100`,
      sub: model.postureLabel,
      accent: scoreColor,
    },
    {
      label: 'MONTHLY CLOUD SPEND',
      value: `${formatUsd(model.kpis.totalMonthlyCostUsd)}/mo`,
      sub: `${formatUsd(model.kpis.projectedAnnualCostUsd)}/yr projected`,
      accent: model.kpis.budgetAlertCount > 0 ? [220, 38, 38] : [15, 23, 42],
    },
    {
      label: 'END-TO-END P99 SLA',
      value: `${model.kpis.endToEndP99Ms} ms`,
      sub: `P50 ${model.kpis.endToEndP50Ms}ms @ ${model.kpis.targetRps.toLocaleString()} RPS`,
      accent: model.kpis.bottleneckCount > 0 ? [217, 119, 6] : [15, 23, 42],
    },
    {
      label: 'AVAILABILITY',
      value: `${model.kpis.availabilityPct.toFixed(2)}%`,
      sub: `${model.kpis.bottleneckCount} bottleneck${model.kpis.bottleneckCount === 1 ? '' : 's'}`,
    },
    {
      label: 'TOPOLOGY & POLICY',
      value: `${model.kpis.nodeCount} Nodes · ${model.kpis.edgeCount} Links`,
      sub: `${model.kpis.totalReplicas} replicas · Policy ${model.kpis.complianceScorePct}%`,
    },
  ];

  kpiCards.forEach((card, i) => {
    const x = margin + i * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, kpiY, kpiW, kpiH, 5, 5, 'FD');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7);
    doc.setTextColor(100, 116, 139);
    doc.text(card.label, x + 10, kpiY + 15);

    doc.setFontSize(12.5);
    const [r, g, b] = card.accent ?? [15, 23, 42];
    doc.setTextColor(r, g, b);
    doc.text(card.value, x + 10, kpiY + 33);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(truncateText(card.sub, 30), x + 10, kpiY + 46);
  });

  // Visual Architecture Canvas Snapshot section
  const snapTitleY = 150;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Visual Architecture Canvas Snapshot', margin, snapTitleY);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(
    'Multi-cloud provider boundaries, active components, and protocol links',
    pageW - margin,
    snapTitleY,
    { align: 'right' },
  );

  const imgBoxY = snapTitleY + 8;
  const imgBoxW = contentW;
  const imgBoxH = 345;
  doc.setDrawColor(203, 213, 225);
  doc.setFillColor(248, 250, 252);
  doc.roundedRect(margin, imgBoxY, imgBoxW, imgBoxH, 6, 6, 'FD');

  if (snapshotPng) {
    const aspect = 1200 / 560;
    let drawW = imgBoxW - 8;
    let drawH = drawW / aspect;
    if (drawH > imgBoxH - 8) {
      drawH = imgBoxH - 8;
      drawW = drawH * aspect;
    }
    const drawX = margin + (imgBoxW - drawW) / 2;
    const drawY = imgBoxY + (imgBoxH - drawH) / 2;
    doc.addImage(snapshotPng, 'PNG', drawX, drawY, drawW, drawH);
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(10);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Visual snapshot (${model.kpis.nodeCount} nodes, ${model.kpis.edgeCount} links)`,
      margin + imgBoxW / 2,
      imgBoxY + imgBoxH / 2,
      { align: 'center' },
    );
  }

  // Executive Narrative Footer Box on Page 1
  const narrY = imgBoxY + imgBoxH + 14;
  doc.setFillColor(241, 245, 249);
  doc.setDrawColor(226, 232, 240);
  doc.roundedRect(margin, narrY, contentW, 48, 5, 5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Executive Overview', margin + 10, narrY + 15);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(51, 65, 85);
  const narrativeLines = doc.splitTextToSize(model.executiveNarrative, contentW - 20);
  doc.text(narrativeLines.slice(0, 2), margin + 10, narrY + 29);

  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Page 1 of 2  ·  StrataArch Executive Summary', pageW - margin, pageH - 12, {
    align: 'right',
  });

  // =========================================================================
  // PAGE 2: Well-Architected Health Scores + Cost Breakdown + Component Ledger
  // =========================================================================
  doc.addPage('a4', 'landscape');

  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageW, 44, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(248, 250, 252);
  doc.text(`${model.blueprintName}  ·  Health Scores & Cost Breakdown`, margin, 27);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(148, 163, 184);
  doc.text(
    `Overall Health: ${model.overallHealthScore}/100 (${model.postureLabel})`,
    pageW - margin,
    27,
    { align: 'right' },
  );

  // Section 1: 3-Column Well-Architected Health Score Pillar Cards
  let cursorY = 62;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(15, 23, 42);
  doc.text('Well-Architected Health Score Breakdown', margin, cursorY);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(100, 116, 139);
  doc.text(model.healthModelLabel, pageW - margin, cursorY, { align: 'right' });

  cursorY += 10;
  const pillarList = [
    model.pillars.security,
    model.pillars.reliability,
    model.pillars.costOptimization,
  ];
  const pillarGap = 12;
  const pillarW = (contentW - pillarGap * 2) / 3;
  const pillarH = 158;

  pillarList.forEach((pillar, idx) => {
    const px = margin + idx * (pillarW + pillarGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(px, cursorY, pillarW, pillarH, 6, 6, 'FD');

    const pColor: [number, number, number] =
      pillar.score >= 82
        ? [5, 150, 105]
        : pillar.score >= 60
          ? [217, 119, 6]
          : [220, 38, 38];

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(15, 23, 42);
    doc.text(pillar.label, px + 12, cursorY + 19);

    doc.setFontSize(11);
    doc.setTextColor(pColor[0], pColor[1], pColor[2]);
    doc.text(`${pillar.score}/100`, px + pillarW - 12, cursorY + 19, { align: 'right' });

    // Score bar
    doc.setFillColor(226, 232, 240);
    doc.roundedRect(px + 12, cursorY + 26, pillarW - 24, 5, 2, 2, 'F');
    doc.setFillColor(pColor[0], pColor[1], pColor[2]);
    doc.roundedRect(
      px + 12,
      cursorY + 26,
      Math.max(4, ((pillarW - 24) * pillar.score) / 100),
      5,
      2,
      2,
      'F',
    );

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(71, 85, 105);
    const sumLines = doc.splitTextToSize(pillar.summary, pillarW - 24);
    doc.text(sumLines.slice(0, 2), px + 12, cursorY + 44);

    let bulletY = cursorY + 66;
    doc.setFontSize(7.4);
    doc.setTextColor(30, 41, 59);
    for (const bullet of pillar.bullets.slice(0, 3)) {
      const wrapped = doc.splitTextToSize(`• ${bullet}`, pillarW - 24);
      const shown = wrapped.slice(0, 2);
      if (bulletY + shown.length * 10 > cursorY + pillarH - 6) break;
      doc.text(shown, px + 12, bulletY);
      bulletY += shown.length * 10 + 5;
    }
  });

  // Section 2: Cost Breakdown (Left: Provider & Regional Budget Caps, Right: Top Component Cost Ledger)
  cursorY += pillarH + 22;
  const leftColW = contentW * 0.44;
  const rightColW = contentW - leftColW - 16;
  const rightColX = margin + leftColW + 16;

  // Left: Cloud Provider Cost Split
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Cloud Provider & Regional Budget Breakdown', margin, cursorY);

  let leftY = cursorY + 14;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, leftY - 10, leftColW, 16, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('PROVIDER', margin + 6, leftY);
  doc.text('NODES', margin + leftColW * 0.44, leftY, { align: 'right' });
  doc.text('MONTHLY', margin + leftColW * 0.74, leftY, { align: 'right' });
  doc.text('SHARE', margin + leftColW - 6, leftY, { align: 'right' });

  leftY += 16;
  doc.setFont('helvetica', 'normal');
  for (const prov of model.providerBreakdown.slice(0, 5)) {
    doc.setTextColor(15, 23, 42);
    doc.text(truncateText(prov.label, 24), margin + 6, leftY);
    doc.text(`${prov.nodeCount} (${prov.replicaCount}x)`, margin + leftColW * 0.44, leftY, {
      align: 'right',
    });
    doc.setFont('helvetica', 'bold');
    doc.text(formatUsd(prov.monthlyCostUsd), margin + leftColW * 0.74, leftY, { align: 'right' });
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`${prov.sharePct}%`, margin + leftColW - 6, leftY, { align: 'right' });
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, leftY + 4, margin + leftColW, leftY + 4);
    leftY += 16;
  }

  // Regional Budget Cap Compliance sub-table
  leftY += 10;
  doc.setFillColor(241, 245, 249);
  doc.rect(margin, leftY - 10, leftColW, 16, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('REGION', margin + 6, leftY);
  doc.text('SPEND / CAP', margin + leftColW * 0.68, leftY, { align: 'right' });
  doc.text('STATUS', margin + leftColW - 6, leftY, { align: 'right' });

  leftY += 16;
  for (const reg of model.regionalBreakdown.slice(0, 6)) {
    if (leftY > pageH - 28) break;
    doc.setFont('helvetica', 'normal');
    doc.setTextColor(15, 23, 42);
    doc.text(truncateText(reg.region, 20), margin + 6, leftY);
    doc.text(
      `${formatUsd(reg.monthlyCostUsd)} / ${formatUsd(reg.budgetLimitUsd)}`,
      margin + leftColW * 0.68,
      leftY,
      { align: 'right' },
    );
    doc.setFont('helvetica', 'bold');
    if (reg.exceeded) {
      doc.setTextColor(220, 38, 38);
      doc.text(`+${formatUsd(reg.overageUsd)} OVER`, margin + leftColW - 6, leftY, {
        align: 'right',
      });
    } else {
      doc.setTextColor(5, 150, 105);
      doc.text(`${reg.utilizationPct}% OK`, margin + leftColW - 6, leftY, { align: 'right' });
    }
    doc.setDrawColor(226, 232, 240);
    doc.line(margin, leftY + 4, margin + leftColW, leftY + 4);
    leftY += 16;
  }

  // Right: Top Component Cost & Capacity Ledger
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10);
  doc.setTextColor(15, 23, 42);
  doc.text('Top Component Cost & Capacity Ledger', rightColX, cursorY);

  let rightY = cursorY + 14;
  doc.setFillColor(241, 245, 249);
  doc.rect(rightColX, rightY - 10, rightColW, 16, 'F');
  doc.setFontSize(7.5);
  doc.setTextColor(71, 85, 105);
  doc.text('COMPONENT', rightColX + 6, rightY);
  doc.text('CLOUD / REGION', rightColX + rightColW * 0.44, rightY);
  doc.text('REPLICAS', rightColX + rightColW * 0.72, rightY, { align: 'right' });
  doc.text('MONTHLY', rightColX + rightColW * 0.88, rightY, { align: 'right' });
  doc.text('SHARE', rightColX + rightColW - 6, rightY, { align: 'right' });

  rightY += 16;
  for (const item of model.topCostNodes) {
    const tagSummary = formatMetadataTagsSummary(item.metadataTags, ' · ');
    const rowStep = tagSummary ? 24 : 18;
    if (rightY + (tagSummary ? 6 : 0) > pageH - 42) break;
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(
      item.exceedsRegionalBudget ? 220 : 15,
      item.exceedsRegionalBudget ? 38 : 23,
      item.exceedsRegionalBudget ? 38 : 42,
    );
    doc.text(truncateText(item.nodeName, 24), rightColX + 6, rightY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(
      `${item.provider.toUpperCase()} · ${truncateText(item.region, 14)}`,
      rightColX + rightColW * 0.44,
      rightY,
    );
    doc.text(`${item.replicas}x`, rightColX + rightColW * 0.72, rightY, { align: 'right' });

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(formatUsd(item.monthlySubtotalUsd), rightColX + rightColW * 0.88, rightY, {
      align: 'right',
    });

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(71, 85, 105);
    doc.text(`${item.sharePct}%`, rightColX + rightColW - 6, rightY, { align: 'right' });

    if (tagSummary) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.4);
      doc.setTextColor(2, 132, 199);
      doc.text(truncateText(`Tags: ${tagSummary}`, 68), rightColX + 6, rightY + 9);
    }

    doc.setDrawColor(226, 232, 240);
    doc.line(
      rightColX,
      rightY + (tagSummary ? 12 : 4),
      rightColX + rightColW,
      rightY + (tagSummary ? 12 : 4),
    );
    rightY += rowStep;
  }

  // Total Footer Summary Line under Component Ledger
  rightY += 6;
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(rightColX, rightY - 11, rightColW, 22, 4, 4, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(248, 250, 252);
  doc.text(
    `Total Projected Infrastructure Spend (${model.kpis.nodeCount} components · ${model.kpis.totalReplicas} replicas)`,
    rightColX + 8,
    rightY + 3,
  );
  doc.text(
    `${formatUsd(model.kpis.totalMonthlyCostUsd)}/mo  (${formatUsd(model.kpis.projectedAnnualCostUsd)}/yr)`,
    rightColX + rightColW - 8,
    rightY + 3,
    { align: 'right' },
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(148, 163, 184);
  doc.text('Page 2 of 2  ·  StrataArch Executive Summary', pageW - margin, pageH - 12, {
    align: 'right',
  });

  const filename = sanitizePdfFilename(blueprint.id);
  doc.save(filename);

  return {
    filename,
    pageCount: 2,
    model,
  };
}
