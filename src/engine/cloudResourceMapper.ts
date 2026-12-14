import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  CloudOAuthProvider,
  DiscoveredCloudResource,
  EdgeProtocol,
  EnvironmentStage,
  LanguageRuntime,
  NodeCategory,
} from '../types/architecture';

interface ClassifiedResourceProfile {
  category: NodeCategory;
  tier: 0 | 1 | 2 | 3;
  serviceType: string;
  runtime: LanguageRuntime;
  libraries: string[];
  baseLatencyMs: number;
  maxRpsPerReplica: number;
  monthlyCostPerReplica: number;
  defaultReplicas: number;
}

const PROVIDER_DEFAULT_REGIONS: Record<CloudOAuthProvider, string> = {
  aws: 'us-east-1',
  azure: 'eastus2',
  gcp: 'us-central1',
};

function sanitizeExternalIdToNodeId(provider: CloudOAuthProvider, externalId: string): string {
  const slug = externalId
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const tail = slug.length > 26 ? slug.slice(-26) : slug || 'resource';
  return `cloud-${provider}-${tail}`;
}

export function classifyCloudResource(res: DiscoveredCloudResource): ClassifiedResourceProfile {
  const rawType = res.nativeType.toLowerCase();
  const runtimeFromTags = inferRuntimeFromTags(res);

  // 1. Ingress / Edge Load Balancers / CDN / API Gateways / WAF
  if (
    rawType.includes('frontdoor') ||
    rawType.includes('applicationgateway') ||
    rawType.includes('loadbalancer') ||
    rawType.includes('elasticloadbalancing') ||
    rawType.includes('apigateway') ||
    rawType.includes('cloudfront') ||
    rawType.includes('forwardingrule') ||
    rawType.includes('ingress')
  ) {
    return {
      category: 'ingress',
      tier: 0,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Edge Load Balancer'),
      runtime: 'managed',
      libraries:
        res.provider === 'aws'
          ? ['aws-cdk-lib', 'envoy']
          : res.provider === 'azure'
            ? ['azure-mgmt-cdn', 'envoy']
            : ['google-cloud-compute', 'envoy'],
      baseLatencyMs: 5,
      maxRpsPerReplica: 5000,
      monthlyCostPerReplica: 85,
      defaultReplicas: 2,
    };
  }

  // 2. Security / Identity / KMS / Firewalls / Vaults
  if (
    rawType.includes('keyvault') ||
    rawType.includes('kms') ||
    rawType.includes('waf') ||
    rawType.includes('firewall') ||
    rawType.includes('secretmanager') ||
    rawType.includes('security')
  ) {
    return {
      category: 'security',
      tier: 0,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Cloud Security Policy'),
      runtime: 'managed',
      libraries:
        res.provider === 'aws'
          ? ['aws-sdk-kms', 'iam-oidc']
          : res.provider === 'azure'
            ? ['azure-keyvault-secrets', 'entra-id']
            : ['google-cloud-kms', 'workload-identity'],
      baseLatencyMs: 3,
      maxRpsPerReplica: 6500,
      monthlyCostPerReplica: 45,
      defaultReplicas: 2,
    };
  }

  // 3. Messaging / Event Streaming / Queues
  if (
    rawType.includes('pubsub') ||
    rawType.includes('servicebus') ||
    rawType.includes('eventhub') ||
    rawType.includes('eventbridge') ||
    rawType.includes('sqs') ||
    rawType.includes('sns') ||
    rawType.includes('msk') ||
    rawType.includes('kafka')
  ) {
    return {
      category: 'messaging',
      tier: 2,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Managed Event Stream'),
      runtime: 'managed',
      libraries:
        res.provider === 'aws'
          ? ['boto3', 'cloudevents']
          : res.provider === 'azure'
            ? ['azure-servicebus', 'cloudevents']
            : ['google-cloud-pubsub', 'cloudevents'],
      baseLatencyMs: 6,
      maxRpsPerReplica: 5500,
      monthlyCostPerReplica: 70,
      defaultReplicas: 2,
    };
  }

  // 4. Observability / Telemetry / Monitoring
  if (
    rawType.includes('insights') ||
    rawType.includes('monitor') ||
    rawType.includes('cloudwatch') ||
    rawType.includes('logging') ||
    rawType.includes('trace') ||
    rawType.includes('otel') ||
    rawType.includes('grafana') ||
    rawType.includes('prometheus')
  ) {
    return {
      category: 'observability',
      tier: 2,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Cloud Telemetry Sink'),
      runtime: 'managed',
      libraries: ['opentelemetry-collector', 'prometheus'],
      baseLatencyMs: 4,
      maxRpsPerReplica: 7000,
      monthlyCostPerReplica: 65,
      defaultReplicas: 2,
    };
  }

  // 5. Databases / Caches
  if (
    rawType.includes('sql') ||
    rawType.includes('rds') ||
    rawType.includes('aurora') ||
    rawType.includes('spanner') ||
    rawType.includes('firestore') ||
    rawType.includes('bigtable') ||
    rawType.includes('dynamodb') ||
    rawType.includes('documentdb') ||
    rawType.includes('cosmos') ||
    rawType.includes('redis') ||
    rawType.includes('elasticache') ||
    rawType.includes('database')
  ) {
    return {
      category: 'database',
      tier: 3,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Managed Cloud Database'),
      runtime: 'managed',
      libraries:
        res.provider === 'aws'
          ? ['sqlx', 'psycopg3']
          : res.provider === 'azure'
            ? ['azure-cosmos', 'sqlx']
            : ['cloud-sql-connector', 'sqlx'],
      baseLatencyMs: 11,
      maxRpsPerReplica: 2000,
      monthlyCostPerReplica: 320,
      defaultReplicas: 2,
    };
  }

  // 6. Object / Block Storage
  if (
    rawType.includes('storage') ||
    rawType.includes('s3') ||
    rawType.includes('bucket') ||
    rawType.includes('blob')
  ) {
    return {
      category: 'storage',
      tier: 3,
      serviceType: formatServiceType(res.provider, res.nativeType, 'Object Storage Bucket'),
      runtime: 'managed',
      libraries:
        res.provider === 'aws'
          ? ['aws-sdk-s3']
          : res.provider === 'azure'
            ? ['azure-storage-blob']
            : ['google-cloud-storage'],
      baseLatencyMs: 9,
      maxRpsPerReplica: 4200,
      monthlyCostPerReplica: 50,
      defaultReplicas: 2,
    };
  }

  // 7. Default: Compute (Cloud Run, EKS, AKS, GKE, Lambda, App Service, VMs)
  const runtime = res.runtimeHint ?? runtimeFromTags ?? 'go';
  const libraries =
    runtime === 'rust'
      ? ['tokio', 'axum', 'tonic']
      : runtime === 'python'
        ? ['fastapi', 'pydantic', 'uvicorn']
        : runtime === 'go'
          ? ['chi', 'grpc-go', 'otel-go']
          : ['cloud-runtime'];

  return {
    category: 'compute',
    tier: 1,
    serviceType: formatServiceType(res.provider, res.nativeType, 'Cloud Compute Service'),
    runtime,
    libraries,
    baseLatencyMs: runtime === 'rust' ? 6 : runtime === 'go' ? 9 : 14,
    maxRpsPerReplica: runtime === 'rust' ? 2600 : runtime === 'go' ? 2100 : 1400,
    monthlyCostPerReplica: 125,
    defaultReplicas: 2,
  };
}

function inferRuntimeFromTags(res: DiscoveredCloudResource): LanguageRuntime | null {
  const combined = `${res.name} ${JSON.stringify(res.tags ?? {})}`.toLowerCase();
  if (combined.includes('rust') || combined.includes('tokio') || combined.includes('axum')) {
    return 'rust';
  }
  if (combined.includes('python') || combined.includes('fastapi') || combined.includes('py')) {
    return 'python';
  }
  if (combined.includes('golang') || /\bgo\b/.test(combined)) {
    return 'go';
  }
  return null;
}

function inferStageFromTags(res: DiscoveredCloudResource): EnvironmentStage {
  const envVal = (
    res.environmentStage ??
    res.tags?.environment ??
    res.tags?.env ??
    res.tags?.stage ??
    res.name
  ).toLowerCase();

  if (envVal.includes('stag') || envVal.includes('uat') || envVal.includes('preprod')) {
    return 'staging';
  }
  if (envVal.includes('dev') || envVal.includes('sandbox') || envVal.includes('test')) {
    return 'development';
  }
  return 'production';
}

function formatServiceType(
  provider: CloudOAuthProvider,
  nativeType: string,
  fallback: string,
): string {
  const clean = nativeType.trim();
  if (!clean) return fallback;
  const prefix = provider.toUpperCase();
  if (clean.includes('/')) {
    const tail = clean.split('/').pop() ?? clean;
    return `${prefix} ${tail}`.slice(0, 42);
  }
  if (clean.startsWith('arn:aws:')) {
    const parts = clean.split(':');
    return `AWS ${(parts[2] ?? 'Service').toUpperCase()}`.slice(0, 42);
  }
  return clean.slice(0, 42);
}

function findOpenCanvasSlot(
  tier: 0 | 1 | 2 | 3,
  occupied: Array<{ x: number; y: number }>,
): { x: number; y: number } {
  for (let slot = 0; slot < 24; slot++) {
    const colShift = Math.floor(slot / 6) * 52;
    const x = 90 + tier * 255 + colShift;
    const y = 84 + (slot % 6) * 108;
    const overlaps = occupied.some(
      (pos) => Math.abs(pos.x - x) < 200 && Math.abs(pos.y - y) < 92,
    );
    if (!overlaps) {
      return { x, y };
    }
  }
  return { x: 90 + tier * 255, y: 84 + occupied.length * 42 };
}

function inferEdgesForImportedNodes(
  allNodes: ArchNode[],
  importedIds: Set<string>,
  existingEdges: ArchEdge[],
): ArchEdge[] {
  const edgeKeys = new Set(existingEdges.map((e) => `${e.source}::${e.target}`));
  const addedEdges: ArchEdge[] = [];

  const addLink = (source: string, target: string, protocol: EdgeProtocol, weight = 0.75) => {
    if (source === target) return;
    const key = `${source}::${target}`;
    if (edgeKeys.has(key)) return;
    edgeKeys.add(key);
    addedEdges.push({
      id: `e-sync-${addedEdges.length + 1}-${source.slice(-5)}-${target.slice(-5)}`,
      source,
      target,
      protocol,
      sync: protocol !== 'EventStream' && protocol !== 'OTLP',
      trafficWeight: weight,
      latencyOverheadMs: protocol === 'HTTP/2' ? 3 : 2,
    });
  };

  const ingressNodes = allNodes.filter((n) => n.category === 'ingress');
  const computeNodes = allNodes.filter((n) => n.category === 'compute');
  const messagingNodes = allNodes.filter((n) => n.category === 'messaging');
  const dataNodes = allNodes.filter((n) => n.category === 'database' || n.category === 'storage');
  const obsNodes = allNodes.filter((n) => n.category === 'observability');

  // Connect ingress -> compute if either endpoint was newly imported
  for (const ing of ingressNodes) {
    for (const comp of computeNodes.slice(0, 4)) {
      if (importedIds.has(ing.id) || importedIds.has(comp.id)) {
        addLink(ing.id, comp.id, 'HTTP/2', 0.8);
      }
    }
  }

  // Connect compute -> database/storage & messaging for newly imported nodes
  for (const comp of computeNodes) {
    for (const db of dataNodes.slice(0, 3)) {
      if (importedIds.has(comp.id) || importedIds.has(db.id)) {
        if (comp.provider === db.provider || dataNodes.length <= 2) {
          addLink(comp.id, db.id, 'SQL/TLS', 0.65);
        }
      }
    }
    for (const bus of messagingNodes.slice(0, 2)) {
      if (importedIds.has(comp.id) || importedIds.has(bus.id)) {
        addLink(comp.id, bus.id, 'EventStream', 0.6);
      }
    }
    for (const obs of obsNodes.slice(0, 1)) {
      if (importedIds.has(comp.id) || importedIds.has(obs.id)) {
        addLink(comp.id, obs.id, 'OTLP', 0.35);
      }
    }
  }

  return addedEdges;
}

export interface MapCloudResourcesOptions {
  importMode?: 'merge' | 'replace';
  provider: CloudOAuthProvider;
  scopeLabel: string;
  nowIso?: string;
}

/**
 * Normalizes live cloud resources discovered via AWS / Azure / GCP OAuth APIs into
 * a complete StrataArch `ArchitectureBlueprint` (either merged into the active blueprint
 * with deterministic ID deduplication or replacing it cleanly).
 */
export function mapCloudResourcesToBlueprint(
  resources: DiscoveredCloudResource[],
  existingBlueprint: ArchitectureBlueprint,
  options: MapCloudResourcesOptions,
): {
  blueprint: ArchitectureBlueprint;
  importedNodesCount: number;
  inferredEdgesCount: number;
} {
  const mode = options.importMode ?? 'merge';
  const nowIso = options.nowIso ?? new Date().toISOString();

  const baseNodes: ArchNode[] =
    mode === 'replace' ? [] : existingBlueprint.nodes.map((n) => structuredClone(n));
  const baseEdges: ArchEdge[] =
    mode === 'replace' ? [] : existingBlueprint.edges.map((e) => ({ ...e }));

  const existingById = new Map(baseNodes.map((n) => [n.id, n]));
  const occupiedPositions = baseNodes.map((n) => ({ x: n.x, y: n.y }));
  const importedIds = new Set<string>();

  for (const res of resources.slice(0, 60)) {
    const nodeId = sanitizeExternalIdToNodeId(res.provider, res.externalId || res.name);
    const profile = classifyCloudResource(res);
    const stage = inferStageFromTags(res);
    const replicas = Math.max(1, Math.min(24, Math.round(res.replicaCount ?? profile.defaultReplicas)));
    const region = res.region?.trim() || PROVIDER_DEFAULT_REGIONS[res.provider];
    const createdAt = res.createdAtIso ?? nowIso;
    const updatedAt = res.updatedAtIso ?? nowIso;

    const existing = existingById.get(nodeId);
    if (existing) {
      existing.name = res.name.trim() || existing.name;
      existing.region = region;
      existing.replicas = replicas;
      existing.environmentStage = stage;
      existing.last_updated = updatedAt;
      importedIds.add(nodeId);
      continue;
    }

    const pos = findOpenCanvasSlot(profile.tier, occupiedPositions);
    occupiedPositions.push(pos);

    const createdNode: ArchNode = {
      id: nodeId,
      name: (res.name || res.externalId).trim().slice(0, 48),
      provider: res.provider,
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
      created_at: createdAt,
      last_updated: updatedAt,
    };

    baseNodes.push(createdNode);
    existingById.set(nodeId, createdNode);
    importedIds.add(nodeId);
  }

  const newEdges = inferEdgesForImportedNodes(baseNodes, importedIds, baseEdges);
  const mergedEdges = [...baseEdges, ...newEdges];

  const nextBlueprint: ArchitectureBlueprint =
    mode === 'replace'
      ? {
          ...existingBlueprint,
          id: `synced-${options.provider}-${Date.now().toString(36).slice(-5)}`,
          name: `${options.provider.toUpperCase()} Live Sync (${options.scopeLabel})`,
          subtitle: `Imported ${importedIds.size} live ${options.provider.toUpperCase()} resources via OAuth`,
          nodes: baseNodes,
          edges: mergedEdges,
        }
      : {
          ...existingBlueprint,
          nodes: baseNodes,
          edges: mergedEdges,
        };

  return {
    blueprint: nextBlueprint,
    importedNodesCount: importedIds.size,
    inferredEdgesCount: newEdges.length,
  };
}
