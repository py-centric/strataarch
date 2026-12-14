import { ArchitectureBlueprint, ArchNode } from '../types/architecture';
import { sanitizeMetadataTags } from './nodeMetadata';

export type LifecycleSupportStatus = 'expired' | 'imminent' | 'approaching' | 'healthy';

export interface NodeLifecycleVisual {
  nodeId: string;
  nodeName: string;
  versionLabel: string;
  eolDateIso: string;
  monthsRemaining: number;
  /** Progress bar fill width (6..100%) scaled across a 36-month support window */
  durationBarPct: number;
  status: LifecycleSupportStatus;
  fillHex: string;
  barLabel: string;
  upgradeTargetLabel: string;
  upgradedEolDateIso: string;
}

export interface LifecycleTimelineReport {
  referenceDateIso: string;
  nodesById: Record<string, NodeLifecycleVisual>;
  expiredCount: number;
  imminentCount: number;
  approachingCount: number;
  healthyCount: number;
  soonestNode: NodeLifecycleVisual | null;
}

interface RuntimeLifecycleSpec {
  defaultVersionLabel: string;
  eolDateIso: string;
  upgradeTargetLabel: string;
  upgradedEolDateIso: string;
}

function resolveDefaultLifecycleSpec(node: ArchNode): RuntimeLifecycleSpec {
  const svc = node.serviceType.toLowerCase();
  const isStagingOrDev =
    node.environmentStage === 'staging' || node.environmentStage === 'development';

  // Managed Databases & Infrastructure Engines
  if (svc.includes('aurora')) {
    return {
      defaultVersionLabel: 'Aurora PG 15',
      eolDateIso: '2027-11-11',
      upgradeTargetLabel: 'Aurora PG 16 LTS',
      upgradedEolDateIso: '2029-11-14',
    };
  }
  if (svc.includes('patroni') || (svc.includes('postgres') && node.provider === 'on-prem')) {
    return {
      defaultVersionLabel: 'PostgreSQL 14',
      eolDateIso: '2026-11-12',
      upgradeTargetLabel: 'PostgreSQL 17 LTS',
      upgradedEolDateIso: '2029-11-08',
    };
  }
  if (svc.includes('opentelemetry')) {
    return {
      defaultVersionLabel: 'OTel v0.112',
      eolDateIso: '2027-04-15',
      upgradeTargetLabel: 'OTel Collector v1.18',
      upgradedEolDateIso: '2029-06-30',
    };
  }
  if (svc.includes('step functions')) {
    return {
      defaultVersionLabel: 'ASL JSONata v1',
      eolDateIso: '2029-12-31',
      upgradeTargetLabel: 'ASL v2 Managed',
      upgradedEolDateIso: '2030-12-31',
    };
  }
  if (svc.includes('front door') || svc.includes('load balancer') || svc.includes('api gateway')) {
    return {
      defaultVersionLabel: 'TLS 1.3 Edge v2',
      eolDateIso: '2029-06-30',
      upgradeTargetLabel: 'Edge WAF v3',
      upgradedEolDateIso: '2030-06-30',
    };
  }
  if (svc.includes('pub/sub') || svc.includes('eventbridge')) {
    return {
      defaultVersionLabel: 'Event Schema v1',
      eolDateIso: '2029-03-31',
      upgradeTargetLabel: 'CloudEvents v1.1',
      upgradedEolDateIso: '2030-06-30',
    };
  }
  if (svc.includes('cosmos') || svc.includes('spanner')) {
    return {
      defaultVersionLabel: 'Engine API 2025',
      eolDateIso: '2029-09-30',
      upgradeTargetLabel: 'Engine API 2027',
      upgradedEolDateIso: '2030-09-30',
    };
  }

  // Application Language Runtimes
  switch (node.runtime) {
    case 'python':
      return isStagingOrDev
        ? {
            defaultVersionLabel: 'Python 3.10',
            eolDateIso: '2026-10-04',
            upgradeTargetLabel: 'Python 3.13',
            upgradedEolDateIso: '2029-10-31',
          }
        : {
            defaultVersionLabel: 'Python 3.11',
            eolDateIso: '2027-10-24',
            upgradeTargetLabel: 'Python 3.13',
            upgradedEolDateIso: '2029-10-31',
          };
    case 'go':
      return {
        defaultVersionLabel: 'Go 1.22',
        eolDateIso: '2027-02-15',
        upgradeTargetLabel: 'Go 1.25',
        upgradedEolDateIso: '2029-02-15',
      };
    case 'rust':
      return {
        defaultVersionLabel: 'Rust 2021 · EKS 1.30',
        eolDateIso: '2028-07-23',
        upgradeTargetLabel: 'Rust 2024 · EKS 1.32',
        upgradedEolDateIso: '2029-11-30',
      };
    case 'typescript':
    case 'javascript':
      return {
        defaultVersionLabel: 'Node.js 20 LTS',
        eolDateIso: '2027-04-30',
        upgradeTargetLabel: 'Node.js 22 LTS',
        upgradedEolDateIso: '2029-04-30',
      };
    case 'java':
    case 'kotlin':
      return {
        defaultVersionLabel: 'Java 21 LTS',
        eolDateIso: '2029-09-30',
        upgradeTargetLabel: 'Java 25 LTS',
        upgradedEolDateIso: '2031-09-30',
      };
    case 'csharp':
      return {
        defaultVersionLabel: '.NET 8 LTS',
        eolDateIso: '2027-11-10',
        upgradeTargetLabel: '.NET 10 LTS',
        upgradedEolDateIso: '2029-11-14',
      };
    case 'cpp':
      return {
        defaultVersionLabel: 'C++20 · Debian 12',
        eolDateIso: '2028-06-10',
        upgradeTargetLabel: 'C++23 · Debian 13',
        upgradedEolDateIso: '2030-06-30',
      };
    default:
      return {
        defaultVersionLabel: 'Managed v2',
        eolDateIso: '2029-05-01',
        upgradeTargetLabel: 'Managed v3 LTS',
        upgradedEolDateIso: '2030-12-31',
      };
  }
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function computeMonthsDiff(fromIso: string, toIso: string): number {
  const fromMs = Date.parse(fromIso.includes('T') ? fromIso : `${fromIso}T00:00:00.000Z`);
  const toMs = Date.parse(toIso.includes('T') ? toIso : `${toIso}T00:00:00.000Z`);
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs)) return 24;
  const days = (toMs - fromMs) / (1000 * 60 * 60 * 24);
  return Number((days / 30.4375).toFixed(1));
}

/**
 * Evaluates expected End-of-Life (EOL) / deprecation dates for every cloud resource & runtime
 * in the blueprint and computes color-coded duration bars for the Canvas 2D Lifecycle Timeline.
 */
export function evaluateLifecycleTimeline(
  blueprint: ArchitectureBlueprint,
  referenceDateIso = '2026-12-05',
): LifecycleTimelineReport {
  const nodesById: Record<string, NodeLifecycleVisual> = {};
  let expiredCount = 0;
  let imminentCount = 0;
  let approachingCount = 0;
  let healthyCount = 0;
  let soonestNode: NodeLifecycleVisual | null = null;

  for (const node of blueprint.nodes) {
    const spec = resolveDefaultLifecycleSpec(node);
    const cleanTags = sanitizeMetadataTags(node.metadataTags);

    const customEol = cleanTags['eol_date'] || cleanTags['eol-date'] || cleanTags['deprecation_date'];
    const eolDateIso = customEol && ISO_DATE_RE.test(customEol) ? customEol : spec.eolDateIso;
    const versionLabel =
      cleanTags['runtime_version'] || cleanTags['engine_version'] || spec.defaultVersionLabel;

    const monthsRemaining = computeMonthsDiff(referenceDateIso, eolDateIso);

    let status: LifecycleSupportStatus = 'healthy';
    let fillHex = '#10b981';

    if (monthsRemaining <= 0) {
      status = 'expired';
      fillHex = '#ef4444';
      expiredCount += 1;
    } else if (monthsRemaining <= 6) {
      status = 'imminent';
      fillHex = '#f97316';
      imminentCount += 1;
    } else if (monthsRemaining <= 14) {
      status = 'approaching';
      fillHex = '#eab308';
      approachingCount += 1;
    } else {
      status = 'healthy';
      fillHex = '#10b981';
      healthyCount += 1;
    }

    // Map remaining months over a 36-month lifecycle horizon (min 8% so expired/imminent bar remains visible)
    const durationBarPct =
      monthsRemaining <= 0
        ? 100
        : Math.max(10, Math.min(100, Math.round((monthsRemaining / 36) * 100)));

    const shortYearMonth = eolDateIso.slice(0, 7);
    const remainingStr =
      monthsRemaining <= 0
        ? 'EOL PASSED'
        : `${Math.max(1, Math.round(monthsRemaining))}m left`;

    const barLabel = `${shortYearMonth} · ${remainingStr}`;

    const visual: NodeLifecycleVisual = {
      nodeId: node.id,
      nodeName: node.name,
      versionLabel,
      eolDateIso,
      monthsRemaining,
      durationBarPct,
      status,
      fillHex,
      barLabel,
      upgradeTargetLabel: spec.upgradeTargetLabel,
      upgradedEolDateIso: spec.upgradedEolDateIso,
    };

    nodesById[node.id] = visual;

    if (!soonestNode || visual.monthsRemaining < soonestNode.monthsRemaining) {
      soonestNode = visual;
    }
  }

  return {
    referenceDateIso,
    nodesById,
    expiredCount,
    imminentCount,
    approachingCount,
    healthyCount,
    soonestNode,
  };
}

/**
 * Upgrades a single node's runtime/engine metadata to the next LTS lifecycle window.
 */
export function upgradeNodeLifecycle(node: ArchNode): ArchNode {
  const spec = resolveDefaultLifecycleSpec(node);
  const existing = sanitizeMetadataTags(node.metadataTags);
  return {
    ...node,
    environmentStage: node.environmentStage === 'staging' ? 'production' : node.environmentStage,
    metadataTags: sanitizeMetadataTags({
      ...existing,
      runtime_version: spec.upgradeTargetLabel,
      eol_date: spec.upgradedEolDateIso,
    }),
  };
}

/**
 * Upgrades all expired, imminent, or approaching-EOL nodes in the blueprint to supported LTS targets.
 */
export function upgradeExpiringBlueprintLifecycles(
  blueprint: ArchitectureBlueprint,
  referenceDateIso = '2026-12-05',
): ArchitectureBlueprint {
  const report = evaluateLifecycleTimeline(blueprint, referenceDateIso);
  return {
    ...blueprint,
    nodes: blueprint.nodes.map((n) => {
      const vis = report.nodesById[n.id];
      if (!vis || vis.status === 'healthy') return n;
      return upgradeNodeLifecycle(n);
    }),
  };
}
