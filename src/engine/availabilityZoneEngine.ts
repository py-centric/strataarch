import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
} from '../types/architecture';
import { CANVAS_NODE_HEIGHT, CANVAS_NODE_WIDTH } from './canvasGeometry';
import { PROVIDER_META } from './catalogAndTemplates';
import { sanitizeMetadataTags } from './nodeMetadata';

export type AzRedundancyStatus = 'multi-az-quorum' | 'resilient' | 'single-az-spof';

export interface AzZoneVisual {
  azId: string;
  shortAzLabel: string;
  region: string;
  provider: DeploymentEnvironment;
  accentHex: string;
  nodeIds: string[];
  nodeNames: string[];
  x: number;
  y: number;
  width: number;
  height: number;
  totalReplicas: number;
  statefulNodeCount: number;
  singleReplicaNodeCount: number;
  /** Cumulative Fault Tolerance Score (0..100) for nodes inside this AZ */
  zoneFaultToleranceScore: number;
  /** Estimated Availability SLA % (e.g. 99.95) */
  zoneSlaPct: number;
  status: AzRedundancyStatus;
  badgeText: string;
}

export interface RegionAzRollup {
  regionKey: string;
  region: string;
  provider: DeploymentEnvironment;
  providerShortLabel: string;
  accentHex: string;
  availableAzs: string[];
  activeAzs: string[];
  nodeCount: number;
  totalReplicas: number;
  statefulCount: number;
  /** Cumulative Fault Tolerance Score (0..100) across AZs in this region */
  cumulativeFaultToleranceScore: number;
  /** Estimated Regional SLA % (e.g. 99.99) */
  cumulativeSlaPct: number;
  /** Percentage of regional capacity lost if the largest single AZ fails */
  maxAzBlastRadiusPct: number;
  status: AzRedundancyStatus;
  spofNodeIds: string[];
  zones: AzZoneVisual[];
}

export interface AvailabilityZoneMapperReport {
  blueprintFaultToleranceScore: number;
  blueprintSlaPct: number;
  totalZonesActive: number;
  singleAzRegionCount: number;
  spofNodeCount: number;
  azByNodeId: Record<string, string>;
  zones: AzZoneVisual[];
  regions: RegionAzRollup[];
}

const REGION_AZ_CATALOG: Record<string, string[]> = {
  'us-east-1': ['us-east-1a', 'us-east-1b', 'us-east-1c'],
  'us-east-2': ['us-east-2a', 'us-east-2b', 'us-east-2c'],
  'us-east4': ['us-east4-a', 'us-east4-b', 'us-east4-c'],
  'us-west-1': ['us-west-1a', 'us-west-1b'],
  'us-west-2': ['us-west-2a', 'us-west-2b', 'us-west-2c'],
  eastus: ['eastus-az1', 'eastus-az2', 'eastus-az3'],
  eastus2: ['eastus2-az1', 'eastus2-az2', 'eastus2-az3'],
  westus2: ['westus2-az1', 'westus2-az2', 'westus2-az3'],
  'europe-west1': ['europe-west1-b', 'europe-west1-c', 'europe-west1-d'],
  'europe-west3': ['europe-west3-a', 'europe-west3-b', 'europe-west3-c'],
  'europe-west4': ['europe-west4-a', 'europe-west4-b', 'europe-west4-c'],
  'eu-central-1': ['eu-central-1a', 'eu-central-1b', 'eu-central-1c'],
  'eu-west-1': ['eu-west-1a', 'eu-west-1b', 'eu-west-1c'],
  'eu-west-2': ['eu-west-2a', 'eu-west-2b', 'eu-west-2c'],
  'dc-frankfurt-01': ['dc-fra-az1', 'dc-fra-az2', 'dc-fra-az3'],
  'fra-ix-peering': ['fra-ix-pop1', 'fra-ix-pop2'],
  'global-anycast': ['anycast-pop-a', 'anycast-pop-b', 'anycast-pop-c'],
};

export function listRegionAvailabilityZones(
  region: string,
  provider: DeploymentEnvironment = 'aws',
): string[] {
  const clean = (region || '').trim().toLowerCase();
  if (REGION_AZ_CATALOG[clean]) {
    return REGION_AZ_CATALOG[clean];
  }
  if (!clean) {
    return ['zone-a', 'zone-b', 'zone-c'];
  }
  if (provider === 'azure') {
    return [`${clean}-az1`, `${clean}-az2`, `${clean}-az3`];
  }
  if (provider === 'gcp' || clean.includes('-')) {
    return [`${clean}-a`, `${clean}-b`, `${clean}-c`];
  }
  return [`${clean}a`, `${clean}b`, `${clean}c`];
}

function isStatefulCategory(node: ArchNode): boolean {
  return (
    node.category === 'database' ||
    node.category === 'storage' ||
    node.category === 'messaging'
  );
}

/**
 * Resolves the effective Availability Zone for a node from `node.availabilityZone`,
 * `metadataTags.az` / `metadataTags.availability_zone`, or deterministic regional slot.
 */
export function resolveNodeAvailabilityZone(
  node: ArchNode,
  indexInRegion = 0,
): string {
  const available = listRegionAvailabilityZones(node.region, node.provider);
  const direct = (node.availabilityZone ?? '').trim();
  if (direct) return direct;

  const cleanTags = sanitizeMetadataTags(node.metadataTags);
  const taggedAz = cleanTags['az'] || cleanTags['availability_zone'] || cleanTags['availability-zone'];
  if (taggedAz) return taggedAz;

  // Deterministic placement across first two AZs in the region so regions with >=2 nodes show AZ boundaries cleanly
  const slot = Math.abs(indexInRegion) % Math.min(2, available.length);
  return available[slot] ?? available[0];
}

export function formatShortAzLabel(azId: string, region: string): string {
  const normalizedRegion = (region || '').trim().toLowerCase();
  const normalizedAz = (azId || '').trim();
  if (
    normalizedAz.toLowerCase().startsWith(normalizedRegion) &&
    normalizedAz.length > normalizedRegion.length
  ) {
    const suffix = normalizedAz.slice(normalizedRegion.length).replace(/^[-_]/, '');
    return `AZ ${suffix.toUpperCase()}`;
  }
  return normalizedAz;
}

/**
 * Evaluates Availability Zone groupings, bounding rectangles on the 2D canvas,
 * and cumulative fault tolerance scores per AZ, per region, and blueprint-wide.
 */
export function evaluateAvailabilityZones(
  blueprint: ArchitectureBlueprint,
  nodeWidth = CANVAS_NODE_WIDTH,
  nodeHeight = CANVAS_NODE_HEIGHT,
): AvailabilityZoneMapperReport {
  if (blueprint.nodes.length === 0) {
    return {
      blueprintFaultToleranceScore: 0,
      blueprintSlaPct: 0,
      totalZonesActive: 0,
      singleAzRegionCount: 0,
      spofNodeCount: 0,
      azByNodeId: {},
      zones: [],
      regions: [],
    };
  }

  // Group nodes by provider + region first
  const regionGroups = new Map<string, ArchNode[]>();
  for (const node of blueprint.nodes) {
    const rKey = `${node.provider}::${node.region}`;
    const arr = regionGroups.get(rKey) ?? [];
    arr.push(node);
    regionGroups.set(rKey, arr);
  }

  const azByNodeId: Record<string, string> = {};
  const allZones: AzZoneVisual[] = [];
  const regionRollups: RegionAzRollup[] = [];
  let singleAzRegionCount = 0;
  const globalSpofSet = new Set<string>();

  for (const [regionKey, regionNodes] of regionGroups.entries()) {
    // Sort by X then Y for deterministic default AZ assignment
    const sortedNodes = [...regionNodes].sort((a, b) => a.x - b.x || a.y - b.y || a.id.localeCompare(b.id));
    const sample = sortedNodes[0];
    const provMeta = PROVIDER_META[sample.provider];
    const availableAzs = listRegionAvailabilityZones(sample.region, sample.provider);

    const nodesByAz = new Map<string, ArchNode[]>();
    sortedNodes.forEach((node, idx) => {
      const azId = resolveNodeAvailabilityZone(node, idx);
      azByNodeId[node.id] = azId;
      const bucket = nodesByAz.get(azId) ?? [];
      bucket.push(node);
      nodesByAz.set(azId, bucket);
    });

    const activeAzs = Array.from(nodesByAz.keys());
    const isMultiAzRegion = activeAzs.length >= 2;
    if (!isMultiAzRegion) {
      singleAzRegionCount += 1;
    }

    const regionZones: AzZoneVisual[] = [];
    let maxZoneReplicas = 0;
    const regionTotalReplicas = sortedNodes.reduce((s, n) => s + Math.max(1, n.replicas), 0);
    const regionSpofs: string[] = [];

    for (const [azId, azNodes] of nodesByAz.entries()) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;

      let totalReplicas = 0;
      let statefulNodeCount = 0;
      let singleReplicaNodeCount = 0;

      for (const n of azNodes) {
        minX = Math.min(minX, n.x);
        minY = Math.min(minY, n.y);
        maxX = Math.max(maxX, n.x + nodeWidth);
        maxY = Math.max(maxY, n.y + nodeHeight);

        const reps = Math.max(1, n.replicas);
        totalReplicas += reps;
        if (isStatefulCategory(n)) statefulNodeCount += 1;
        if (reps <= 1) {
          singleReplicaNodeCount += 1;
          regionSpofs.push(n.id);
          globalSpofSet.add(n.id);
        }
      }

      maxZoneReplicas = Math.max(maxZoneReplicas, totalReplicas);

      // Fault tolerance calculation for this AZ cell:
      // 1) Instance pool availability inside the AZ: 1 - (0.34 ^ totalReplicas)
      const replicaAvailabilityFactor = 1 - Math.pow(0.34, Math.min(8, totalReplicas));
      // 2) Cross-AZ failover bonus if sibling AZs exist in the same region
      const crossAzBonus = activeAzs.length >= 3 ? 16 : activeAzs.length === 2 ? 11 : -14;
      // 3) Penalty for single-replica SPOF nodes inside the AZ
      const spofPenalty = singleReplicaNodeCount * 16;
      // 4) Stateful replication bonus if stateful nodes have >=2 replicas
      const statefulBonus =
        statefulNodeCount > 0 && singleReplicaNodeCount === 0 ? 6 : 0;

      const rawZoneScore = Math.round(
        replicaAvailabilityFactor * 82 + crossAzBonus + statefulBonus - spofPenalty,
      );
      const zoneFaultToleranceScore = Math.max(24, Math.min(99, rawZoneScore));

      const zoneSlaPct = Number(
        Math.min(
          99.995,
          Math.max(98.5, 99.0 + (zoneFaultToleranceScore / 100) * 0.99),
        ).toFixed(3),
      );

      const status: AzRedundancyStatus =
        singleReplicaNodeCount > 0 || !isMultiAzRegion
          ? singleReplicaNodeCount > 0 || sortedNodes.length > 1
            ? 'single-az-spof'
            : 'resilient'
          : activeAzs.length >= 2 && totalReplicas >= 2
            ? 'multi-az-quorum'
            : 'resilient';

      const padX = 16;
      const padTop = 30;
      const padBottom = 16;
      const shortAzLabel = formatShortAzLabel(azId, sample.region);

      regionZones.push({
        azId,
        shortAzLabel,
        region: sample.region,
        provider: sample.provider,
        accentHex: provMeta.accentHex,
        nodeIds: azNodes.map((n) => n.id),
        nodeNames: azNodes.map((n) => n.name),
        x: minX - padX,
        y: minY - padTop,
        width: maxX - minX + padX * 2,
        height: maxY - minY + padTop + padBottom,
        totalReplicas,
        statefulNodeCount,
        singleReplicaNodeCount,
        zoneFaultToleranceScore,
        zoneSlaPct,
        status,
        badgeText: `${azId} · FT ${zoneFaultToleranceScore}% (${zoneSlaPct}%)`,
      });
    }

    const maxAzBlastRadiusPct = Math.round(
      (maxZoneReplicas / Math.max(1, regionTotalReplicas)) * 100,
    );

    // Regional cumulative fault tolerance combines AZ diversity, replica depth, and SPOF absence
    const azSpreadScore =
      activeAzs.length >= 3 ? 42 : activeAzs.length === 2 ? 34 : sortedNodes.length === 1 && regionTotalReplicas >= 2 ? 22 : 12;
    const replicaDepthScore = Math.min(
      40,
      Math.round((regionTotalReplicas / Math.max(1, sortedNodes.length)) * 15),
    );
    const blastRadiusBonus = Math.max(0, Math.round(((100 - maxAzBlastRadiusPct) / 100) * 22));
    const regionSpofPenalty = regionSpofs.length * 15;

    const cumulativeFaultToleranceScore = Math.max(
      28,
      Math.min(
        99,
        azSpreadScore + replicaDepthScore + blastRadiusBonus - regionSpofPenalty,
      ),
    );
    const cumulativeSlaPct = Number(
      Math.min(
        99.999,
        Math.max(99.0, 99.1 + (cumulativeFaultToleranceScore / 100) * 0.895),
      ).toFixed(3),
    );

    const regionStatus: AzRedundancyStatus =
      regionSpofs.length > 0 || (sortedNodes.length >= 2 && activeAzs.length < 2)
        ? 'single-az-spof'
        : activeAzs.length >= 2 && cumulativeFaultToleranceScore >= 80
          ? 'multi-az-quorum'
          : 'resilient';

    // Also tag single-AZ multi-node regions so SPOF count reflects co-location risk
    if (sortedNodes.length >= 2 && activeAzs.length < 2) {
      for (const n of sortedNodes) {
        if (!regionSpofs.includes(n.id)) {
          regionSpofs.push(n.id);
        }
        globalSpofSet.add(n.id);
      }
      // Update the single zone's status to single-az-spof
      if (regionZones[0]) {
        regionZones[0].status = 'single-az-spof';
        regionZones[0].zoneFaultToleranceScore = Math.min(
          62,
          regionZones[0].zoneFaultToleranceScore,
        );
        regionZones[0].badgeText = `${regionZones[0].azId} · FT ${regionZones[0].zoneFaultToleranceScore}% (Single-AZ)`;
      }
    }

    allZones.push(...regionZones);
    regionRollups.push({
      regionKey,
      region: sample.region,
      provider: sample.provider,
      providerShortLabel: provMeta.shortLabel,
      accentHex: provMeta.accentHex,
      availableAzs,
      activeAzs,
      nodeCount: sortedNodes.length,
      totalReplicas: regionTotalReplicas,
      statefulCount: sortedNodes.filter(isStatefulCategory).length,
      cumulativeFaultToleranceScore,
      cumulativeSlaPct,
      maxAzBlastRadiusPct,
      status: regionStatus,
      spofNodeIds: regionSpofs,
      zones: regionZones,
    });
  }

  regionRollups.sort(
    (a, b) =>
      a.cumulativeFaultToleranceScore - b.cumulativeFaultToleranceScore ||
      b.nodeCount - a.nodeCount,
  );

  // Blueprint cumulative fault tolerance weights regional scores by node count + multi-region bonus
  const weightedRegionSum = regionRollups.reduce(
    (acc, r) => acc + r.cumulativeFaultToleranceScore * r.nodeCount,
    0,
  );
  const multiRegionBonus = regionRollups.length >= 3 ? 6 : regionRollups.length === 2 ? 3 : 0;
  const blueprintFaultToleranceScore = Math.max(
    25,
    Math.min(
      99,
      Math.round(weightedRegionSum / Math.max(1, blueprint.nodes.length) + multiRegionBonus),
    ),
  );
  const blueprintSlaPct = Number(
    Math.min(
      99.999,
      Math.max(99.0, 99.15 + (blueprintFaultToleranceScore / 100) * 0.845),
    ).toFixed(3),
  );

  return {
    blueprintFaultToleranceScore,
    blueprintSlaPct,
    totalZonesActive: allZones.length,
    singleAzRegionCount,
    spofNodeCount: globalSpofSet.size,
    azByNodeId,
    zones: allZones,
    regions: regionRollups,
  };
}

/**
 * Distributes nodes within each region across distinct Availability Zones (a, b, c)
 * and scales any 1x SPOF nodes to >= 2 replicas to maximize Multi-AZ fault tolerance.
 */
export function rebalanceBlueprintMultiAz(
  blueprint: ArchitectureBlueprint,
): ArchitectureBlueprint {
  const regionCounters = new Map<string, number>();

  const nextNodes = blueprint.nodes.map((node) => {
    const rKey = `${node.provider}::${node.region}`;
    const idx = regionCounters.get(rKey) ?? 0;
    regionCounters.set(rKey, idx + 1);

    const availableAzs = listRegionAvailabilityZones(node.region, node.provider);
    const assignedAz = availableAzs[idx % availableAzs.length];
    const nextReplicas = Math.max(2, node.replicas);

    return {
      ...node,
      availabilityZone: assignedAz,
      replicas: nextReplicas,
    };
  });

  return {
    ...blueprint,
    nodes: nextNodes,
  };
}
