import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
} from '../types/architecture';
import { CloudResourceDiscoveryReport } from './cloudResourceDiscovery';

export const WORLD_MAP_WIDTH = 960;
export const WORLD_MAP_HEIGHT = 460;

export type ContinentZone =
  | 'North America'
  | 'South America'
  | 'Europe'
  | 'Asia-Pacific'
  | 'Middle East & Africa'
  | 'Global Edge';

export interface CloudRegionGeoMetadata {
  regionCode: string;
  cityLabel: string;
  continent: ContinentZone;
  lat: number;
  lon: number;
}

export interface RegionalResourceCluster {
  regionCode: string;
  cityLabel: string;
  continent: ContinentZone;
  lat: number;
  lon: number;
  svgX: number;
  svgY: number;
  nodes: ArchNode[];
  nodeCount: number;
  totalReplicas: number;
  totalCpuCores: number;
  totalMemoryGb: number;
  monthlyCostUsd: number;
  providers: DeploymentEnvironment[];
  dominantProvider: DeploymentEnvironment;
  categories: string[];
  unmappedDiscoveryCount: number;
}

export interface CrossRegionLinkArc {
  id: string;
  sourceRegion: string;
  targetRegion: string;
  sourceX: number;
  sourceY: number;
  targetX: number;
  targetY: number;
  controlX: number;
  controlY: number;
  edgeCount: number;
  protocols: string[];
  hasSyncTraffic: boolean;
}

export interface RegionalWorldMapModel {
  clusters: RegionalResourceCluster[];
  crossRegionArcs: CrossRegionLinkArc[];
  totalDeployedNodes: number;
  activeRegionCount: number;
  activeContinentCount: number;
  multiProviderRegionCount: number;
  totalMonthlyCostUsd: number;
  totalReplicas: number;
}

const KNOWN_CLOUD_REGIONS: Record<string, Omit<CloudRegionGeoMetadata, 'regionCode'>> = {
  // North America (AWS, Azure, GCP, Global Edge)
  'us-east-1': { cityLabel: 'N. Virginia', continent: 'North America', lat: 38.95, lon: -77.45 },
  'us-east-2': { cityLabel: 'Ohio', continent: 'North America', lat: 40.1, lon: -82.99 },
  'us-west-1': { cityLabel: 'N. California', continent: 'North America', lat: 37.35, lon: -121.96 },
  'us-west-2': { cityLabel: 'Oregon', continent: 'North America', lat: 45.84, lon: -119.7 },
  'ca-central-1': { cityLabel: 'Montreal', continent: 'North America', lat: 45.5, lon: -73.57 },
  eastus: { cityLabel: 'Virginia (East US)', continent: 'North America', lat: 37.43, lon: -78.65 },
  eastus2: { cityLabel: 'Virginia South', continent: 'North America', lat: 36.67, lon: -78.38 },
  centralus: { cityLabel: 'Iowa', continent: 'North America', lat: 41.59, lon: -93.62 },
  westus: { cityLabel: 'California', continent: 'North America', lat: 37.78, lon: -122.42 },
  westus2: { cityLabel: 'Washington', continent: 'North America', lat: 47.23, lon: -119.85 },
  westus3: { cityLabel: 'Phoenix', continent: 'North America', lat: 33.45, lon: -112.07 },
  'us-central1': { cityLabel: 'Council Bluffs', continent: 'North America', lat: 41.26, lon: -95.86 },
  'us-east1': { cityLabel: 'South Carolina', continent: 'North America', lat: 33.2, lon: -80.01 },
  'us-east4': { cityLabel: 'Ashburn', continent: 'North America', lat: 39.04, lon: -77.49 },
  'us-west1': { cityLabel: 'The Dalles', continent: 'North America', lat: 45.6, lon: -121.18 },
  'northamerica-northeast1': { cityLabel: 'Montreal', continent: 'North America', lat: 45.52, lon: -73.6 },
  'dc-chicago-01': { cityLabel: 'Chicago Sovereign DC', continent: 'North America', lat: 41.88, lon: -87.63 },
  'global-anycast': { cityLabel: 'Global Anycast Edge PoP', continent: 'Global Edge', lat: 40.71, lon: -42.0 },
  global: { cityLabel: 'Global Anycast Edge PoP', continent: 'Global Edge', lat: 40.71, lon: -42.0 },

  // South America
  'sa-east-1': { cityLabel: 'Sao Paulo', continent: 'South America', lat: -23.55, lon: -46.63 },
  'southamerica-east1': { cityLabel: 'Sao Paulo', continent: 'South America', lat: -23.53, lon: -46.62 },
  brazilsouth: { cityLabel: 'Sao Paulo State', continent: 'South America', lat: -23.58, lon: -46.65 },

  // Europe (AWS, Azure, GCP, On-Prem)
  'eu-west-1': { cityLabel: 'Dublin', continent: 'Europe', lat: 53.35, lon: -6.26 },
  'eu-west-2': { cityLabel: 'London', continent: 'Europe', lat: 51.51, lon: -0.13 },
  'eu-west-3': { cityLabel: 'Paris', continent: 'Europe', lat: 48.86, lon: 2.35 },
  'eu-central-1': { cityLabel: 'Frankfurt', continent: 'Europe', lat: 50.11, lon: 8.68 },
  'eu-central-2': { cityLabel: 'Zurich', continent: 'Europe', lat: 47.37, lon: 8.54 },
  'eu-north-1': { cityLabel: 'Stockholm', continent: 'Europe', lat: 59.33, lon: 18.07 },
  'eu-south-1': { cityLabel: 'Milan', continent: 'Europe', lat: 45.46, lon: 9.19 },
  'europe-west1': { cityLabel: 'St. Ghislain (Belgium)', continent: 'Europe', lat: 50.45, lon: 3.82 },
  'europe-west2': { cityLabel: 'London', continent: 'Europe', lat: 51.5, lon: -0.1 },
  'europe-west3': { cityLabel: 'Frankfurt', continent: 'Europe', lat: 50.12, lon: 8.7 },
  'europe-west4': { cityLabel: 'Eemshaven (Netherlands)', continent: 'Europe', lat: 53.44, lon: 6.83 },
  'europe-north1': { cityLabel: 'Hamina (Finland)', continent: 'Europe', lat: 60.57, lon: 27.19 },
  westeurope: { cityLabel: 'Amsterdam', continent: 'Europe', lat: 52.37, lon: 4.9 },
  northeurope: { cityLabel: 'Dublin', continent: 'Europe', lat: 53.33, lon: -6.25 },
  germanywestcentral: { cityLabel: 'Frankfurt', continent: 'Europe', lat: 50.1, lon: 8.66 },
  uksouth: { cityLabel: 'London', continent: 'Europe', lat: 51.52, lon: -0.15 },
  'dc-frankfurt-01': { cityLabel: 'Frankfurt On-Prem Vault', continent: 'Europe', lat: 49.95, lon: 8.95 },
  'dc-zurich-01': { cityLabel: 'Zurich Sovereign Vault', continent: 'Europe', lat: 47.38, lon: 8.53 },
  'on-prem-dc1': { cityLabel: 'Primary Sovereign Datacenter', continent: 'Europe', lat: 48.14, lon: 11.58 },

  // Middle East & Africa
  'me-central-1': { cityLabel: 'UAE (Dubai)', continent: 'Middle East & Africa', lat: 25.2, lon: 55.27 },
  'me-south-1': { cityLabel: 'Bahrain', continent: 'Middle East & Africa', lat: 26.07, lon: 50.56 },
  'af-south-1': { cityLabel: 'Cape Town', continent: 'Middle East & Africa', lat: -33.92, lon: 18.42 },
  uaenorth: { cityLabel: 'Dubai', continent: 'Middle East & Africa', lat: 25.26, lon: 55.3 },

  // Asia-Pacific
  'ap-southeast-1': { cityLabel: 'Singapore', continent: 'Asia-Pacific', lat: 1.35, lon: 103.82 },
  'ap-southeast-2': { cityLabel: 'Sydney', continent: 'Asia-Pacific', lat: -33.87, lon: 151.21 },
  'ap-northeast-1': { cityLabel: 'Tokyo', continent: 'Asia-Pacific', lat: 35.68, lon: 139.77 },
  'ap-northeast-2': { cityLabel: 'Seoul', continent: 'Asia-Pacific', lat: 37.57, lon: 126.98 },
  'ap-south-1': { cityLabel: 'Mumbai', continent: 'Asia-Pacific', lat: 19.08, lon: 72.88 },
  'asia-east1': { cityLabel: 'Changhua (Taiwan)', continent: 'Asia-Pacific', lat: 24.05, lon: 120.52 },
  'asia-northeast1': { cityLabel: 'Tokyo', continent: 'Asia-Pacific', lat: 35.69, lon: 139.69 },
  'asia-southeast1': { cityLabel: 'Jurong West (Singapore)', continent: 'Asia-Pacific', lat: 1.34, lon: 103.7 },
  southeastasia: { cityLabel: 'Singapore', continent: 'Asia-Pacific', lat: 1.29, lon: 103.85 },
  japaneast: { cityLabel: 'Tokyo', continent: 'Asia-Pacific', lat: 35.67, lon: 139.75 },
  australiaeast: { cityLabel: 'New South Wales', continent: 'Asia-Pacific', lat: -33.86, lon: 151.2 },
};

function deterministicHash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

export function resolveCloudRegionCoordinates(
  rawRegion: string,
  providerHint?: DeploymentEnvironment,
): CloudRegionGeoMetadata {
  const normalized = (rawRegion || '').trim().toLowerCase() || 'us-east-1';
  const exact = KNOWN_CLOUD_REGIONS[normalized];
  if (exact) {
    return {
      regionCode: rawRegion.trim() || normalized,
      ...exact,
    };
  }

  // Prefix heuristics for custom/regional aliases
  if (normalized.startsWith('eu') || normalized.includes('frankfurt') || normalized.includes('london') || normalized.includes('zurich')) {
    const jitter = ((deterministicHash(normalized) % 9) - 4) * 1.1;
    return {
      regionCode: rawRegion.trim() || normalized,
      cityLabel: `Europe Cluster (${rawRegion.trim()})`,
      continent: 'Europe',
      lat: 49.5 + jitter * 0.6,
      lon: 7.5 + jitter,
    };
  }
  if (normalized.startsWith('ap') || normalized.startsWith('asia') || normalized.includes('tokyo') || normalized.includes('singapore')) {
    const jitter = ((deterministicHash(normalized) % 9) - 4) * 1.4;
    return {
      regionCode: rawRegion.trim() || normalized,
      cityLabel: `APAC Cluster (${rawRegion.trim()})`,
      continent: 'Asia-Pacific',
      lat: 22.0 + jitter,
      lon: 118.0 + jitter * 1.2,
    };
  }
  if (normalized.startsWith('sa') || normalized.includes('brazil')) {
    return {
      regionCode: rawRegion.trim() || normalized,
      cityLabel: `LATAM Cluster (${rawRegion.trim()})`,
      continent: 'South America',
      lat: -23.55,
      lon: -46.63,
    };
  }
  if (normalized.includes('anycast') || normalized.includes('edge') || normalized.includes('global')) {
    return {
      regionCode: rawRegion.trim() || normalized,
      cityLabel: `Global Edge (${rawRegion.trim()})`,
      continent: 'Global Edge',
      lat: 40.71,
      lon: -42.0,
    };
  }
  if (providerHint === 'on-prem' || normalized.startsWith('dc-') || normalized.includes('on-prem')) {
    const jitter = ((deterministicHash(normalized) % 7) - 3) * 1.2;
    return {
      regionCode: rawRegion.trim() || normalized,
      cityLabel: `On-Prem Datacenter (${rawRegion.trim()})`,
      continent: 'Europe',
      lat: 48.8 + jitter * 0.5,
      lon: 9.2 + jitter,
    };
  }

  const jitter = ((deterministicHash(normalized) % 11) - 5) * 1.5;
  return {
    regionCode: rawRegion.trim() || 'us-east-1',
    cityLabel: `North America (${rawRegion.trim() || 'us-east-1'})`,
    continent: 'North America',
    lat: 39.0 + jitter * 0.5,
    lon: -88.0 + jitter,
  };
}

/**
 * Equirectangular geographic projection cropped cleanly to [-60°, +80°] latitude
 * so populated cloud datacenter continents fill the 960×460 map viewport with zero distortion.
 */
export function projectLatLonToSvg(
  lat: number,
  lon: number,
  width = WORLD_MAP_WIDTH,
  height = WORLD_MAP_HEIGHT,
): { svgX: number; svgY: number } {
  const clampedLon = Math.max(-175, Math.min(175, lon));
  const clampedLat = Math.max(-56, Math.min(76, lat));

  const svgX = Number((((clampedLon + 180) / 360) * width).toFixed(1));
  // Map lat +78° -> y=16, lat -58° -> y=height-16
  const latSpan = 78 - -58; // 136 degrees
  const normalizedY = (78 - clampedLat) / latSpan;
  const svgY = Number((18 + normalizedY * (height - 36)).toFixed(1));

  return { svgX, svgY };
}

export function buildRegionalWorldMapModel(
  blueprint: ArchitectureBlueprint,
  discoveryReport?: CloudResourceDiscoveryReport | null,
  providerFilter: 'all' | DeploymentEnvironment = 'all',
): RegionalWorldMapModel {
  const filteredNodes =
    providerFilter === 'all'
      ? blueprint.nodes
      : blueprint.nodes.filter((n) => n.provider === providerFilter);

  const filteredNodeIds = new Set(filteredNodes.map((n) => n.id));

  // Count any unmapped discovery suggestions by normalized region
  const discoveryCountByRegion = new Map<string, number>();
  if (discoveryReport) {
    for (const item of discoveryReport.suggestedAdditions) {
      if (providerFilter !== 'all' && item.proposedNode.provider !== providerFilter) {
        continue;
      }
      const key = item.proposedNode.region.trim().toLowerCase();
      discoveryCountByRegion.set(key, (discoveryCountByRegion.get(key) ?? 0) + 1);
    }
  }

  const groupMap = new Map<string, ArchNode[]>();
  const displayCodeByKey = new Map<string, string>();
  for (const node of filteredNodes) {
    const key = (node.region || 'us-east-1').trim().toLowerCase();
    if (!groupMap.has(key)) {
      groupMap.set(key, []);
      displayCodeByKey.set(key, (node.region || 'us-east-1').trim());
    }
    groupMap.get(key)!.push(node);
  }

  const clusters: RegionalResourceCluster[] = [];
  const clusterByNodeId = new Map<string, RegionalResourceCluster>();

  for (const [key, nodes] of groupMap.entries()) {
    const displayRegionCode = displayCodeByKey.get(key) ?? key;
    const geo = resolveCloudRegionCoordinates(displayRegionCode, nodes[0]?.provider);
    const { svgX, svgY } = projectLatLonToSvg(geo.lat, geo.lon);

    const providerCounts = new Map<DeploymentEnvironment, number>();
    const categorySet = new Set<string>();
    let totalReplicas = 0;
    let totalCpuCores = 0;
    let totalMemoryGb = 0;
    let monthlyCostUsd = 0;

    for (const n of nodes) {
      providerCounts.set(n.provider, (providerCounts.get(n.provider) ?? 0) + 1);
      categorySet.add(n.category);
      totalReplicas += n.replicas;
      totalCpuCores += n.replicas * n.cpuCores;
      totalMemoryGb += n.replicas * n.memoryGb;
      monthlyCostUsd += n.replicas * n.monthlyCostPerReplica;
    }

    const providers = Array.from(providerCounts.keys());
    const dominantProvider =
      Array.from(providerCounts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'aws';

    const cluster: RegionalResourceCluster = {
      regionCode: displayRegionCode,
      cityLabel: geo.cityLabel,
      continent: geo.continent,
      lat: geo.lat,
      lon: geo.lon,
      svgX,
      svgY,
      nodes,
      nodeCount: nodes.length,
      totalReplicas,
      totalCpuCores,
      totalMemoryGb,
      monthlyCostUsd: Number(monthlyCostUsd.toFixed(2)),
      providers,
      dominantProvider,
      categories: Array.from(categorySet),
      unmappedDiscoveryCount: discoveryCountByRegion.get(key) ?? 0,
    };

    clusters.push(cluster);
    for (const n of nodes) {
      clusterByNodeId.set(n.id, cluster);
    }
  }

  // Sort clusters by node count descending, then monthly spend descending
  clusters.sort((a, b) => {
    if (b.nodeCount !== a.nodeCount) return b.nodeCount - a.nodeCount;
    if (b.monthlyCostUsd !== a.monthlyCostUsd) return b.monthlyCostUsd - a.monthlyCostUsd;
    return a.regionCode.localeCompare(b.regionCode);
  });

  // Ensure closely co-located datacenter regions (e.g. us-east-1 & eastus2 in Virginia) maintain >= 26px pin separation
  const minPinDist = 26;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const a = clusters[i];
        const b = clusters[j];
        const dx = b.svgX - a.svgX;
        const dy = b.svgY - a.svgY;
        const dist = Math.hypot(dx, dy);
        if (dist < minPinDist) {
          const push = (minPinDist - dist) / 2 + 2;
          const ux = dist > 0.5 ? dx / dist : 0.85;
          const uy = dist > 0.5 ? dy / dist : 0.52;
          a.svgX = Number(Math.max(28, Math.min(WORLD_MAP_WIDTH - 28, a.svgX - ux * push)).toFixed(1));
          a.svgY = Number(Math.max(24, Math.min(WORLD_MAP_HEIGHT - 24, a.svgY - uy * push)).toFixed(1));
          b.svgX = Number(Math.max(28, Math.min(WORLD_MAP_WIDTH - 28, b.svgX + ux * push)).toFixed(1));
          b.svgY = Number(Math.max(24, Math.min(WORLD_MAP_HEIGHT - 24, b.svgY + uy * push)).toFixed(1));
        }
      }
    }
  }

  // Aggregate cross-region network arcs between active clusters
  const arcAccumulator = new Map<
    string,
    {
      src: RegionalResourceCluster;
      dst: RegionalResourceCluster;
      edgeCount: number;
      protocols: Set<string>;
      hasSyncTraffic: boolean;
    }
  >();

  for (const edge of blueprint.edges) {
    if (!filteredNodeIds.has(edge.source) || !filteredNodeIds.has(edge.target)) continue;
    const srcCluster = clusterByNodeId.get(edge.source);
    const dstCluster = clusterByNodeId.get(edge.target);
    if (!srcCluster || !dstCluster) continue;
    if (srcCluster.regionCode.toLowerCase() === dstCluster.regionCode.toLowerCase()) continue;

    const pairKey = [
      srcCluster.regionCode.toLowerCase(),
      dstCluster.regionCode.toLowerCase(),
    ]
      .sort()
      .join('::');

    const existing = arcAccumulator.get(pairKey);
    if (existing) {
      existing.edgeCount += 1;
      existing.protocols.add(edge.protocol);
      if (edge.sync) existing.hasSyncTraffic = true;
    } else {
      arcAccumulator.set(pairKey, {
        src: srcCluster,
        dst: dstCluster,
        edgeCount: 1,
        protocols: new Set([edge.protocol]),
        hasSyncTraffic: edge.sync,
      });
    }
  }

  const crossRegionArcs: CrossRegionLinkArc[] = Array.from(arcAccumulator.entries()).map(
    ([pairKey, data]) => {
      const midX = (data.src.svgX + data.dst.svgX) / 2;
      const midY = (data.src.svgY + data.dst.svgY) / 2;
      const dx = data.dst.svgX - data.src.svgX;
      const dy = data.dst.svgY - data.src.svgY;
      const distance = Math.hypot(dx, dy);
      const lift = Math.min(72, Math.max(22, distance * 0.2));

      return {
        id: `arc-${pairKey}`,
        sourceRegion: data.src.regionCode,
        targetRegion: data.dst.regionCode,
        sourceX: data.src.svgX,
        sourceY: data.src.svgY,
        targetX: data.dst.svgX,
        targetY: data.dst.svgY,
        controlX: Number(midX.toFixed(1)),
        controlY: Number(Math.max(16, midY - lift).toFixed(1)),
        edgeCount: data.edgeCount,
        protocols: Array.from(data.protocols),
        hasSyncTraffic: data.hasSyncTraffic,
      };
    },
  );

  const continents = new Set(clusters.map((c) => c.continent));
  const multiProviderRegionCount = clusters.filter((c) => c.providers.length > 1).length;
  const totalMonthlyCostUsd = Number(
    clusters.reduce((acc, c) => acc + c.monthlyCostUsd, 0).toFixed(2),
  );
  const totalReplicas = clusters.reduce((acc, c) => acc + c.totalReplicas, 0);

  return {
    clusters,
    crossRegionArcs,
    totalDeployedNodes: filteredNodes.length,
    activeRegionCount: clusters.length,
    activeContinentCount: continents.size,
    multiProviderRegionCount,
    totalMonthlyCostUsd,
    totalReplicas,
  };
}
