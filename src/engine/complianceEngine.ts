import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  BulkInventoryPatch,
  ComplianceReport,
  ComplianceViolation,
  EnvironmentStage,
} from '../types/architecture';

export function resolveNodeEnvironmentStage(node: ArchNode): EnvironmentStage {
  if (node.environmentStage) {
    return node.environmentStage;
  }
  const haystack = `${node.name} ${node.region}`.toLowerCase();
  if (/(^|[\s\-_])(staging|stg|preprod|qa)($|[\s\-_])/.test(haystack)) {
    return 'staging';
  }
  if (/(^|[\s\-_])(dev|development|sandbox|local)($|[\s\-_])/.test(haystack)) {
    return 'development';
  }
  return 'production';
}

const PUBLIC_CLOUD_PROVIDERS = new Set(['aws', 'azure', 'gcp']);

export function evaluateCompliance(blueprint: ArchitectureBlueprint): ComplianceReport {
  const violations: ComplianceViolation[] = [];
  const nodeById = new Map(blueprint.nodes.map((n) => [n.id, n]));
  const stageByNodeId = new Map<string, EnvironmentStage>();

  for (const node of blueprint.nodes) {
    stageByNodeId.set(node.id, resolveNodeEnvironmentStage(node));
  }

  // Rule ENV-001: Mixing production and non-production (staging / development) tiers
  const stageGroups = new Map<EnvironmentStage, ArchNode[]>();
  for (const node of blueprint.nodes) {
    const stage = stageByNodeId.get(node.id) ?? 'production';
    const list = stageGroups.get(stage) ?? [];
    list.push(node);
    stageGroups.set(stage, list);
  }

  const prodNodes = stageGroups.get('production') ?? [];
  const nonProdNodes = [
    ...(stageGroups.get('staging') ?? []),
    ...(stageGroups.get('development') ?? []),
  ];

  if (prodNodes.length > 0 && nonProdNodes.length > 0) {
    const crossEnvEdges: ArchEdge[] = blueprint.edges.filter((edge) => {
      const srcStage = stageByNodeId.get(edge.source);
      const dstStage = stageByNodeId.get(edge.target);
      if (!srcStage || !dstStage) return false;
      return (srcStage === 'production') !== (dstStage === 'production');
    });

    for (const nonProdNode of nonProdNodes) {
      const stageLabel = stageByNodeId.get(nonProdNode.id) ?? 'staging';
      const linkedCrossEdges = crossEnvEdges.filter(
        (e) => e.source === nonProdNode.id || e.target === nonProdNode.id,
      );
      const connectedProdNames = linkedCrossEdges
        .map((e) => (e.source === nonProdNode.id ? nodeById.get(e.target)?.name : nodeById.get(e.source)?.name))
        .filter(Boolean);

      violations.push({
        id: `viol-env-${nonProdNode.id}`,
        ruleCode: 'ENV-001',
        severity: 'critical',
        title: `Mixed ${stageLabel} & production tier boundary on ${nonProdNode.name}`,
        description:
          connectedProdNames.length > 0
            ? `${nonProdNode.name} (${stageLabel}) exchanges live traffic with production components (${connectedProdNames.join(', ')}), risking credential and data leakage across environment boundaries.`
            : `${nonProdNode.name} is assigned to ${stageLabel} inside a topology containing ${prodNodes.length} production components without environment isolation.`,
        remediationHint: `Promote ${nonProdNode.name} to production or isolate ${stageLabel} services in a separate project workspace.`,
        affectedNodeIds: [nonProdNode.id],
        affectedEdgeIds: linkedCrossEdges.map((e) => e.id),
      });
    }
  }

  // Rule NET-002: Direct Ingress-to-Database Tier Bypass (Tier 0 -> Tier 3)
  for (const edge of blueprint.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;
    const isDirectIngressToData =
      (src.tier === 0 || src.category === 'ingress') &&
      (dst.tier === 3 || dst.category === 'database' || dst.category === 'storage');

    if (isDirectIngressToData) {
      violations.push({
        id: `viol-net-${edge.id}`,
        ruleCode: 'NET-002',
        severity: 'critical',
        title: `Ingress-to-data tier bypass (${src.name} → ${dst.name})`,
        description: `Public edge component ${src.name} (Tier ${src.tier}) connects directly to data store ${dst.name} (Tier ${dst.tier}), bypassing Tier 1 application authentication and policy enforcement.`,
        remediationHint: `Remove the direct ${src.name} → ${dst.name} link and route traffic through a Tier 1 compute service.`,
        affectedNodeIds: [src.id, dst.id],
        affectedEdgeIds: [edge.id],
      });
    }
  }

  // Rule HA-003: Single-replica production SPOF on critical stateful/ingress/compute tiers
  for (const node of blueprint.nodes) {
    const stage = stageByNodeId.get(node.id) ?? 'production';
    if (
      stage === 'production' &&
      node.replicas < 2 &&
      (node.category === 'ingress' || node.category === 'compute' || node.category === 'database')
    ) {
      violations.push({
        id: `viol-ha-${node.id}`,
        ruleCode: 'HA-003',
        severity: 'warning',
        title: `Single-replica production SPOF on ${node.name}`,
        description: `${node.name} runs with ${node.replicas} replica in production (${node.region}), leaving zero failover capacity during zone maintenance or pod eviction.`,
        remediationHint: `Increase ${node.name} replica count to at least 2 replicas.`,
        affectedNodeIds: [node.id],
        affectedEdgeIds: [],
      });
    }
  }

  // Rule SEC-004: Unencrypted / Direct Public-Cloud-to-On-Premises Link without WireGuard or Hybrid Bridge
  for (const edge of blueprint.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;

    const crossesPublicToOnPrem =
      (PUBLIC_CLOUD_PROVIDERS.has(src.provider) && dst.provider === 'on-prem') ||
      (src.provider === 'on-prem' && PUBLIC_CLOUD_PROVIDERS.has(dst.provider));

    if (crossesPublicToOnPrem && edge.protocol !== 'WireGuard') {
      violations.push({
        id: `viol-sec-${edge.id}`,
        ruleCode: 'SEC-004',
        severity: 'critical',
        title: `Unprotected cloud-to-on-prem boundary (${src.name} → ${dst.name})`,
        description: `${src.name} (${src.provider.toUpperCase()}) connects directly to sovereign on-premises node ${dst.name} over ${edge.protocol} without a WireGuard tunnel or hybrid interconnect bridge.`,
        remediationHint: `Switch link protocol to WireGuard or route via a Hybrid security interconnect.`,
        affectedNodeIds: [src.id, dst.id],
        affectedEdgeIds: [edge.id],
      });
    }
  }

  // Rule DATA-005: Unsuitable telemetry/event transport directly into relational/transactional database
  for (const edge of blueprint.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;

    if (
      dst.category === 'database' &&
      (edge.protocol === 'OTLP' || edge.protocol === 'EventStream')
    ) {
      violations.push({
        id: `viol-data-${edge.id}`,
        ruleCode: 'DATA-005',
        severity: 'warning',
        title: `Non-transactional protocol (${edge.protocol}) targeting ${dst.name}`,
        description: `${src.name} writes directly to database ${dst.name} using ${edge.protocol} rather than TLS-authenticated SQL/TLS or gRPC.`,
        remediationHint: `Update link ${src.name} → ${dst.name} protocol to SQL/TLS or gRPC.`,
        affectedNodeIds: [dst.id],
        affectedEdgeIds: [edge.id],
      });
    }
  }

  const violationsByNodeId: Record<string, ComplianceViolation[]> = {};
  const violatingEdgeSet = new Set<string>();

  for (const v of violations) {
    for (const nid of v.affectedNodeIds) {
      if (!violationsByNodeId[nid]) {
        violationsByNodeId[nid] = [];
      }
      violationsByNodeId[nid].push(v);
    }
    for (const eid of v.affectedEdgeIds) {
      violatingEdgeSet.add(eid);
    }
  }

  const criticalCount = violations.filter((v) => v.severity === 'critical').length;
  const warningCount = violations.filter((v) => v.severity === 'warning').length;
  const rawScore = 100 - criticalCount * 18 - warningCount * 8;
  const scorePct = blueprint.nodes.length === 0 ? 100 : Math.max(0, Math.min(100, rawScore));

  const status: ComplianceReport['status'] =
    criticalCount > 0 ? 'non-compliant' : warningCount > 0 ? 'warning' : 'compliant';

  return {
    scorePct,
    status,
    criticalCount,
    warningCount,
    violations,
    violationsByNodeId,
    violatingEdgeIds: Array.from(violatingEdgeSet),
  };
}

export function remediateComplianceViolation(
  blueprint: ArchitectureBlueprint,
  violation: ComplianceViolation,
): ArchitectureBlueprint {
  const nextNodes = blueprint.nodes.map((n) => ({ ...n, libraries: [...n.libraries] }));
  let nextEdges = blueprint.edges.map((e) => ({ ...e }));

  switch (violation.ruleCode) {
    case 'ENV-001': {
      for (const node of nextNodes) {
        if (violation.affectedNodeIds.includes(node.id)) {
          node.environmentStage = 'production';
          node.name = node.name.replace(/\s*\[(staging|dev|sandbox)\]/gi, '');
        }
      }
      break;
    }
    case 'NET-002': {
      nextEdges = nextEdges.filter((e) => !violation.affectedEdgeIds.includes(e.id));
      break;
    }
    case 'HA-003': {
      for (const node of nextNodes) {
        if (violation.affectedNodeIds.includes(node.id) && node.replicas < 2) {
          node.replicas = 2;
        }
      }
      break;
    }
    case 'SEC-004': {
      nextEdges = nextEdges.map((e) =>
        violation.affectedEdgeIds.includes(e.id) ? { ...e, protocol: 'WireGuard' } : e,
      );
      break;
    }
    case 'DATA-005': {
      nextEdges = nextEdges.map((e) =>
        violation.affectedEdgeIds.includes(e.id) ? { ...e, protocol: 'SQL/TLS', sync: true } : e,
      );
      break;
    }
  }

  return {
    ...blueprint,
    nodes: nextNodes,
    edges: nextEdges,
  };
}

export function applyBulkInventoryUpdate(
  blueprint: ArchitectureBlueprint,
  targetNodeIds: string[],
  patch: BulkInventoryPatch,
): ArchitectureBlueprint {
  const idSet = new Set(targetNodeIds);
  if (idSet.size === 0) return blueprint;

  const trimmedRegion = patch.region !== undefined ? patch.region.trim() : undefined;

  const nextNodes = blueprint.nodes.map((node) => {
    if (!idSet.has(node.id)) return node;
    return {
      ...node,
      replicas:
        patch.replicas !== undefined
          ? Math.max(1, Math.min(64, Math.round(patch.replicas)))
          : node.replicas,
      tier: patch.tier !== undefined ? patch.tier : node.tier,
      region: trimmedRegion && trimmedRegion.length > 0 ? trimmedRegion : node.region,
      environmentStage:
        patch.environmentStage !== undefined ? patch.environmentStage : node.environmentStage,
    };
  });

  return {
    ...blueprint,
    nodes: nextNodes,
  };
}
