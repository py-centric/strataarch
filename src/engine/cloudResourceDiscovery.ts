import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  CloudOAuthProvider,
  DiscoveredCloudResource,
  EdgeProtocol,
  EnvironmentStage,
} from '../types/architecture';
import { classifyCloudResource } from './cloudResourceMapper';
import { sanitizeMetadataTags } from './nodeMetadata';

export interface CloudResourceSuggestion {
  suggestionId: string;
  resource: DiscoveredCloudResource;
  proposedNode: ArchNode;
  suggestedEdges: ArchEdge[];
  estimatedMonthlyCostUsd: number;
  matchReason: string;
}

export interface MatchedExistingCloudResource {
  externalId: string;
  resourceName: string;
  nativeType: string;
  region: string;
  matchedNodeId: string;
  matchedNodeName: string;
}

export interface CloudResourceDiscoveryReport {
  provider: CloudOAuthProvider;
  scopeLabel: string;
  scannedAt: string;
  readOnly: true;
  totalRunningResources: number;
  alreadyInBlueprintCount: number;
  suggestedAdditionsCount: number;
  estimatedAddedMonthlyCostUsd: number;
  matchedExisting: MatchedExistingCloudResource[];
  suggestedAdditions: CloudResourceSuggestion[];
}

const PROVIDER_DEFAULT_REGIONS: Record<CloudOAuthProvider, string> = {
  aws: 'us-east-1',
  azure: 'eastus2',
  gcp: 'us-central1',
};

function normalizeLookupName(name: string): string {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function buildDeterministicNodeId(provider: CloudOAuthProvider, externalId: string): string {
  const slug = String(externalId || 'resource')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const tail = slug.length > 26 ? slug.slice(-26) : slug || 'resource';
  return `cloud-${provider}-${tail}`;
}

function inferEnvironmentStage(res: DiscoveredCloudResource): EnvironmentStage {
  const raw = (
    res.environmentStage ??
    res.tags?.environment ??
    res.tags?.env ??
    res.tags?.stage ??
    res.name
  ).toLowerCase();
  if (raw.includes('stag') || raw.includes('uat') || raw.includes('preprod')) return 'staging';
  if (raw.includes('dev') || raw.includes('sandbox') || raw.includes('test')) return 'development';
  return 'production';
}

function findOpenCanvasPosition(
  tier: 0 | 1 | 2 | 3,
  occupied: Array<{ x: number; y: number }>,
): { x: number; y: number } {
  for (let slot = 0; slot < 32; slot += 1) {
    const colShift = Math.floor(slot / 6) * 56;
    const x = 96 + tier * 272 + colShift;
    const y = 96 + (slot % 6) * 128;
    const overlaps = occupied.some(
      (pos) => Math.abs(pos.x - x) < 220 && Math.abs(pos.y - y) < 104,
    );
    if (!overlaps) return { x, y };
  }
  return { x: 96 + tier * 272, y: 96 + occupied.length * 48 };
}

function inferEdgesToBlueprint(proposedNode: ArchNode, existingNodes: ArchNode[]): ArchEdge[] {
  const edges: ArchEdge[] = [];
  const seen = new Set<string>();

  const pushEdge = (source: string, target: string, protocol: EdgeProtocol, weight: number) => {
    if (source === target) return;
    const key = `${source}::${target}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({
      id: `e-disc-${proposedNode.id.slice(-6)}-${edges.length + 1}`,
      source,
      target,
      protocol,
      sync: protocol !== 'EventStream' && protocol !== 'OTLP',
      trafficWeight: weight,
      latencyOverheadMs: protocol === 'HTTP/2' ? 3 : 2,
    });
  };

  const preferSameProvider = (candidates: ArchNode[]): ArchNode[] => {
    const same = candidates.filter((n) => n.provider === proposedNode.provider);
    return same.length > 0 ? same : candidates;
  };

  const ingress = preferSameProvider(existingNodes.filter((n) => n.category === 'ingress'));
  const compute = preferSameProvider(existingNodes.filter((n) => n.category === 'compute'));
  const messaging = preferSameProvider(existingNodes.filter((n) => n.category === 'messaging'));
  const databases = preferSameProvider(
    existingNodes.filter((n) => n.category === 'database' || n.category === 'storage'),
  );
  const observability = preferSameProvider(
    existingNodes.filter((n) => n.category === 'observability'),
  );

  if (proposedNode.category === 'ingress' || proposedNode.category === 'security') {
    if (compute[0]) pushEdge(proposedNode.id, compute[0].id, 'HTTP/2', 0.8);
  } else if (proposedNode.category === 'compute') {
    if (ingress[0]) pushEdge(ingress[0].id, proposedNode.id, 'HTTP/2', 0.65);
    if (databases[0]) pushEdge(proposedNode.id, databases[0].id, 'SQL/TLS', 0.6);
    else if (messaging[0]) pushEdge(proposedNode.id, messaging[0].id, 'EventStream', 0.55);
  } else if (proposedNode.category === 'database' || proposedNode.category === 'storage') {
    if (compute[0]) pushEdge(compute[0].id, proposedNode.id, 'SQL/TLS', 0.65);
  } else if (proposedNode.category === 'messaging') {
    if (compute[0]) pushEdge(compute[0].id, proposedNode.id, 'EventStream', 0.6);
  } else if (proposedNode.category === 'observability') {
    if (compute[0]) pushEdge(compute[0].id, proposedNode.id, 'OTLP', 0.35);
  }

  // Fallback: if no tier-specific peer matched yet, connect compute->observability if available
  if (edges.length === 0 && proposedNode.category === 'compute' && observability[0]) {
    pushEdge(proposedNode.id, observability[0].id, 'OTLP', 0.35);
  }

  return edges;
}

function findMatchingBlueprintNode(
  res: DiscoveredCloudResource,
  blueprintNodes: ArchNode[],
): ArchNode | null {
  const deterministicId = buildDeterministicNodeId(res.provider, res.externalId || res.name);
  const normalizedResName = normalizeLookupName(res.name);

  for (const node of blueprintNodes) {
    if (node.id === deterministicId) return node;
    if (node.provider !== res.provider) continue;
    const normalizedNodeName = normalizeLookupName(node.name);
    if (normalizedResName && normalizedNodeName === normalizedResName) {
      return node;
    }
    if (node.metadataTags?.['cloud-external-id'] === res.externalId) {
      return node;
    }
  }
  return null;
}

/**
 * Pure read-only analyzer that compares live running cloud resources returned by
 * an authenticated AWS, Azure, or GCP API scan against the active blueprint,
 * separating already-mapped assets from net-new suggested additions.
 */
export function analyzeDiscoveredCloudResources(
  liveResources: DiscoveredCloudResource[],
  blueprint: ArchitectureBlueprint,
  options: {
    provider: CloudOAuthProvider;
    scopeLabel: string;
    nowIso?: string;
  },
): CloudResourceDiscoveryReport {
  const nowIso = options.nowIso ?? new Date().toISOString();
  const matchedExisting: MatchedExistingCloudResource[] = [];
  const suggestedAdditions: CloudResourceSuggestion[] = [];
  const occupied = blueprint.nodes.map((n) => ({ x: n.x, y: n.y }));
  const usedNodeIds = new Set(blueprint.nodes.map((n) => n.id));
  const seenExternalIds = new Set<string>();

  for (const rawRes of liveResources.slice(0, 60)) {
    const extKey = `${rawRes.provider}:${rawRes.externalId || rawRes.name}`;
    if (seenExternalIds.has(extKey)) continue;
    seenExternalIds.add(extKey);

    const matchedNode = findMatchingBlueprintNode(rawRes, blueprint.nodes);
    if (matchedNode) {
      matchedExisting.push({
        externalId: rawRes.externalId,
        resourceName: rawRes.name,
        nativeType: rawRes.nativeType,
        region: rawRes.region || matchedNode.region,
        matchedNodeId: matchedNode.id,
        matchedNodeName: matchedNode.name,
      });
      continue;
    }

    const profile = classifyCloudResource(rawRes);
    const region = rawRes.region?.trim() || PROVIDER_DEFAULT_REGIONS[rawRes.provider];
    const replicas = Math.max(
      1,
      Math.min(24, Math.round(rawRes.replicaCount ?? profile.defaultReplicas)),
    );
    const stage = inferEnvironmentStage(rawRes);

    let candidateId = buildDeterministicNodeId(rawRes.provider, rawRes.externalId || rawRes.name);
    let suffix = 2;
    while (usedNodeIds.has(candidateId)) {
      candidateId = `${buildDeterministicNodeId(rawRes.provider, rawRes.externalId || rawRes.name)}-${suffix}`;
      suffix += 1;
    }
    usedNodeIds.add(candidateId);

    const pos = findOpenCanvasPosition(profile.tier, occupied);
    occupied.push(pos);

    const cleanCloudTags = sanitizeMetadataTags(rawRes.tags);
    const proposedNode: ArchNode = {
      id: candidateId,
      name: (rawRes.name || rawRes.externalId).trim().slice(0, 48),
      provider: rawRes.provider,
      category: profile.category,
      serviceType: profile.serviceType,
      runtime: profile.runtime,
      libraries: [...profile.libraries],
      region,
      replicas,
      cpuCores: profile.category === 'database' ? 8 : 4,
      memoryGb: profile.category === 'database' ? 32 : 8,
      baseLatencyMs: profile.baseLatencyMs,
      maxRpsPerReplica: profile.maxRpsPerReplica,
      monthlyCostPerReplica: profile.monthlyCostPerReplica,
      x: pos.x,
      y: pos.y,
      tier: profile.tier,
      environmentStage: stage,
      created_at: rawRes.createdAtIso ?? nowIso,
      last_updated: rawRes.updatedAtIso ?? nowIso,
      ...(Object.keys(cleanCloudTags).length > 0 ? { metadataTags: cleanCloudTags } : {}),
    };

    const suggestedEdges = inferEdgesToBlueprint(proposedNode, blueprint.nodes);
    const estimatedMonthlyCostUsd = Number(
      (proposedNode.replicas * proposedNode.monthlyCostPerReplica).toFixed(2),
    );

    suggestedAdditions.push({
      suggestionId: `disc-${candidateId}`,
      resource: rawRes,
      proposedNode,
      suggestedEdges,
      estimatedMonthlyCostUsd,
      matchReason: `Running ${rawRes.provider.toUpperCase()} ${profile.serviceType} in ${region} not yet present in "${blueprint.name}".`,
    });
  }

  const estimatedAddedMonthlyCostUsd = Number(
    suggestedAdditions.reduce((sum, s) => sum + s.estimatedMonthlyCostUsd, 0).toFixed(2),
  );

  return {
    provider: options.provider,
    scopeLabel: options.scopeLabel,
    scannedAt: nowIso,
    readOnly: true,
    totalRunningResources: matchedExisting.length + suggestedAdditions.length,
    alreadyInBlueprintCount: matchedExisting.length,
    suggestedAdditionsCount: suggestedAdditions.length,
    estimatedAddedMonthlyCostUsd,
    matchedExisting,
    suggestedAdditions,
  };
}

/**
 * Pure, idempotent helper that merges one or more user-approved Cloud Resource
 * Discovery suggestions into the active blueprint without duplicating existing nodes or edges.
 */
export function applyCloudDiscoverySuggestions(
  blueprint: ArchitectureBlueprint,
  suggestions: CloudResourceSuggestion[],
): {
  blueprint: ArchitectureBlueprint;
  addedNodesCount: number;
  addedEdgesCount: number;
} {
  const nextNodes: ArchNode[] = blueprint.nodes.map((n) => structuredClone(n));
  const nextEdges: ArchEdge[] = blueprint.edges.map((e) => ({ ...e }));

  const existingNodeIds = new Set(nextNodes.map((n) => n.id));
  const existingEdgeKeys = new Set(nextEdges.map((e) => `${e.source}::${e.target}`));
  const occupied = nextNodes.map((n) => ({ x: n.x, y: n.y }));

  let addedNodesCount = 0;
  let addedEdgesCount = 0;

  for (const suggestion of suggestions) {
    if (existingNodeIds.has(suggestion.proposedNode.id)) continue;

    const clonedNode = structuredClone(suggestion.proposedNode);
    const overlaps = occupied.some(
      (pos) => Math.abs(pos.x - clonedNode.x) < 200 && Math.abs(pos.y - clonedNode.y) < 92,
    );
    if (overlaps) {
      const slot = findOpenCanvasPosition(clonedNode.tier, occupied);
      clonedNode.x = slot.x;
      clonedNode.y = slot.y;
    }
    occupied.push({ x: clonedNode.x, y: clonedNode.y });
    nextNodes.push(clonedNode);
    existingNodeIds.add(clonedNode.id);
    addedNodesCount += 1;

    for (const edge of suggestion.suggestedEdges) {
      const edgeKey = `${edge.source}::${edge.target}`;
      if (
        existingNodeIds.has(edge.source) &&
        existingNodeIds.has(edge.target) &&
        !existingEdgeKeys.has(edgeKey)
      ) {
        nextEdges.push({
          ...edge,
          id: `e-disc-${nextEdges.length + 1}-${edge.source.slice(-4)}-${edge.target.slice(-4)}`,
        });
        existingEdgeKeys.add(edgeKey);
        addedEdgesCount += 1;
      }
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
