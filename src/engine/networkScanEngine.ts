import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  CloudOAuthProvider,
  DeploymentEnvironment,
  DiscoveredCloudResource,
  EdgeProtocol,
} from '../types/architecture';
import { classifyCloudResource } from './cloudResourceMapper';

export type NetworkScanFindingKind =
  | 'orphaned-cloud-resource'
  | 'orphaned-blueprint-node'
  | 'unlinked-dependency';

export type NetworkScanSeverity = 'high' | 'medium' | 'low';

export type NetworkScanSuggestionAction =
  | {
      type: 'add-node';
      node: ArchNode;
      autoEdges: ArchEdge[];
    }
  | {
      type: 'add-edge';
      edge: ArchEdge;
    };

export interface NetworkScanFinding {
  id: string;
  kind: NetworkScanFindingKind;
  severity: NetworkScanSeverity;
  provider: DeploymentEnvironment;
  title: string;
  detail: string;
  rationale: string;
  affectedNodeIds: string[];
  externalResourceId?: string;
  suggestionLabel: string;
  action: NetworkScanSuggestionAction;
}

export interface NetworkScanReport {
  scannedAt: string;
  blueprintId: string;
  scanSource: 'live-cloud-crawl' | 'hybrid-crawl' | 'blueprint-topology';
  crawledProviders: CloudOAuthProvider[];
  liveDiscoveredCount: number;
  orphanedResourceCount: number;
  unlinkedDependencyCount: number;
  warnings: string[];
  findings: NetworkScanFinding[];
}

export interface RunNetworkScanOptions {
  crawledProviders?: CloudOAuthProvider[];
  warnings?: string[];
  nowIso?: string;
}

function normalizeNameKey(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '')
    .trim();
}

function makeSanitizedCloudNodeId(provider: CloudOAuthProvider, externalId: string): string {
  const slug = externalId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const tail = slug.length > 26 ? slug.slice(-26) : slug || 'resource';
  return `cloud-${provider}-${tail}`;
}

function findGridAlignedSlot(
  tier: 0 | 1 | 2 | 3,
  occupied: Array<{ x: number; y: number }>,
): { x: number; y: number } {
  for (let slot = 0; slot < 28; slot++) {
    const colShift = Math.floor(slot / 6) * 48;
    const x = 64 + tier * 288 + colShift;
    const y = 96 + (slot % 6) * 144;
    const overlaps = occupied.some(
      (pos) => Math.abs(pos.x - x) < 224 && Math.abs(pos.y - y) < 104,
    );
    if (!overlaps) {
      return { x, y };
    }
  }
  return { x: 64 + tier * 288, y: 96 + occupied.length * 48 };
}

function buildEdge(
  id: string,
  source: string,
  target: string,
  protocol: EdgeProtocol,
  trafficWeight = 0.75,
): ArchEdge {
  return {
    id,
    source,
    target,
    protocol,
    sync: protocol !== 'EventStream' && protocol !== 'OTLP',
    trafficWeight,
    latencyOverheadMs: protocol === 'WireGuard' ? 5 : protocol === 'HTTP/2' ? 3 : 2,
  };
}

/**
 * Crawls live discovered cloud resources (when AWS/Azure/GCP OAuth sessions are active)
 * alongside the current StrataArch blueprint topology to detect:
 *  1. Orphaned live cloud resources present in AWS/Azure/GCP but absent from the blueprint.
 *  2. Orphaned / isolated nodes inside the blueprint with zero network edges.
 *  3. Unlinked network dependencies (ingress->compute gaps, compute->data/messaging gaps,
 *     missing cross-cloud WireGuard interconnect, missing OTLP telemetry collector link,
 *     and unguarded public ingress missing a security/WAF layer).
 */
export function runNetworkScanAnalysis(
  blueprint: ArchitectureBlueprint,
  liveDiscoveredResources: DiscoveredCloudResource[] = [],
  options: RunNetworkScanOptions = {},
): NetworkScanReport {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const crawledProviders = options.crawledProviders ?? [];
  const warnings = [...(options.warnings ?? [])];

  const findings: NetworkScanFinding[] = [];
  const occupiedSlots = blueprint.nodes.map((n) => ({ x: n.x, y: n.y }));

  const existingNodeIds = new Set(blueprint.nodes.map((n) => n.id));
  const existingProviderNameKeys = new Set(
    blueprint.nodes.map((n) => `${n.provider}::${normalizeNameKey(n.name)}`),
  );
  const existingEdgeKeys = new Set(blueprint.edges.map((e) => `${e.source}::${e.target}`));
  const undirectedEdgeKeys = new Set<string>();
  const degreeByNodeId = new Map<string, { in: number; out: number }>();

  for (const n of blueprint.nodes) {
    degreeByNodeId.set(n.id, { in: 0, out: 0 });
  }
  for (const e of blueprint.edges) {
    const srcDeg = degreeByNodeId.get(e.source);
    if (srcDeg) srcDeg.out += 1;
    const dstDeg = degreeByNodeId.get(e.target);
    if (dstDeg) dstDeg.in += 1;
    undirectedEdgeKeys.add(`${e.source}::${e.target}`);
    undirectedEdgeKeys.add(`${e.target}::${e.source}`);
  }

  const computeNodes = blueprint.nodes.filter((n) => n.category === 'compute');
  const ingressNodes = blueprint.nodes.filter((n) => n.category === 'ingress');
  const dataNodes = blueprint.nodes.filter(
    (n) => n.category === 'database' || n.category === 'storage',
  );
  const messagingNodes = blueprint.nodes.filter((n) => n.category === 'messaging');
  const observabilityNodes = blueprint.nodes.filter((n) => n.category === 'observability');
  const securityNodes = blueprint.nodes.filter((n) => n.category === 'security');

  // -------------------------------------------------------------------------
  // 1. Orphaned Live Cloud Resources (found in cloud provider, missing in blueprint)
  // -------------------------------------------------------------------------
  for (const res of liveDiscoveredResources) {
    const candidateId = makeSanitizedCloudNodeId(res.provider, res.externalId || res.name);
    const nameKey = `${res.provider}::${normalizeNameKey(res.name)}`;
    if (existingNodeIds.has(candidateId) || existingProviderNameKeys.has(nameKey)) {
      continue;
    }

    const profile = classifyCloudResource(res);
    const slot = findGridAlignedSlot(profile.tier, occupiedSlots);
    occupiedSlots.push(slot);

    const newNode: ArchNode = {
      id: candidateId,
      name: (res.name || res.externalId).trim().slice(0, 48),
      provider: res.provider,
      category: profile.category,
      serviceType: profile.serviceType,
      runtime: profile.runtime,
      libraries: [...profile.libraries],
      region: res.region?.trim() || 'us-east-1',
      replicas: Math.max(1, Math.min(24, Math.round(res.replicaCount ?? profile.defaultReplicas))),
      cpuCores: profile.category === 'database' ? 8 : 4,
      memoryGb: profile.category === 'database' ? 32 : 8,
      baseLatencyMs: profile.baseLatencyMs,
      maxRpsPerReplica: profile.maxRpsPerReplica,
      monthlyCostPerReplica: profile.monthlyCostPerReplica,
      x: slot.x,
      y: slot.y,
      tier: profile.tier,
      environmentStage: res.environmentStage ?? 'production',
      created_at: res.createdAtIso ?? nowIso,
      last_updated: res.updatedAtIso ?? nowIso,
    };

    // Infer the most logical auto-wire edge when this orphaned cloud resource is added
    const autoEdges: ArchEdge[] = [];
    const sameProviderCompute =
      computeNodes.find((c) => c.provider === res.provider) ?? computeNodes[0];
    const sameProviderIngress =
      ingressNodes.find((i) => i.provider === res.provider) ?? ingressNodes[0];
    const sameProviderData =
      dataNodes.find((d) => d.provider === res.provider) ?? dataNodes[0];

    if (profile.category === 'database' || profile.category === 'storage') {
      if (sameProviderCompute) {
        autoEdges.push(
          buildEdge(
            `e-scan-${sameProviderCompute.id.slice(-4)}-${candidateId.slice(-5)}`,
            sameProviderCompute.id,
            candidateId,
            'SQL/TLS',
            0.7,
          ),
        );
      }
    } else if (profile.category === 'messaging') {
      if (sameProviderCompute) {
        autoEdges.push(
          buildEdge(
            `e-scan-${sameProviderCompute.id.slice(-4)}-${candidateId.slice(-5)}`,
            sameProviderCompute.id,
            candidateId,
            'EventStream',
            0.65,
          ),
        );
      }
    } else if (profile.category === 'observability') {
      if (sameProviderCompute) {
        autoEdges.push(
          buildEdge(
            `e-scan-${sameProviderCompute.id.slice(-4)}-${candidateId.slice(-5)}`,
            sameProviderCompute.id,
            candidateId,
            'OTLP',
            0.35,
          ),
        );
      }
    } else if (profile.category === 'ingress' || profile.category === 'security') {
      if (sameProviderCompute) {
        autoEdges.push(
          buildEdge(
            `e-scan-${candidateId.slice(-5)}-${sameProviderCompute.id.slice(-4)}`,
            candidateId,
            sameProviderCompute.id,
            'HTTP/2',
            0.85,
          ),
        );
      }
    } else {
      // Compute resource
      if (sameProviderIngress) {
        autoEdges.push(
          buildEdge(
            `e-scan-${sameProviderIngress.id.slice(-4)}-${candidateId.slice(-5)}`,
            sameProviderIngress.id,
            candidateId,
            'HTTP/2',
            0.8,
          ),
        );
      } else if (sameProviderData) {
        autoEdges.push(
          buildEdge(
            `e-scan-${candidateId.slice(-5)}-${sameProviderData.id.slice(-4)}`,
            candidateId,
            sameProviderData.id,
            'SQL/TLS',
            0.65,
          ),
        );
      }
    }

    findings.push({
      id: `scan-orphan-cloud-${candidateId}`,
      kind: 'orphaned-cloud-resource',
      severity: 'high',
      provider: res.provider,
      title: `Orphaned ${res.provider.toUpperCase()} resource: ${newNode.name}`,
      detail: `${res.nativeType} in ${newNode.region} exists in the live cloud account but is not tracked in ${blueprint.name}.`,
      rationale:
        autoEdges.length > 0
          ? `Import into Tier ${newNode.tier} and wire via ${autoEdges[0].protocol} to eliminate shadow infrastructure drift.`
          : `Import into Tier ${newNode.tier} to bring this live cloud resource under architecture & cost governance.`,
      affectedNodeIds: autoEdges.flatMap((e) => [e.source, e.target]).filter((id) => existingNodeIds.has(id)),
      externalResourceId: res.externalId,
      suggestionLabel: `Add ${newNode.name} to Blueprint`,
      action: {
        type: 'add-node',
        node: newNode,
        autoEdges,
      },
    });
  }

  // -------------------------------------------------------------------------
  // 2. Orphaned / Isolated Blueprint Nodes (0 inbound and 0 outbound links)
  // -------------------------------------------------------------------------
  for (const node of blueprint.nodes) {
    const deg = degreeByNodeId.get(node.id) ?? { in: 0, out: 0 };
    if (deg.in > 0 || deg.out > 0) continue;

    // Pick best neighbor to link this isolated component
    let suggestedEdge: ArchEdge | null = null;
    if (node.category === 'ingress' || node.category === 'security') {
      const target =
        computeNodes.find((c) => c.id !== node.id && c.provider === node.provider) ??
        computeNodes.find((c) => c.id !== node.id);
      if (target) {
        suggestedEdge = buildEdge(
          `e-scan-iso-${node.id.slice(-4)}-${target.id.slice(-4)}`,
          node.id,
          target.id,
          'HTTP/2',
          0.8,
        );
      }
    } else if (node.category === 'database' || node.category === 'storage') {
      const source =
        computeNodes.find((c) => c.id !== node.id && c.provider === node.provider) ??
        computeNodes.find((c) => c.id !== node.id);
      if (source) {
        suggestedEdge = buildEdge(
          `e-scan-iso-${source.id.slice(-4)}-${node.id.slice(-4)}`,
          source.id,
          node.id,
          'SQL/TLS',
          0.7,
        );
      }
    } else if (node.category === 'messaging') {
      const source =
        computeNodes.find((c) => c.id !== node.id && c.provider === node.provider) ??
        computeNodes.find((c) => c.id !== node.id);
      if (source) {
        suggestedEdge = buildEdge(
          `e-scan-iso-${source.id.slice(-4)}-${node.id.slice(-4)}`,
          source.id,
          node.id,
          'EventStream',
          0.65,
        );
      }
    } else if (node.category === 'observability') {
      const source =
        computeNodes.find((c) => c.id !== node.id && c.provider === node.provider) ??
        computeNodes.find((c) => c.id !== node.id);
      if (source) {
        suggestedEdge = buildEdge(
          `e-scan-iso-${source.id.slice(-4)}-${node.id.slice(-4)}`,
          source.id,
          node.id,
          'OTLP',
          0.35,
        );
      }
    } else {
      // Isolated compute node
      const upstream =
        ingressNodes.find((i) => i.provider === node.provider) ??
        ingressNodes[0] ??
        computeNodes.find((c) => c.id !== node.id);
      if (upstream) {
        suggestedEdge = buildEdge(
          `e-scan-iso-${upstream.id.slice(-4)}-${node.id.slice(-4)}`,
          upstream.id,
          node.id,
          upstream.category === 'ingress' ? 'HTTP/2' : 'gRPC',
          0.75,
        );
      }
    }

    if (suggestedEdge) {
      const peerId =
        suggestedEdge.source === node.id ? suggestedEdge.target : suggestedEdge.source;
      const peerName = blueprint.nodes.find((n) => n.id === peerId)?.name ?? peerId;
      findings.push({
        id: `scan-orphan-node-${node.id}`,
        kind: 'orphaned-blueprint-node',
        severity: 'high',
        provider: node.provider,
        title: `Orphaned blueprint node: ${node.name}`,
        detail: `${node.name} (${node.provider.toUpperCase()} · ${node.region}) has 0 inbound and 0 outbound network links.`,
        rationale: `Connect with ${peerName} over ${suggestedEdge.protocol} so traffic, telemetry, and failover modeling include this component.`,
        affectedNodeIds: [node.id, peerId],
        suggestionLabel: `Link via ${suggestedEdge.protocol}`,
        action: {
          type: 'add-edge',
          edge: suggestedEdge,
        },
      });
    }
  }

  // -------------------------------------------------------------------------
  // 3. Unlinked Network Dependencies (missing links & boundary infrastructure)
  // -------------------------------------------------------------------------
  // 3a. Compute nodes with no path to any Observability collector (or no OTel collector present)
  if (computeNodes.length > 0) {
    if (observabilityNodes.length > 0) {
      const primaryObs = observabilityNodes[0];
      const unlinkedCompute = computeNodes.filter(
        (c) => !existingEdgeKeys.has(`${c.id}::${primaryObs.id}`),
      );
      for (const comp of unlinkedCompute.slice(0, 2)) {
        const edge = buildEdge(
          `e-scan-otlp-${comp.id.slice(-4)}-${primaryObs.id.slice(-4)}`,
          comp.id,
          primaryObs.id,
          'OTLP',
          0.3,
        );
        findings.push({
          id: `scan-unlinked-otlp-${comp.id}-${primaryObs.id}`,
          kind: 'unlinked-dependency',
          severity: 'medium',
          provider: comp.provider,
          title: `Missing OTLP telemetry link: ${comp.name} -> ${primaryObs.name}`,
          detail: `${comp.name} (${comp.provider.toUpperCase()}) does not emit OpenTelemetry traces/metrics to ${primaryObs.name}.`,
          rationale:
            'Wiring OTLP telemetry closes distributed tracing blind spots across service tiers.',
          affectedNodeIds: [comp.id, primaryObs.id],
          suggestionLabel: `Add OTLP Link`,
          action: {
            type: 'add-edge',
            edge,
          },
        });
      }
    } else {
      // Suggest adding an OpenTelemetry Collector node linked from primary compute
      const primaryCompute = computeNodes[0];
      const slot = findGridAlignedSlot(2, occupiedSlots);
      occupiedSlots.push(slot);
      const otelNodeId = `scan-otel-collector-${primaryCompute.provider}`;
      const otelNode: ArchNode = {
        id: otelNodeId,
        name: 'OTel Telemetry Collector',
        provider: primaryCompute.provider,
        category: 'observability',
        serviceType: 'OpenTelemetry Collector',
        runtime: 'go',
        libraries: ['opentelemetry-collector', 'prometheus', 'jaeger'],
        region: primaryCompute.region,
        replicas: 2,
        cpuCores: 2,
        memoryGb: 4,
        baseLatencyMs: 3,
        maxRpsPerReplica: 8000,
        monthlyCostPerReplica: 65,
        x: slot.x,
        y: slot.y,
        tier: 2,
        environmentStage: primaryCompute.environmentStage ?? 'production',
        created_at: nowIso,
        last_updated: nowIso,
      };
      const autoEdges = computeNodes.slice(0, 2).map((c) =>
        buildEdge(`e-scan-otlp-${c.id.slice(-4)}`, c.id, otelNodeId, 'OTLP', 0.3),
      );
      findings.push({
        id: `scan-missing-observability-sink`,
        kind: 'unlinked-dependency',
        severity: 'medium',
        provider: primaryCompute.provider,
        title: 'Missing observability dependency: OpenTelemetry Collector',
        detail: `No observability collector is mapped for ${computeNodes.length} compute service(s) in ${blueprint.name}.`,
        rationale:
          'Adding a dedicated OTel Collector wired via OTLP provides unified distributed tracing and latency SLA visibility.',
        affectedNodeIds: computeNodes.slice(0, 2).map((c) => c.id),
        suggestionLabel: 'Add OTel Collector + Links',
        action: {
          type: 'add-node',
          node: otelNode,
          autoEdges,
        },
      });
    }
  }

  // 3b. Unprotected Public Ingress (Ingress present, no Security/WAF node guarding it)
  if (ingressNodes.length > 0 && securityNodes.length === 0) {
    const primaryIngress = ingressNodes[0];
    const slot = findGridAlignedSlot(0, occupiedSlots);
    occupiedSlots.push(slot);
    const wafNodeId = `scan-waf-shield-${primaryIngress.provider}`;
    const wafNode: ArchNode = {
      id: wafNodeId,
      name: `${primaryIngress.provider.toUpperCase()} Edge WAF & Shield`,
      provider: primaryIngress.provider,
      category: 'security',
      serviceType: 'Cloud WAF & DDoS Protection',
      runtime: 'managed',
      libraries: ['owasp-crs', 'mtls-policy'],
      region: primaryIngress.region,
      replicas: 2,
      cpuCores: 2,
      memoryGb: 4,
      baseLatencyMs: 2,
      maxRpsPerReplica: 9000,
      monthlyCostPerReplica: 55,
      x: slot.x,
      y: slot.y,
      tier: 0,
      environmentStage: primaryIngress.environmentStage ?? 'production',
      created_at: nowIso,
      last_updated: nowIso,
    };
    const wafEdge = buildEdge(
      `e-scan-waf-${primaryIngress.id.slice(-4)}`,
      wafNodeId,
      primaryIngress.id,
      'HTTP/2',
      1.0,
    );
    findings.push({
      id: 'scan-missing-edge-waf',
      kind: 'unlinked-dependency',
      severity: 'high',
      provider: primaryIngress.provider,
      title: `Unlinked perimeter dependency ahead of ${primaryIngress.name}`,
      detail: `Public ingress ${primaryIngress.name} (${primaryIngress.region}) has no upstream WAF / security perimeter node mapped.`,
      rationale:
        'Placing a managed Edge WAF & Shield in front of ingress blocks L7 attacks and enforces TLS policy compliance.',
      affectedNodeIds: [primaryIngress.id],
      suggestionLabel: 'Add Edge WAF + Link',
      action: {
        type: 'add-node',
        node: wafNode,
        autoEdges: [wafEdge],
      },
    });
  }

  // 3c. Cross-Cloud Unencrypted / Direct Boundary Dependency (2+ clouds without WireGuard mesh)
  const crossCloudEdges = blueprint.edges.filter((e) => {
    const src = blueprint.nodes.find((n) => n.id === e.source);
    const dst = blueprint.nodes.find((n) => n.id === e.target);
    return (
      src &&
      dst &&
      src.provider !== dst.provider &&
      e.protocol !== 'WireGuard' &&
      src.provider !== 'hybrid' &&
      dst.provider !== 'hybrid'
    );
  });
  const hasHybridInterconnect = blueprint.nodes.some(
    (n) =>
      n.provider === 'hybrid' ||
      n.serviceType.toLowerCase().includes('interconnect') ||
      n.serviceType.toLowerCase().includes('wireguard') ||
      n.name.toLowerCase().includes('mesh'),
  );
  if (crossCloudEdges.length > 0 && !hasHybridInterconnect) {
    const firstCross = crossCloudEdges[0];
    const srcNode = blueprint.nodes.find((n) => n.id === firstCross.source);
    const dstNode = blueprint.nodes.find((n) => n.id === firstCross.target);
    if (srcNode && dstNode) {
      const slot = findGridAlignedSlot(1, occupiedSlots);
      occupiedSlots.push(slot);
      const meshId = `scan-wireguard-interconnect`;
      const meshNode: ArchNode = {
        id: meshId,
        name: 'Multi-Cloud WireGuard Mesh',
        provider: 'hybrid',
        category: 'security',
        serviceType: 'Hybrid Interconnect Tunnel',
        runtime: 'rust',
        libraries: ['wireguard-nt', 'bgp-ecmp'],
        region: `${srcNode.region}-peering`,
        replicas: 2,
        cpuCores: 4,
        memoryGb: 8,
        baseLatencyMs: 4,
        maxRpsPerReplica: 6500,
        monthlyCostPerReplica: 95,
        x: slot.x,
        y: slot.y,
        tier: 1,
        environmentStage: srcNode.environmentStage ?? 'production',
        created_at: nowIso,
        last_updated: nowIso,
      };
      const autoEdges = [
        buildEdge(`e-scan-wg-in-${srcNode.id.slice(-4)}`, srcNode.id, meshId, 'WireGuard', 0.8),
        buildEdge(`e-scan-wg-out-${dstNode.id.slice(-4)}`, meshId, dstNode.id, 'WireGuard', 0.8),
      ];
      findings.push({
        id: 'scan-cross-cloud-interconnect',
        kind: 'unlinked-dependency',
        severity: 'medium',
        provider: 'hybrid',
        title: `Cross-cloud link missing interconnect (${srcNode.provider.toUpperCase()} <-> ${dstNode.provider.toUpperCase()})`,
        detail: `${crossCloudEdges.length} direct link(s) cross cloud boundaries (e.g., ${srcNode.name} -> ${dstNode.name}) without a dedicated WireGuard/Hybrid interconnect.`,
        rationale:
          'Routing cross-cloud traffic through a redundant WireGuard Mesh gateway stabilizes egress latency and enforces private peering.',
        affectedNodeIds: [srcNode.id, dstNode.id],
        suggestionLabel: 'Add WireGuard Interconnect',
        action: {
          type: 'add-node',
          node: meshNode,
          autoEdges,
        },
      });
    }
  }

  // 3d. Compute -> Data/Messaging missing link when compute has 0 outbound edges to data/messaging
  for (const comp of computeNodes) {
    const hasDownstreamDataOrBus = blueprint.edges.some((e) => {
      if (e.source !== comp.id) return false;
      const dst = blueprint.nodes.find((n) => n.id === e.target);
      return (
        dst?.category === 'database' ||
        dst?.category === 'storage' ||
        dst?.category === 'messaging'
      );
    });
    if (hasDownstreamDataOrBus) continue;

    // Skip if already flagged as completely isolated
    const deg = degreeByNodeId.get(comp.id);
    if (deg && deg.in === 0 && deg.out === 0) continue;

    const candidateTarget =
      dataNodes.find((d) => d.provider === comp.provider) ??
      messagingNodes.find((m) => m.provider === comp.provider) ??
      dataNodes[0] ??
      messagingNodes[0];

    if (
      candidateTarget &&
      !undirectedEdgeKeys.has(`${comp.id}::${candidateTarget.id}`)
    ) {
      const protocol: EdgeProtocol =
        candidateTarget.category === 'messaging' ? 'EventStream' : 'SQL/TLS';
      const edge = buildEdge(
        `e-scan-dep-${comp.id.slice(-4)}-${candidateTarget.id.slice(-4)}`,
        comp.id,
        candidateTarget.id,
        protocol,
        0.65,
      );
      findings.push({
        id: `scan-unlinked-compute-data-${comp.id}-${candidateTarget.id}`,
        kind: 'unlinked-dependency',
        severity: 'low',
        provider: comp.provider,
        title: `Unlinked persistence dependency: ${comp.name} -> ${candidateTarget.name}`,
        detail: `Compute service ${comp.name} has no outbound edge to any mapped database, storage, or messaging broker.`,
        rationale: `Link ${comp.name} to ${candidateTarget.name} via ${protocol} to model downstream data latency and capacity.`,
        affectedNodeIds: [comp.id, candidateTarget.id],
        suggestionLabel: `Wire ${protocol} Link`,
        action: {
          type: 'add-edge',
          edge,
        },
      });
      break; // Keep recommendations focused and high-signal
    }
  }

  const orphanedResourceCount = findings.filter(
    (f) => f.kind === 'orphaned-cloud-resource' || f.kind === 'orphaned-blueprint-node',
  ).length;
  const unlinkedDependencyCount = findings.filter(
    (f) => f.kind === 'unlinked-dependency',
  ).length;

  const scanSource: NetworkScanReport['scanSource'] =
    crawledProviders.length > 0 && liveDiscoveredResources.length > 0
      ? 'hybrid-crawl'
      : crawledProviders.length > 0
        ? 'live-cloud-crawl'
        : 'blueprint-topology';

  return {
    scannedAt: nowIso,
    blueprintId: blueprint.id,
    scanSource,
    crawledProviders,
    liveDiscoveredCount: liveDiscoveredResources.length,
    orphanedResourceCount,
    unlinkedDependencyCount,
    warnings,
    findings,
  };
}

/**
 * Pure mutation helper that applies a single Network Scan suggestion (either
 * adding an orphaned/recommended node + auto-wired edges, or adding an unlinked edge)
 * without mutating the input blueprint.
 */
export function applyNetworkScanFinding(
  blueprint: ArchitectureBlueprint,
  finding: NetworkScanFinding,
): {
  blueprint: ArchitectureBlueprint;
  addedNodesCount: number;
  addedEdgesCount: number;
} {
  const nextNodes = blueprint.nodes.map((n) => structuredClone(n));
  const nextEdges = blueprint.edges.map((e) => ({ ...e }));
  const nodeIds = new Set(nextNodes.map((n) => n.id));
  const edgeKeys = new Set(nextEdges.map((e) => `${e.source}::${e.target}`));

  let addedNodesCount = 0;
  let addedEdgesCount = 0;

  if (finding.action.type === 'add-node') {
    if (!nodeIds.has(finding.action.node.id)) {
      nextNodes.push(structuredClone(finding.action.node));
      nodeIds.add(finding.action.node.id);
      addedNodesCount += 1;
    }
    for (const edge of finding.action.autoEdges) {
      const key = `${edge.source}::${edge.target}`;
      if (nodeIds.has(edge.source) && nodeIds.has(edge.target) && !edgeKeys.has(key)) {
        nextEdges.push({ ...edge });
        edgeKeys.add(key);
        addedEdgesCount += 1;
      }
    }
  } else {
    const edge = finding.action.edge;
    const key = `${edge.source}::${edge.target}`;
    if (nodeIds.has(edge.source) && nodeIds.has(edge.target) && !edgeKeys.has(key)) {
      nextEdges.push({ ...edge });
      edgeKeys.add(key);
      addedEdgesCount += 1;
    }
  }

  return {
    blueprint: {
      ...blueprint,
      nodes: nextNodes,
      edges: nextEdges,
    },
    addedNodesCount,
    addedEdgesCount,
  };
}

/**
 * Applies all suggestions from a Network Scan report in order.
 */
export function applyAllNetworkScanFindings(
  blueprint: ArchitectureBlueprint,
  findings: NetworkScanFinding[],
): {
  blueprint: ArchitectureBlueprint;
  addedNodesCount: number;
  addedEdgesCount: number;
} {
  let current = blueprint;
  let totalNodes = 0;
  let totalEdges = 0;

  for (const finding of findings) {
    const res = applyNetworkScanFinding(current, finding);
    current = res.blueprint;
    totalNodes += res.addedNodesCount;
    totalEdges += res.addedEdgesCount;
  }

  return {
    blueprint: current,
    addedNodesCount: totalNodes,
    addedEdgesCount: totalEdges,
  };
}
