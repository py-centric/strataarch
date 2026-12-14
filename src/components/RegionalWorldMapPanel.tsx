import React, { useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
} from '../types/architecture';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { CloudResourceDiscoveryReport } from '../engine/cloudResourceDiscovery';
import { formatUsd } from '../engine/costCalculator';
import {
  buildRegionalWorldMapModel,
  projectLatLonToSvg,
  WORLD_MAP_HEIGHT,
  WORLD_MAP_WIDTH,
} from '../engine/regionalWorldMap';
import { ArrowUpRight, Globe2, RotateCcw, ZoomIn, ZoomOut } from 'lucide-react';

interface RegionalWorldMapPanelProps {
  blueprint: ArchitectureBlueprint;
  discoveryReport?: CloudResourceDiscoveryReport | null;
  onInspectInStudio: () => void;
}

const PROVIDER_COLOR_HEX: Record<DeploymentEnvironment, string> = {
  aws: '#f59e0b',
  azure: '#0ea5e9',
  gcp: '#10b981',
  'on-prem': '#94a3b8',
  hybrid: '#14b8a6',
};

const PROVIDER_TEXT_CLASS: Record<DeploymentEnvironment, string> = {
  aws: 'text-amber-600 dark:text-amber-400',
  azure: 'text-sky-600 dark:text-sky-400',
  gcp: 'text-emerald-600 dark:text-emerald-400',
  'on-prem': 'text-slate-600 dark:text-slate-300',
  hybrid: 'text-teal-600 dark:text-teal-400',
};

/**
 * Simplified, accurate continent silhouettes in equirectangular (lat, lon) vertex pairs
 * projected through projectLatLonToSvg so land masses align 1:1 with datacenter coordinates.
 */
const CONTINENT_POLYGONS: ReadonlyArray<{
  id: string;
  name: string;
  coords: ReadonlyArray<readonly [number, number]>;
}> = [
  {
    id: 'north-america',
    name: 'North America',
    coords: [
      [70, -165],
      [71, -135],
      [68, -105],
      [62, -78],
      [54, -56],
      [45, -62],
      [41, -70],
      [35, -75],
      [25, -80],
      [28, -90],
      [22, -97],
      [16, -92],
      [9, -79],
      [15, -96],
      [23, -109],
      [32, -117],
      [40, -124],
      [49, -125],
      [58, -137],
      [61, -151],
      [64, -166],
    ],
  },
  {
    id: 'greenland',
    name: 'Greenland',
    coords: [
      [76, -58],
      [76, -20],
      [69, -24],
      [60, -44],
      [65, -53],
    ],
  },
  {
    id: 'south-america',
    name: 'South America',
    coords: [
      [11, -75],
      [8, -61],
      [1, -50],
      [-6, -35],
      [-15, -39],
      [-23, -43],
      [-34, -53],
      [-46, -66],
      [-54, -69],
      [-50, -75],
      [-35, -72],
      [-18, -71],
      [-5, -81],
      [4, -77],
    ],
  },
  {
    id: 'europe',
    name: 'Europe',
    coords: [
      [70, 26],
      [66, 14],
      [60, 5],
      [55, 8],
      [53, 4],
      [49, -4],
      [43, -9],
      [36, -6],
      [38, 0],
      [42, 4],
      [44, 12],
      [38, 16],
      [40, 24],
      [42, 29],
      [46, 36],
      [55, 38],
      [64, 40],
      [69, 34],
    ],
  },
  {
    id: 'uk-ireland',
    name: 'British Isles',
    coords: [
      [58.5, -6],
      [57, -2],
      [51, 1.5],
      [50, -5.5],
      [53.5, -10],
      [56, -7.5],
    ],
  },
  {
    id: 'africa',
    name: 'Africa',
    coords: [
      [36, -6],
      [37, 10],
      [32, 22],
      [31, 32],
      [20, 38],
      [12, 51],
      [2, 45],
      [-12, 40],
      [-25, 34],
      [-34.5, 19],
      [-28, 15],
      [-15, 12],
      [-2, 9],
      [5, 2],
      [5, -8],
      [15, -17],
      [27, -13],
    ],
  },
  {
    id: 'asia',
    name: 'Asia',
    coords: [
      [69, 40],
      [72, 80],
      [71, 130],
      [65, 170],
      [54, 158],
      [45, 136],
      [36, 129],
      [31, 122],
      [22, 114],
      [12, 108],
      [2, 103],
      [14, 98],
      [21, 88],
      [8, 77],
      [20, 72],
      [25, 62],
      [14, 48],
      [28, 35],
      [37, 36],
      [42, 44],
      [54, 42],
    ],
  },
  {
    id: 'japan',
    name: 'Japan',
    coords: [
      [44, 142],
      [40, 141],
      [35, 140],
      [32, 131],
      [35, 135],
      [41, 139],
    ],
  },
  {
    id: 'indonesia-maritime',
    name: 'Maritime SE Asia',
    coords: [
      [5, 96],
      [1, 105],
      [-6, 107],
      [-8, 118],
      [-5, 128],
      [1, 120],
      [4, 114],
    ],
  },
  {
    id: 'australia',
    name: 'Australia',
    coords: [
      [-12, 131],
      [-15, 145],
      [-26, 153],
      [-38, 147],
      [-35, 136],
      [-34, 115],
      [-22, 114],
      [-15, 124],
    ],
  },
];

function buildContinentPath(coords: ReadonlyArray<readonly [number, number]>): string {
  return (
    coords
      .map(([lat, lon], idx) => {
        const { svgX, svgY } = projectLatLonToSvg(lat, lon);
        return `${idx === 0 ? 'M' : 'L'} ${svgX} ${svgY}`;
      })
      .join(' ') + ' Z'
  );
}

export const RegionalWorldMapPanel: React.FC<RegionalWorldMapPanelProps> = ({
  blueprint,
  discoveryReport,
  onInspectInStudio,
}) => {
  const [providerFilter, setProviderFilter] = useState<'all' | DeploymentEnvironment>('all');
  const [selectedRegionCode, setSelectedRegionCode] = useState<string | null>(null);
  const [zoomLevel, setZoomLevel] = useState<number>(1);

  const mapModel = useMemo(
    () => buildRegionalWorldMapModel(blueprint, discoveryReport, providerFilter),
    [blueprint, discoveryReport, providerFilter],
  );

  const activeSelectedCluster = useMemo(() => {
    if (mapModel.clusters.length === 0) return null;
    if (selectedRegionCode) {
      const match = mapModel.clusters.find(
        (c) => c.regionCode.toLowerCase() === selectedRegionCode.toLowerCase(),
      );
      if (match) return match;
    }
    return mapModel.clusters[0];
  }, [mapModel.clusters, selectedRegionCode]);

  const continentPaths = useMemo(
    () =>
      CONTINENT_POLYGONS.map((poly) => ({
        id: poly.id,
        name: poly.name,
        d: buildContinentPath(poly.coords),
      })),
    [],
  );

  // Compute viewBox zoom centered toward active selected cluster or world center
  const viewBox = useMemo(() => {
    if (zoomLevel <= 1.01) {
      return `0 0 ${WORLD_MAP_WIDTH} ${WORLD_MAP_HEIGHT}`;
    }
    const vw = WORLD_MAP_WIDTH / zoomLevel;
    const vh = WORLD_MAP_HEIGHT / zoomLevel;
    const cx = activeSelectedCluster ? activeSelectedCluster.svgX : WORLD_MAP_WIDTH / 2;
    const cy = activeSelectedCluster ? activeSelectedCluster.svgY : WORLD_MAP_HEIGHT / 2;
    const minX = Math.max(0, Math.min(WORLD_MAP_WIDTH - vw, cx - vw / 2));
    const minY = Math.max(0, Math.min(WORLD_MAP_HEIGHT - vh, cy - vh / 2));
    return `${minX.toFixed(1)} ${minY.toFixed(1)} ${vw.toFixed(1)} ${vh.toFixed(1)}`;
  }, [zoomLevel, activeSelectedCluster]);

  const graticuleLatitudes = [60, 30, 0, -30];
  const graticuleLongitudes = [-120, -60, 0, 60, 120];

  return (
    <section
      aria-label="Regional Map View"
      data-testid="cloud-regional-map-view"
      data-active-regions={mapModel.activeRegionCount}
      className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
    >
      {/* Top Toolbar */}
      <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap xl:flex-nowrap items-center justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Globe2 className="w-4 h-4 text-sky-600 dark:text-sky-400 shrink-0" />
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Regional Map View · Global Cloud &amp; Sovereign Deployment Clusters
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 font-mono tabular-nums">
            {mapModel.activeRegionCount} active region
            {mapModel.activeRegionCount === 1 ? '' : 's'} across {mapModel.activeContinentCount}{' '}
            geographic zone{mapModel.activeContinentCount === 1 ? '' : 's'} ·{' '}
            {mapModel.totalDeployedNodes} nodes ({mapModel.totalReplicas} replicas) ·{' '}
            {formatUsd(mapModel.totalMonthlyCostUsd)}/mo
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {/* Provider Filter */}
          <div
            role="group"
            aria-label="Filter Regional Map by Provider"
            className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
          >
            {(
              [
                { id: 'all', label: 'All' },
                { id: 'aws', label: 'AWS' },
                { id: 'azure', label: 'Azure' },
                { id: 'gcp', label: 'GCP' },
                { id: 'on-prem', label: 'On-Prem' },
                { id: 'hybrid', label: 'Hybrid' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                data-testid={`regional-map-filter-${opt.id}`}
                aria-pressed={providerFilter === opt.id}
                onClick={() => setProviderFilter(opt.id)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  providerFilter === opt.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* Map Zoom Controls */}
          <div className="inline-flex items-center gap-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 p-0.5">
            <button
              type="button"
              aria-label="Zoom in regional map"
              onClick={() => setZoomLevel((z) => Math.min(2.2, Number((z + 0.35).toFixed(2))))}
              className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Zoom out regional map"
              onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.35).toFixed(2))))}
              className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              aria-label="Reset regional map view"
              onClick={() => {
                setZoomLevel(1);
                setProviderFilter('all');
              }}
              className="p-1.5 rounded text-slate-700 dark:text-slate-200 hover:bg-white dark:hover:bg-slate-700 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* Main Split: World Map Canvas (Left 8 cols) + Active Cluster Inspector (Right 4 cols) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-slate-200 dark:divide-slate-800">
        {/* Geographic World Map SVG */}
        <div className="xl:col-span-8 bg-slate-950 relative flex flex-col justify-between">
          <svg
            data-testid="regional-world-map-svg"
            viewBox={viewBox}
            className="w-full h-[340px] sm:h-[380px] block select-none"
            role="img"
            aria-label={`Geographic world map displaying ${mapModel.activeRegionCount} active deployment region clusters`}
          >
            <defs>
              <radialGradient id="oceanGlow" cx="50%" cy="45%" r="65%">
                <stop offset="0%" stopColor="#0f172a" />
                <stop offset="100%" stopColor="#020617" />
              </radialGradient>
            </defs>

            {/* Ocean Field */}
            <rect x={0} y={0} width={WORLD_MAP_WIDTH} height={WORLD_MAP_HEIGHT} fill="url(#oceanGlow)" />

            {/* Latitude & Longitude Graticules */}
            {graticuleLatitudes.map((lat) => {
              const { svgY } = projectLatLonToSvg(lat, 0);
              return (
                <g key={`lat-${lat}`}>
                  <line
                    x1={0}
                    y1={svgY}
                    x2={WORLD_MAP_WIDTH}
                    y2={svgY}
                    stroke="#1e293b"
                    strokeWidth={0.8}
                    strokeDasharray={lat === 0 ? 'none' : '4 4'}
                  />
                  <text
                    x={10}
                    y={svgY - 4}
                    fill="#475569"
                    fontSize={9}
                    fontFamily="monospace"
                  >
                    {lat === 0 ? '0° EQ' : `${lat > 0 ? `+${lat}` : lat}°`}
                  </text>
                </g>
              );
            })}

            {graticuleLongitudes.map((lon) => {
              const { svgX } = projectLatLonToSvg(0, lon);
              return (
                <line
                  key={`lon-${lon}`}
                  x1={svgX}
                  y1={0}
                  x2={svgX}
                  y2={WORLD_MAP_HEIGHT}
                  stroke="#1e293b"
                  strokeWidth={0.7}
                  strokeDasharray="4 4"
                />
              );
            })}

            {/* Continent Land Masses */}
            {continentPaths.map((continent) => (
              <path
                key={continent.id}
                d={continent.d}
                fill="#1e293b"
                stroke="#334155"
                strokeWidth={1.1}
                strokeLinejoin="round"
              />
            ))}

            {/* Cross-Region Topology Arcs */}
            {mapModel.crossRegionArcs.map((arc) => (
              <g key={arc.id}>
                <path
                  d={`M ${arc.sourceX} ${arc.sourceY} Q ${arc.controlX} ${arc.controlY} ${arc.targetX} ${arc.targetY}`}
                  fill="none"
                  stroke={arc.hasSyncTraffic ? '#38bdf8' : '#2dd4bf'}
                  strokeOpacity={0.62}
                  strokeWidth={Math.min(2.8, 1.2 + arc.edgeCount * 0.35)}
                  strokeDasharray={arc.hasSyncTraffic ? 'none' : '5 4'}
                />
              </g>
            ))}

            {/* Active Cloud Region Cluster Markers */}
            {mapModel.clusters.map((cluster, idx) => {
              const isSelected =
                activeSelectedCluster?.regionCode.toLowerCase() ===
                cluster.regionCode.toLowerCase();
              const markerColor = PROVIDER_COLOR_HEX[cluster.dominantProvider] ?? '#38bdf8';
              const coreRadius = Math.min(13, 6.5 + cluster.nodeCount * 1.4);
              const haloRadius = coreRadius + (isSelected ? 8 : 5);
              // Offset callout label vertically on dense neighboring European/US clusters to avoid label collision
              const labelAbove = idx % 2 === 0;
              const labelY = labelAbove ? cluster.svgY - haloRadius - 7 : cluster.svgY + haloRadius + 13;

              return (
                <g
                  key={cluster.regionCode}
                  role="button"
                  tabIndex={0}
                  aria-label={`Select region ${cluster.regionCode} (${cluster.cityLabel}), ${cluster.nodeCount} nodes, ${cluster.totalReplicas} replicas`}
                  data-testid={`regional-map-cluster-${cluster.regionCode}`}
                  onClick={() => setSelectedRegionCode(cluster.regionCode)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      setSelectedRegionCode(cluster.regionCode);
                    }
                  }}
                  className="cursor-pointer focus:outline-none"
                >
                  {/* Outer Halo */}
                  <circle
                    cx={cluster.svgX}
                    cy={cluster.svgY}
                    r={haloRadius}
                    fill={markerColor}
                    fillOpacity={isSelected ? 0.28 : 0.14}
                    stroke={isSelected ? '#f8fafc' : markerColor}
                    strokeOpacity={isSelected ? 0.95 : 0.55}
                    strokeWidth={isSelected ? 1.6 : 1}
                  />

                  {/* Active Core Circle */}
                  <circle
                    cx={cluster.svgX}
                    cy={cluster.svgY}
                    r={coreRadius}
                    fill={markerColor}
                    stroke="#020617"
                    strokeWidth={1.5}
                  />

                  {/* Node Count Inside Pin */}
                  <text
                    x={cluster.svgX}
                    y={cluster.svgY + 3.5}
                    textAnchor="middle"
                    fill="#020617"
                    fontSize={9.5}
                    fontWeight="700"
                    fontFamily="monospace"
                  >
                    {cluster.nodeCount}
                  </text>

                  {/* Crisp Region Callout Tag */}
                  <g>
                    <rect
                      x={cluster.svgX - 48}
                      y={labelY - 10}
                      width={96}
                      height={14}
                      rx={3}
                      fill="#0f172a"
                      fillOpacity={0.9}
                      stroke={isSelected ? '#38bdf8' : '#334155'}
                      strokeWidth={0.9}
                    />
                    <text
                      x={cluster.svgX}
                      y={labelY}
                      textAnchor="middle"
                      fill="#f1f5f9"
                      fontSize={9}
                      fontFamily="monospace"
                    >
                      {cluster.regionCode.slice(0, 14)}
                    </text>
                  </g>
                </g>
              );
            })}
          </svg>

          {/* Bottom Map Legend Bar */}
          <div className="px-4 py-2.5 border-t border-slate-800 bg-slate-900/95 flex flex-wrap items-center justify-between gap-3 text-[11px] font-mono text-slate-300">
            <div className="flex flex-wrap items-center gap-3">
              {(
                [
                  { id: 'aws', label: 'AWS' },
                  { id: 'azure', label: 'Azure' },
                  { id: 'gcp', label: 'GCP' },
                  { id: 'on-prem', label: 'On-Prem' },
                  { id: 'hybrid', label: 'Hybrid Edge' },
                ] as const
              ).map((item) => (
                <span key={item.id} className="inline-flex items-center gap-1.5">
                  <span
                    className="w-2.5 h-2.5 rounded-full inline-block"
                    style={{ backgroundColor: PROVIDER_COLOR_HEX[item.id] }}
                    aria-hidden="true"
                  />
                  <span>{item.label}</span>
                </span>
              ))}
            </div>

            <div className="text-slate-400 tabular-nums">
              {mapModel.crossRegionArcs.length} cross-region link
              {mapModel.crossRegionArcs.length === 1 ? '' : 's'} · Click any cluster pin to inspect
            </div>
          </div>
        </div>

        {/* Selected Region Cluster Inspector */}
        <div
          data-testid="regional-map-cluster-inspector"
          className="xl:col-span-4 flex flex-col justify-between bg-white dark:bg-slate-900"
        >
          {activeSelectedCluster ? (
            <div className="divide-y divide-slate-200 dark:divide-slate-800 flex-1 flex flex-col">
              {/* Selected Cluster Summary */}
              <div className="p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                      {activeSelectedCluster.regionCode}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {activeSelectedCluster.cityLabel} · {activeSelectedCluster.continent}
                    </div>
                  </div>
                  <span className="font-mono tabular-nums text-xs font-semibold text-slate-900 dark:text-slate-100">
                    {formatUsd(activeSelectedCluster.monthlyCostUsd)}/mo
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400">
                  <span>{activeSelectedCluster.nodeCount} nodes</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeSelectedCluster.totalReplicas} replicas</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeSelectedCluster.totalCpuCores} vCPU</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeSelectedCluster.totalMemoryGb} GB RAM</span>
                </div>

                {activeSelectedCluster.unmappedDiscoveryCount > 0 && (
                  <div className="text-[11px] font-mono text-amber-700 dark:text-amber-400">
                    +{activeSelectedCluster.unmappedDiscoveryCount} unmapped cloud resource
                    {activeSelectedCluster.unmappedDiscoveryCount === 1 ? '' : 's'} detected in scan
                  </div>
                )}
              </div>

              {/* Region Selector Strip */}
              <div className="px-4 py-2.5 bg-slate-50/70 dark:bg-slate-950/50 flex flex-wrap gap-1.5">
                {mapModel.clusters.map((c) => {
                  const active =
                    c.regionCode.toLowerCase() === activeSelectedCluster.regionCode.toLowerCase();
                  return (
                    <button
                      key={c.regionCode}
                      type="button"
                      aria-pressed={active}
                      data-testid={`regional-inspector-tab-${c.regionCode}`}
                      onClick={() => setSelectedRegionCode(c.regionCode)}
                      className={`px-2 py-1 rounded text-[11px] font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
                        active
                          ? 'bg-sky-600 text-white font-semibold'
                          : 'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:border-sky-500'
                      }`}
                    >
                      {c.regionCode} ({c.nodeCount})
                    </button>
                  );
                })}
              </div>

              {/* Deployed Nodes List in Selected Region */}
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70 overflow-y-auto max-h-[220px] flex-1">
                {activeSelectedCluster.nodes.map((node) => {
                  const prov = PROVIDER_META[node.provider];
                  const nodeCost = node.replicas * node.monthlyCostPerReplica;
                  return (
                    <div
                      key={node.id}
                      data-testid={`regional-cluster-node-${node.id}`}
                      className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs hover:bg-slate-50 dark:hover:bg-slate-800/40"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-slate-900 dark:text-slate-100 truncate">
                          {node.name}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                          <span className={`font-semibold ${PROVIDER_TEXT_CLASS[node.provider]}`}>
                            {prov.shortLabel}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span>{node.serviceType}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{node.replicas}x</span>
                        </div>
                      </div>
                      <div className="font-mono tabular-nums text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0">
                        {formatUsd(nodeCost)}/mo
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Footer Action */}
              <div className="p-3 bg-slate-50/60 dark:bg-slate-950/40 flex items-center justify-between gap-2">
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  Lat {activeSelectedCluster.lat.toFixed(1)}° · Lon {activeSelectedCluster.lon.toFixed(1)}°
                </span>
                <button
                  type="button"
                  onClick={onInspectInStudio}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <span>Inspect in Studio</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ) : (
            <div className="p-6 text-center text-xs text-slate-500 dark:text-slate-400 my-auto space-y-2">
              <div>No deployed nodes match the selected provider filter.</div>
              <button
                type="button"
                onClick={() => setProviderFilter('all')}
                className="px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                Show All Providers
              </button>
            </div>
          )}
        </div>
      </div>
    </section>
  );
};
