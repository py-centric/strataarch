import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  ComplianceReport,
  ComplianceViolation,
} from '../types/architecture';
import { evaluateCompliance, remediateComplianceViolation, resolveNodeEnvironmentStage } from './complianceEngine';
import { BlueprintCostSummary, calculateBlueprintCostSummary, formatUsd } from './costCalculator';

export type ComplianceHeatBand = 'compliant' | 'warning' | 'violation';

export interface NodeComplianceHeatVisual {
  nodeId: string;
  nodeName: string;
  band: ComplianceHeatBand;
  /** Normalized severity intensity in [0, 1] for bar indicator */
  intensity: number;
  violationCount: number;
  warningCount: number;
  primaryBadge: string;
  secondaryLabel: string;
  reasons: string[];
  fillHex: string;
  strokeHex: string;
}

export interface EdgeComplianceHeatVisual {
  edgeId: string;
  band: ComplianceHeatBand;
  strokeHex: string;
}

export interface ComplianceHeatmapReport {
  active: boolean;
  nodesById: Record<string, NodeComplianceHeatVisual>;
  edgesById: Record<string, EdgeComplianceHeatVisual>;
  violationNodeCount: number;
  warningNodeCount: number;
  compliantNodeCount: number;
  topOffender: NodeComplianceHeatVisual | null;
}

export type SecurityHotspotSeverity = 'critical' | 'high' | 'medium';

export type SecurityHotspotCategory =
  | 'environment-isolation'
  | 'tier-segmentation'
  | 'trust-boundary'
  | 'edge-exposure'
  | 'data-protection'
  | 'audit-coverage';

export interface SecurityHotspot {
  id: string;
  code: string;
  severity: SecurityHotspotSeverity;
  category: SecurityHotspotCategory;
  /** Deterministic risk index in [40, 99] */
  riskScore: number;
  title: string;
  threatVector: string;
  remediationLabel: string;
  nodeId: string;
  nodeName: string;
  edgeId?: string;
  /** Underlying compliance rule if backed by a ComplianceViolation */
  linkedViolation?: ComplianceViolation;
  actionKind:
    | 'remediate-violation'
    | 'upgrade-edge-wireguard'
    | 'upgrade-edge-grpc'
    | 'harden-edge-waf'
    | 'harden-db-kms'
    | 'connect-otel-audit';
}

export interface SecurityHotspotReport {
  totalCount: number;
  criticalCount: number;
  highCount: number;
  mediumCount: number;
  maxRiskScore: number;
  postureStatus: 'hardened' | 'review-needed' | 'high-exposure';
  hotspots: SecurityHotspot[];
  hotspotsByNodeId: Record<string, SecurityHotspot[]>;
  hotspotEdgeIds: string[];
}

const COMPLIANCE_HEAT_PALETTE: Record<
  ComplianceHeatBand,
  { fillHex: string; strokeHex: string }
> = {
  compliant: { fillHex: '#10b981', strokeHex: '#059669' }, // Green: compliant
  warning: { fillHex: '#eab308', strokeHex: '#ca8a04' }, // Yellow: non-critical best-practice warnings
  violation: { fillHex: '#ef4444', strokeHex: '#dc2626' }, // Red: security or budget policy violations
};

const EDGE_SHIELD_KEYWORDS = [
  'waf',
  'armor',
  'shield',
  'cloudflare',
  'front door',
  'mtls',
  'wireguard',
  'oauth',
  'oidc',
  'jwt',
];

const DATA_ENCRYPTION_KEYWORDS = [
  'kms',
  'cmk',
  'tls',
  'iam-auth',
  'vault',
  'encrypted',
  'object lock',
  'spanner-tls',
  'pgx-tls',
];

function nodeHasEdgeShielding(node: ArchNode, blueprint: ArchitectureBlueprint): boolean {
  const text = `${node.name} ${node.serviceType} ${node.libraries.join(' ')}`.toLowerCase();
  if (EDGE_SHIELD_KEYWORDS.some((kw) => text.includes(kw))) {
    return true;
  }
  // Check if routed directly to/from a dedicated security node
  return blueprint.edges.some((e) => {
    if (e.source !== node.id && e.target !== node.id) return false;
    const peerId = e.source === node.id ? e.target : e.source;
    const peer = blueprint.nodes.find((n) => n.id === peerId);
    return peer?.category === 'security' || e.protocol === 'WireGuard';
  });
}

function nodeHasDataEncryptionHardening(node: ArchNode): boolean {
  const text = `${node.serviceType} ${node.libraries.join(' ')} ${JSON.stringify(
    node.metadataTags ?? {},
  )}`.toLowerCase();
  return DATA_ENCRYPTION_KEYWORDS.some((kw) => text.includes(kw));
}

/**
 * Evaluates Best-Practice Warnings (non-critical architectural advisories) per node
 * beyond hard security/budget policy violations.
 */
export function collectBestPracticeWarningsForNode(
  node: ArchNode,
  blueprint: ArchitectureBlueprint,
  complianceViolations: ComplianceViolation[],
  regionalUtilizationPct: number,
  exceedsRegionalBudget: boolean,
): string[] {
  const warnings: string[] = [];
  const stage = resolveNodeEnvironmentStage(node);

  // 1. Non-critical compliance warnings (e.g., HA-003 single replica SPOF, DATA-005 protocol warning)
  for (const v of complianceViolations) {
    if (v.severity === 'warning') {
      warnings.push(`${v.ruleCode}: ${v.title}`);
    }
  }

  // 2. Regional budget approaching threshold (75% - 100% of cap without exceeding)
  if (!exceedsRegionalBudget && regionalUtilizationPct >= 75) {
    warnings.push(
      `Region ${node.region} at ${Math.round(regionalUtilizationPct)}% of monthly budget cap`,
    );
  }

  // 3. Observability trace blindspot: production Tier 1 compute node when an OTel/observability collector exists in blueprint
  const hasObservabilityCollector = blueprint.nodes.some((n) => n.category === 'observability');
  if (stage === 'production' && node.category === 'compute' && hasObservabilityCollector) {
    const exportsOtlp = blueprint.edges.some(
      (e) =>
        e.source === node.id &&
        (e.protocol === 'OTLP' ||
          blueprint.nodes.find((n) => n.id === e.target)?.category === 'observability'),
    );
    const hasOtelLib = node.libraries.some((lib) =>
      /otel|opentelemetry|tracing|jaeger|prometheus/i.test(lib),
    );
    if (!exportsOtlp && !hasOtelLib) {
      warnings.push('No OTLP telemetry export or tracing library configured');
    } else if (!exportsOtlp) {
      warnings.push('No active OTLP link wired to observability collector');
    }
  }

  // 4. Cross-cloud HTTP/2 link without mTLS/gRPC/WireGuard
  const crossCloudHttpEdges = blueprint.edges.filter((e) => {
    if (e.source !== node.id && e.target !== node.id) return false;
    const src = blueprint.nodes.find((n) => n.id === e.source);
    const dst = blueprint.nodes.find((n) => n.id === e.target);
    if (!src || !dst) return false;
    return (
      src.provider !== dst.provider &&
      src.provider !== 'on-prem' &&
      dst.provider !== 'on-prem' &&
      e.protocol === 'HTTP/2'
    );
  });
  if (crossCloudHttpEdges.length > 0 && node.category !== 'ingress') {
    warnings.push('Cross-cloud HTTP/2 transit without mTLS gRPC or WireGuard mesh');
  }

  // 5. Production stateful database/storage without encryption-at-rest / KMS library marker
  if (
    stage === 'production' &&
    (node.category === 'database' || node.category === 'storage') &&
    !nodeHasDataEncryptionHardening(node)
  ) {
    warnings.push('Missing explicit KMS / CMK encryption-at-rest hardening');
  }

  return warnings;
}

/**
 * Evaluates the Compliance Heatmap overlay across all nodes and edges:
 * - Red (`violation`): Violations of security policy (critical compliance rules) or regional budget policy.
 * - Yellow (`warning`): Non-critical compliance or architectural best-practice warnings.
 * - Green (`compliant`): Meets security, budget, and best-practice standards.
 */
export function evaluateComplianceHeatmap(
  blueprint: ArchitectureBlueprint,
  complianceReport?: ComplianceReport,
  costSummary?: BlueprintCostSummary,
): ComplianceHeatmapReport {
  if (blueprint.nodes.length === 0) {
    return {
      active: false,
      nodesById: {},
      edgesById: {},
      violationNodeCount: 0,
      warningNodeCount: 0,
      compliantNodeCount: 0,
      topOffender: null,
    };
  }

  const effectiveCompliance = complianceReport ?? evaluateCompliance(blueprint);
  const effectiveCost = costSummary ?? calculateBlueprintCostSummary(blueprint);

  const regionStatusByRegion = new Map(
    effectiveCost.regionalBreakdown.map((r) => [r.region, r]),
  );

  const nodesById: Record<string, NodeComplianceHeatVisual> = {};
  let violationNodeCount = 0;
  let warningNodeCount = 0;
  let compliantNodeCount = 0;
  let topOffender: NodeComplianceHeatVisual | null = null;

  for (const node of blueprint.nodes) {
    const nodeViolations = effectiveCompliance.violationsByNodeId[node.id] ?? [];
    const criticalPolicyViolations = nodeViolations.filter((v) => v.severity === 'critical');
    const budgetAlert = effectiveCost.alertsByNodeId[node.id];
    const exceedsBudget = Boolean(budgetAlert);
    const regionStats = regionStatusByRegion.get(node.region);
    const regionalUtilizationPct = regionStats?.utilizationPct ?? 0;

    const bestPracticeWarnings = collectBestPracticeWarningsForNode(
      node,
      blueprint,
      nodeViolations,
      regionalUtilizationPct,
      exceedsBudget,
    );

    const violationReasons: string[] = [
      ...criticalPolicyViolations.map((v) => `${v.ruleCode}: ${v.title}`),
    ];
    if (exceedsBudget && budgetAlert) {
      violationReasons.push(
        `Budget Policy: ${node.region} exceeds ${formatUsd(budgetAlert.budgetLimitUsd)}/mo cap (+${formatUsd(budgetAlert.overageUsd)})`,
      );
    }

    const totalViolations = violationReasons.length;
    const totalWarnings = bestPracticeWarnings.length;

    let band: ComplianceHeatBand = 'compliant';
    let intensity = 0.16;
    let primaryBadge = 'COMPLIANT';
    let secondaryLabel = 'Policy OK';

    if (totalViolations > 0) {
      band = 'violation';
      intensity = Math.min(1, 0.78 + totalViolations * 0.1);
      violationNodeCount += 1;

      if (criticalPolicyViolations.length > 0 && exceedsBudget) {
        primaryBadge = `${criticalPolicyViolations[0].ruleCode}+CAP`;
        secondaryLabel = `${totalViolations} violations`;
      } else if (criticalPolicyViolations.length > 0) {
        primaryBadge = criticalPolicyViolations[0].ruleCode;
        secondaryLabel = 'Policy violation';
      } else {
        primaryBadge = 'BUDGET CAP';
        secondaryLabel = `+${formatUsd(budgetAlert!.overageUsd)}/mo`;
      }
    } else if (totalWarnings > 0) {
      band = 'warning';
      intensity = Math.min(0.72, 0.45 + totalWarnings * 0.1);
      warningNodeCount += 1;

      const warnCompliance = nodeViolations.find((v) => v.severity === 'warning');
      if (warnCompliance) {
        primaryBadge = warnCompliance.ruleCode;
      } else if (regionalUtilizationPct >= 75) {
        primaryBadge = `CAP ${Math.round(regionalUtilizationPct)}%`;
      } else {
        primaryBadge = 'ADVISORY';
      }
      secondaryLabel =
        totalWarnings === 1 ? '1 warning' : `${totalWarnings} warnings`;
    } else {
      compliantNodeCount += 1;
    }

    const palette = COMPLIANCE_HEAT_PALETTE[band];
    const visual: NodeComplianceHeatVisual = {
      nodeId: node.id,
      nodeName: node.name,
      band,
      intensity,
      violationCount: totalViolations,
      warningCount: totalWarnings,
      primaryBadge,
      secondaryLabel,
      reasons: [...violationReasons, ...bestPracticeWarnings],
      fillHex: palette.fillHex,
      strokeHex: palette.strokeHex,
    };

    nodesById[node.id] = visual;

    if (
      !topOffender ||
      visual.violationCount > topOffender.violationCount ||
      (visual.violationCount === topOffender.violationCount &&
        visual.warningCount > topOffender.warningCount)
    ) {
      if (visual.band !== 'compliant') {
        topOffender = visual;
      }
    }
  }

  const violatingEdgeSet = new Set(effectiveCompliance.violatingEdgeIds);
  const edgesById: Record<string, EdgeComplianceHeatVisual> = {};

  for (const edge of blueprint.edges) {
    const srcVisual = nodesById[edge.source];
    const dstVisual = nodesById[edge.target];
    let band: ComplianceHeatBand = 'compliant';

    if (violatingEdgeSet.has(edge.id)) {
      band = 'violation';
    } else if (srcVisual?.band === 'violation' && dstVisual?.band === 'violation') {
      band = 'violation';
    } else if (srcVisual?.band === 'warning' || dstVisual?.band === 'warning' || srcVisual?.band === 'violation' || dstVisual?.band === 'violation') {
      band = 'warning';
    }

    edgesById[edge.id] = {
      edgeId: edge.id,
      band,
      strokeHex: COMPLIANCE_HEAT_PALETTE[band].strokeHex,
    };
  }

  return {
    active: true,
    nodesById,
    edgesById,
    violationNodeCount,
    warningNodeCount,
    compliantNodeCount,
    topOffender,
  };
}

/**
 * Analyzes an ArchitectureBlueprint for Security Hotspots - attack surface,
 * cross-boundary trust, tier bypass, lateral movement, encryption-at-rest,
 * and audit-trail blindspots - with 1-click deterministic hardening actions.
 */
export function analyzeSecurityHotspots(
  blueprint: ArchitectureBlueprint,
  complianceReport?: ComplianceReport,
): SecurityHotspotReport {
  const effectiveCompliance = complianceReport ?? evaluateCompliance(blueprint);
  const nodeById = new Map(blueprint.nodes.map((n) => [n.id, n]));
  const hotspots: SecurityHotspot[] = [];
  const seenHotspotKeys = new Set<string>();

  // 1. Map active security/environment/network/protocol ComplianceViolations to Security Hotspots
  for (const v of effectiveCompliance.violations) {
    if (v.ruleCode === 'HA-003') {
      // HA-003 is availability SPOF rather than a security hotspot unless on ingress/security
      continue;
    }

    const primaryNodeId = v.affectedNodeIds[0];
    const primaryNode = primaryNodeId ? nodeById.get(primaryNodeId) : undefined;
    if (!primaryNode) continue;

    const category: SecurityHotspotCategory =
      v.ruleCode === 'ENV-001'
        ? 'environment-isolation'
        : v.ruleCode === 'NET-002'
          ? 'tier-segmentation'
          : v.ruleCode === 'SEC-004'
            ? 'trust-boundary'
            : 'data-protection';

    const severity: SecurityHotspotSeverity =
      v.severity === 'critical' ? 'critical' : 'high';

    const riskScore =
      v.ruleCode === 'NET-002'
        ? 96
        : v.ruleCode === 'SEC-004'
          ? 94
          : v.ruleCode === 'ENV-001'
            ? 91
            : 78;

    const remediationLabel =
      v.ruleCode === 'ENV-001'
        ? `Promote ${primaryNode.name} to isolated production stage`
        : v.ruleCode === 'NET-002'
          ? 'Remove direct public-to-data bypass link'
          : v.ruleCode === 'SEC-004'
            ? 'Encrypt on-prem link with WireGuard tunnel'
            : 'Enforce SQL/TLS authenticated database transport';

    const hsId = `hs-pol-${v.id}`;
    seenHotspotKeys.add(`${v.ruleCode}:${primaryNode.id}:${v.affectedEdgeIds[0] ?? ''}`);
    hotspots.push({
      id: hsId,
      code: v.ruleCode,
      severity,
      category,
      riskScore,
      title: v.title,
      threatVector: v.description,
      remediationLabel,
      nodeId: primaryNode.id,
      nodeName: primaryNode.name,
      edgeId: v.affectedEdgeIds[0],
      linkedViolation: v,
      actionKind: 'remediate-violation',
    });
  }

  // 2. Unshielded Public Edge Ingress Hotspot (HS-WAF)
  for (const node of blueprint.nodes) {
    if (node.category === 'ingress' || node.tier === 0) {
      if (!nodeHasEdgeShielding(node, blueprint)) {
        const reachesData = blueprint.edges.some((e) => {
          if (e.source !== node.id) return false;
          const hop1 = nodeById.get(e.target);
          if (!hop1) return false;
          if (hop1.category === 'database' || hop1.category === 'storage') return true;
          return blueprint.edges.some((e2) => {
            if (e2.source !== hop1.id) return false;
            const hop2 = nodeById.get(e2.target);
            return hop2?.category === 'database' || hop2?.category === 'storage';
          });
        });

        hotspots.push({
          id: `hs-waf-${node.id}`,
          code: 'HS-WAF',
          severity: reachesData ? 'high' : 'medium',
          category: 'edge-exposure',
          riskScore: reachesData ? 82 : 68,
          title: `Unshielded public ingress on ${node.name}`,
          threatVector: `${node.name} accepts external Tier 0 traffic without WAF, DDoS shield, or mTLS gateway libraries attached.`,
          remediationLabel: 'Attach WAF v2 & TLS 1.3 edge policy',
          nodeId: node.id,
          nodeName: node.name,
          actionKind: 'harden-edge-waf',
        });
      }
    }
  }

  // 3. Cross-Cloud Unencrypted / Plain HTTP/2 Trust Boundary Hotspot (HS-XCLOUD)
  for (const edge of blueprint.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;
    if (src.provider === dst.provider) continue;
    // Skip if already covered by SEC-004 on-prem violation
    if (effectiveCompliance.violatingEdgeIds.includes(edge.id)) continue;

    if (edge.protocol === 'HTTP/2') {
      const targetStage = resolveNodeEnvironmentStage(dst);
      const isHigh = dst.category === 'compute' || dst.category === 'database' || targetStage !== 'production';
      hotspots.push({
        id: `hs-xcloud-${edge.id}`,
        code: 'HS-XCLOUD',
        severity: isHigh ? 'high' : 'medium',
        category: 'trust-boundary',
        riskScore: isHigh ? 79 : 65,
        title: `Cross-cloud HTTP/2 boundary (${src.name} → ${dst.name})`,
        threatVector: `Traffic crosses ${src.provider.toUpperCase()} → ${dst.provider.toUpperCase()} WAN over HTTP/2 without WireGuard mesh encryption or mTLS gRPC.`,
        remediationLabel:
          dst.category === 'compute'
            ? 'Upgrade cross-cloud link to mTLS gRPC'
            : 'Encrypt cross-cloud link with WireGuard',
        nodeId: dst.id,
        nodeName: dst.name,
        edgeId: edge.id,
        actionKind: dst.category === 'compute' ? 'upgrade-edge-grpc' : 'upgrade-edge-wireguard',
      });
    }
  }

  // 4. Stateful Database / Storage Encryption-at-Rest & IAM Auth Hotspot (HS-KMS)
  for (const node of blueprint.nodes) {
    if (node.category !== 'database' && node.category !== 'storage') continue;
    if (!nodeHasDataEncryptionHardening(node)) {
      const inboundCount = blueprint.edges.filter((e) => e.target === node.id).length;
      const riskScore = Math.min(84, 64 + inboundCount * 5);
      hotspots.push({
        id: `hs-kms-${node.id}`,
        code: 'HS-KMS',
        severity: inboundCount >= 2 ? 'high' : 'medium',
        category: 'data-protection',
        riskScore,
        title: `Unverified CMK encryption-at-rest on ${node.name}`,
        threatVector: `Stateful ${node.category} ${node.name} (${node.region}) lacks explicit KMS customer-managed key and IAM auth hardening libraries.`,
        remediationLabel: 'Enforce KMS CMK encryption & TLS 1.3 auth',
        nodeId: node.id,
        nodeName: node.name,
        actionKind: 'harden-db-kms',
      });
    }
  }

  // 5. Publicly Reachable Compute without Security Audit Telemetry Sink (HS-AUDIT)
  const collectorNode = blueprint.nodes.find((n) => n.category === 'observability');
  if (collectorNode) {
    const ingressIds = new Set(
      blueprint.nodes
        .filter((n) => n.category === 'ingress' || n.tier === 0)
        .map((n) => n.id),
    );
    for (const node of blueprint.nodes) {
      if (node.category !== 'compute') continue;
      const directlyBehindIngress = blueprint.edges.some(
        (e) => ingressIds.has(e.source) && e.target === node.id,
      );
      if (!directlyBehindIngress) continue;

      const hasAuditLink = blueprint.edges.some(
        (e) =>
          e.source === node.id &&
          (e.target === collectorNode.id || e.protocol === 'OTLP'),
      );
      if (!hasAuditLink) {
        hotspots.push({
          id: `hs-audit-${node.id}`,
          code: 'HS-AUDIT',
          severity: 'medium',
          category: 'audit-coverage',
          riskScore: 58,
          title: `Missing OTLP audit trail from edge-facing ${node.name}`,
          threatVector: `${node.name} handles direct ingress requests without exporting security audit spans to ${collectorNode.name}.`,
          remediationLabel: `Wire OTLP audit stream to ${collectorNode.name}`,
          nodeId: node.id,
          nodeName: node.name,
          actionKind: 'connect-otel-audit',
        });
      }
    }
  }

  // Sort hotspots deterministically by severity and riskScore descending
  const severityRank: Record<SecurityHotspotSeverity, number> = {
    critical: 3,
    high: 2,
    medium: 1,
  };
  hotspots.sort(
    (a, b) =>
      severityRank[b.severity] - severityRank[a.severity] ||
      b.riskScore - a.riskScore ||
      a.id.localeCompare(b.id),
  );

  const hotspotsByNodeId: Record<string, SecurityHotspot[]> = {};
  const hotspotEdgeSet = new Set<string>();
  let criticalCount = 0;
  let highCount = 0;
  let mediumCount = 0;
  let maxRiskScore = 0;

  for (const hs of hotspots) {
    if (hs.severity === 'critical') criticalCount += 1;
    else if (hs.severity === 'high') highCount += 1;
    else mediumCount += 1;

    if (hs.riskScore > maxRiskScore) maxRiskScore = hs.riskScore;

    if (!hotspotsByNodeId[hs.nodeId]) {
      hotspotsByNodeId[hs.nodeId] = [];
    }
    hotspotsByNodeId[hs.nodeId].push(hs);
    if (hs.edgeId) {
      hotspotEdgeSet.add(hs.edgeId);
    }
  }

  const postureStatus: SecurityHotspotReport['postureStatus'] =
    criticalCount > 0 || highCount >= 2
      ? 'high-exposure'
      : hotspots.length > 0
        ? 'review-needed'
        : 'hardened';

  return {
    totalCount: hotspots.length,
    criticalCount,
    highCount,
    mediumCount,
    maxRiskScore,
    postureStatus,
    hotspots,
    hotspotsByNodeId,
    hotspotEdgeIds: Array.from(hotspotEdgeSet),
  };
}

/**
 * Applies a deterministic 1-click hardening mutation to resolve a specific Security Hotspot.
 */
export function hardenSecurityHotspot(
  blueprint: ArchitectureBlueprint,
  hotspot: SecurityHotspot,
): ArchitectureBlueprint {
  if (hotspot.actionKind === 'remediate-violation' && hotspot.linkedViolation) {
    return remediateComplianceViolation(blueprint, hotspot.linkedViolation);
  }

  const nextNodes = blueprint.nodes.map((n) => ({
    ...n,
    libraries: [...n.libraries],
    metadataTags: n.metadataTags ? { ...n.metadataTags } : undefined,
  }));
  const nextEdges: ArchEdge[] = blueprint.edges.map((e) => ({ ...e }));

  switch (hotspot.actionKind) {
    case 'upgrade-edge-wireguard': {
      for (const edge of nextEdges) {
        if (edge.id === hotspot.edgeId) {
          edge.protocol = 'WireGuard';
          edge.sync = true;
        }
      }
      break;
    }
    case 'upgrade-edge-grpc': {
      for (const edge of nextEdges) {
        if (edge.id === hotspot.edgeId) {
          edge.protocol = 'gRPC';
          edge.sync = true;
        }
      }
      break;
    }
    case 'harden-edge-waf': {
      for (const node of nextNodes) {
        if (node.id === hotspot.nodeId) {
          if (!node.libraries.includes('waf-v2')) node.libraries.push('waf-v2');
          if (!node.libraries.includes('tls-1.3')) node.libraries.push('tls-1.3');
          node.metadataTags = { ...(node.metadataTags ?? {}), 'edge-policy': 'waf-enforced' };
        }
      }
      break;
    }
    case 'harden-db-kms': {
      for (const node of nextNodes) {
        if (node.id === hotspot.nodeId) {
          if (!node.libraries.includes('kms-cmk')) node.libraries.push('kms-cmk');
          if (!node.libraries.includes('tls-1.3')) node.libraries.push('tls-1.3');
          node.metadataTags = { ...(node.metadataTags ?? {}), encryption: 'kms-cmk' };
        }
      }
      break;
    }
    case 'connect-otel-audit': {
      const collector = nextNodes.find((n) => n.category === 'observability');
      if (collector) {
        const exists = nextEdges.some(
          (e) => e.source === hotspot.nodeId && e.target === collector.id,
        );
        if (!exists) {
          nextEdges.push({
            id: `e-audit-${hotspot.nodeId}-${collector.id}`,
            source: hotspot.nodeId,
            target: collector.id,
            protocol: 'OTLP',
            sync: false,
            trafficWeight: 0.25,
            latencyOverheadMs: 1,
          });
        }
      }
      break;
    }
  }

  return {
    ...blueprint,
    nodes: nextNodes,
    edges: nextEdges,
  };
}

/**
 * Iteratively hardens all detected Security Hotspots in the blueprint until clean.
 */
export function hardenAllSecurityHotspots(
  blueprint: ArchitectureBlueprint,
): { blueprint: ArchitectureBlueprint; resolvedCount: number } {
  let current = structuredClone(blueprint);
  let resolvedCount = 0;

  for (let pass = 0; pass < 16; pass += 1) {
    const report = analyzeSecurityHotspots(current);
    if (report.hotspots.length === 0) break;
    const target = report.hotspots[0];
    const next = hardenSecurityHotspot(current, target);
    // Guard against no-op to guarantee termination
    const nextReport = analyzeSecurityHotspots(next);
    if (nextReport.hotspots.length >= report.hotspots.length) {
      break;
    }
    current = next;
    resolvedCount += 1;
  }

  return { blueprint: current, resolvedCount };
}
