import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentTimelineEvent,
  DeploymentTimelineReport,
  NodeTimelineSpan,
  TimelineMilestonePoint,
} from '../types/architecture';

const BASELINE_EPOCH_MS = Date.parse('2026-10-01T08:00:00.000Z');
const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

function deterministicHash(str: string): number {
  let hash = 2166136261;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash >>> 0);
}

/**
 * Resolves guaranteed valid `created_at` and `last_updated` ISO timestamps and epoch milliseconds
 * for any `ArchNode`, falling back to a deterministic staggered baseline when external/scanned nodes omit them.
 */
export function resolveNodeTimestamps(
  node: ArchNode,
  fallbackIndex = 0,
): {
  createdAtIso: string;
  createdAtMs: number;
  lastUpdatedIso: string;
  lastUpdatedMs: number;
} {
  const hash = deterministicHash(`${node.id}:${node.name}`);
  const tierLeadDays = node.tier === 0 ? 1 : node.tier === 3 ? 3 : node.tier === 2 ? 7 : 12;
  const fallbackCreatedMs =
    BASELINE_EPOCH_MS +
    tierLeadDays * DAY_MS +
    fallbackIndex * 18 * HOUR_MS +
    (hash % 11) * HOUR_MS;

  const parsedCreated = node.created_at ? Date.parse(node.created_at) : Number.NaN;
  const createdAtMs = Number.isFinite(parsedCreated) ? parsedCreated : fallbackCreatedMs;

  const parsedUpdated = node.last_updated ? Date.parse(node.last_updated) : Number.NaN;
  const fallbackUpdatedMs =
    node.last_updated === undefined && node.created_at !== undefined
      ? createdAtMs
      : createdAtMs + ((hash % 3 === 0 ? 0 : ((hash % 14) + 2) * DAY_MS));

  const rawUpdatedMs = Number.isFinite(parsedUpdated) ? parsedUpdated : fallbackUpdatedMs;
  const lastUpdatedMs = Math.max(createdAtMs, rawUpdatedMs);

  return {
    createdAtIso: new Date(createdAtMs).toISOString(),
    createdAtMs,
    lastUpdatedIso: new Date(lastUpdatedMs).toISOString(),
    lastUpdatedMs,
  };
}

/**
 * Checks whether two node versions differ in infrastructure or software configuration
 * (ignoring 2D canvas `x`/`y` layout coordinates so pure diagram alignment doesn't pollute deployment timestamps).
 */
export function hasNodeInfrastructureChanged(prev: ArchNode, next: ArchNode): boolean {
  if (
    prev.name !== next.name ||
    prev.provider !== next.provider ||
    prev.category !== next.category ||
    prev.serviceType !== next.serviceType ||
    prev.runtime !== next.runtime ||
    prev.region !== next.region ||
    prev.replicas !== next.replicas ||
    prev.cpuCores !== next.cpuCores ||
    prev.memoryGb !== next.memoryGb ||
    prev.baseLatencyMs !== next.baseLatencyMs ||
    prev.maxRpsPerReplica !== next.maxRpsPerReplica ||
    prev.monthlyCostPerReplica !== next.monthlyCostPerReplica ||
    prev.tier !== next.tier ||
    (prev.environmentStage ?? 'production') !== (next.environmentStage ?? 'production')
  ) {
    return true;
  }

  if (prev.libraries.length !== next.libraries.length) {
    return true;
  }
  for (let i = 0; i < prev.libraries.length; i++) {
    if (prev.libraries[i] !== next.libraries[i]) {
      return true;
    }
  }
  return false;
}

/**
 * Automatically stamps `created_at` and `last_updated` across blueprint transitions:
 * - Newly added nodes without explicit timestamps receive `created_at = now` and `last_updated = now`.
 * - Existing nodes whose infrastructure configuration changed receive `last_updated = now` while preserving `created_at`.
 * - Unmodified existing nodes (or pure 2D x/y drags) retain both `created_at` and `last_updated`.
 */
export function stampBlueprintNodeTimestamps(
  prevBlueprint: ArchitectureBlueprint,
  nextBlueprint: ArchitectureBlueprint,
  nowIso?: string,
): ArchitectureBlueprint {
  // If switching to an entirely different template/blueprint ID, ensure every node has resolved timestamps without overwriting seeded history
  if (prevBlueprint.id !== nextBlueprint.id) {
    return {
      ...nextBlueprint,
      nodes: nextBlueprint.nodes.map((node, idx) => {
        if (node.created_at && node.last_updated) return node;
        const resolved = resolveNodeTimestamps(node, idx);
        return {
          ...node,
          created_at: resolved.createdAtIso,
          last_updated: resolved.lastUpdatedIso,
        };
      }),
    };
  }

  const prevMap = new Map<string, ArchNode>();
  let maxExistingMs = 0;
  prevBlueprint.nodes.forEach((n, idx) => {
    prevMap.set(n.id, n);
    const ts = resolveNodeTimestamps(n, idx);
    if (ts.lastUpdatedMs > maxExistingMs) {
      maxExistingMs = ts.lastUpdatedMs;
    }
  });

  const rawNowMs = nowIso ? Date.parse(nowIso) : Date.now();
  const safeNowMs = nowIso
    ? rawNowMs
    : Math.max(rawNowMs, maxExistingMs > 0 ? maxExistingMs + 1000 : rawNowMs);
  const stampIso = new Date(safeNowMs).toISOString();

  const updatedNodes = nextBlueprint.nodes.map((nextNode, idx) => {
    const prevNode = prevMap.get(nextNode.id);
    if (!prevNode) {
      const createdIso = nextNode.created_at ?? stampIso;
      const updatedIso = nextNode.last_updated ?? createdIso;
      return {
        ...nextNode,
        created_at: createdIso,
        last_updated: updatedIso,
      };
    }

    const prevResolved = resolveNodeTimestamps(prevNode, idx);
    if (hasNodeInfrastructureChanged(prevNode, nextNode)) {
      const nextUpdatedMs = Math.max(safeNowMs, prevResolved.createdAtMs);
      return {
        ...nextNode,
        created_at: prevResolved.createdAtIso,
        last_updated: new Date(nextUpdatedMs).toISOString(),
      };
    }

    return {
      ...nextNode,
      created_at: nextNode.created_at ?? prevResolved.createdAtIso,
      last_updated: nextNode.last_updated ?? prevResolved.lastUpdatedIso,
    };
  });

  return {
    ...nextBlueprint,
    nodes: updatedNodes,
  };
}

/**
 * Evaluates the chronological Deployment Timeline across all blueprint nodes,
 * supporting interactive time-scrubbing via `cutoffTimestampMs`.
 */
export function evaluateDeploymentTimeline(
  blueprint: ArchitectureBlueprint,
  cutoffTimestampMs?: number,
): DeploymentTimelineReport {
  if (blueprint.nodes.length === 0) {
    const fallbackNow = Date.parse('2026-12-05T00:00:00.000Z');
    const iso = new Date(fallbackNow).toISOString();
    return {
      minTimestampMs: fallbackNow,
      maxTimestampMs: fallbackNow,
      cutoffTimestampMs: fallbackNow,
      cutoffTimestampIso: iso,
      spanDurationMs: 0,
      totalProvisionedAtCutoff: 0,
      totalUpdatedAtCutoff: 0,
      pendingFutureNodesCount: 0,
      activeReplicasAtCutoff: 0,
      monthlyCostAtCutoffUsd: 0,
      events: [],
      eventsUpToCutoff: [],
      nodeSpans: [],
      milestones: [],
    };
  }

  const resolvedNodes = blueprint.nodes.map((node, idx) => ({
    node,
    ts: resolveNodeTimestamps(node, idx),
    monthlyCostUsd: Number((node.replicas * node.monthlyCostPerReplica).toFixed(2)),
  }));

  let minTimestampMs = Number.POSITIVE_INFINITY;
  let maxTimestampMs = Number.NEGATIVE_INFINITY;

  for (const item of resolvedNodes) {
    if (item.ts.createdAtMs < minTimestampMs) minTimestampMs = item.ts.createdAtMs;
    if (item.ts.lastUpdatedMs > maxTimestampMs) maxTimestampMs = item.ts.lastUpdatedMs;
  }

  const spanDurationMs = Math.max(0, maxTimestampMs - minTimestampMs);
  const effectiveCutoffMs =
    cutoffTimestampMs === undefined
      ? maxTimestampMs
      : Math.min(maxTimestampMs, Math.max(minTimestampMs, cutoffTimestampMs));

  const events: DeploymentTimelineEvent[] = [];

  for (const { node, ts, monthlyCostUsd } of resolvedNodes) {
    events.push({
      id: `evt-created-${node.id}`,
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      category: node.category,
      serviceType: node.serviceType,
      region: node.region,
      tier: node.tier,
      replicas: node.replicas,
      monthlyCostUsd,
      kind: 'created',
      timestampIso: ts.createdAtIso,
      timestampMs: ts.createdAtMs,
      createdAtIso: ts.createdAtIso,
      lastUpdatedIso: ts.lastUpdatedIso,
      summary: `Provisioned ${node.serviceType} (${node.replicas} replica${node.replicas === 1 ? '' : 's'}) in ${node.region}`,
    });

    if (ts.lastUpdatedMs > ts.createdAtMs) {
      events.push({
        id: `evt-updated-${node.id}`,
        nodeId: node.id,
        nodeName: node.name,
        provider: node.provider,
        category: node.category,
        serviceType: node.serviceType,
        region: node.region,
        tier: node.tier,
        replicas: node.replicas,
        monthlyCostUsd,
        kind: 'updated',
        timestampIso: ts.lastUpdatedIso,
        timestampMs: ts.lastUpdatedMs,
        createdAtIso: ts.createdAtIso,
        lastUpdatedIso: ts.lastUpdatedIso,
        summary: `Updated configuration · ${node.replicas} replica${node.replicas === 1 ? '' : 's'} · Tier ${node.tier} · ${node.region}`,
      });
    }
  }

  // Sort chronologically ascending for milestone calculation, then expose newest-first or ascending cleanly
  const chronologicalEvents = [...events].sort((a, b) =>
    a.timestampMs !== b.timestampMs
      ? a.timestampMs - b.timestampMs
      : a.kind === 'created' && b.kind === 'updated'
        ? -1
        : 1,
  );

  const safeDivisor = spanDurationMs > 0 ? spanDurationMs : 1;

  const nodeSpans: NodeTimelineSpan[] = resolvedNodes
    .map(({ node, ts, monthlyCostUsd }) => {
      const wasUpdatedAfterCreation = ts.lastUpdatedMs > ts.createdAtMs;
      const isProvisionedAtCutoff = ts.createdAtMs <= effectiveCutoffMs;
      const isUpdatedAtCutoff = wasUpdatedAfterCreation && ts.lastUpdatedMs <= effectiveCutoffMs;

      return {
        nodeId: node.id,
        nodeName: node.name,
        provider: node.provider,
        category: node.category,
        serviceType: node.serviceType,
        region: node.region,
        tier: node.tier,
        replicas: node.replicas,
        monthlyCostUsd,
        createdAtIso: ts.createdAtIso,
        createdAtMs: ts.createdAtMs,
        lastUpdatedIso: ts.lastUpdatedIso,
        lastUpdatedMs: ts.lastUpdatedMs,
        wasUpdatedAfterCreation,
        createdOffsetPct:
          spanDurationMs === 0 ? 0 : ((ts.createdAtMs - minTimestampMs) / safeDivisor) * 100,
        updatedOffsetPct:
          spanDurationMs === 0 ? 100 : ((ts.lastUpdatedMs - minTimestampMs) / safeDivisor) * 100,
        isProvisionedAtCutoff,
        isUpdatedAtCutoff,
      };
    })
    .sort((a, b) => a.createdAtMs - b.createdAtMs || a.tier - b.tier);

  // Build unique timestamp milestones for cumulative infrastructure growth curve
  const uniqueTimestamps = Array.from(
    new Set(chronologicalEvents.map((e) => e.timestampMs)),
  ).sort((a, b) => a - b);

  const milestones: TimelineMilestonePoint[] = uniqueTimestamps.map((tMs) => {
    let activeNodeCount = 0;
    let activeReplicas = 0;
    let cumulativeMonthlyCostUsd = 0;

    for (const item of resolvedNodes) {
      if (item.ts.createdAtMs <= tMs) {
        activeNodeCount += 1;
        activeReplicas += item.node.replicas;
        cumulativeMonthlyCostUsd += item.monthlyCostUsd;
      }
    }

    const eventCountAtPoint = chronologicalEvents.filter((e) => e.timestampMs === tMs).length;

    return {
      timestampMs: tMs,
      timestampIso: new Date(tMs).toISOString(),
      activeNodeCount,
      activeReplicas,
      cumulativeMonthlyCostUsd: Number(cumulativeMonthlyCostUsd.toFixed(2)),
      eventCountAtPoint,
    };
  });

  let totalProvisionedAtCutoff = 0;
  let totalUpdatedAtCutoff = 0;
  let activeReplicasAtCutoff = 0;
  let monthlyCostAtCutoffUsd = 0;

  for (const span of nodeSpans) {
    if (span.isProvisionedAtCutoff) {
      totalProvisionedAtCutoff += 1;
      activeReplicasAtCutoff += span.replicas;
      monthlyCostAtCutoffUsd += span.monthlyCostUsd;
    }
    if (span.isUpdatedAtCutoff) {
      totalUpdatedAtCutoff += 1;
    }
  }

  const eventsUpToCutoff = chronologicalEvents.filter((e) => e.timestampMs <= effectiveCutoffMs);

  return {
    minTimestampMs,
    maxTimestampMs,
    cutoffTimestampMs: effectiveCutoffMs,
    cutoffTimestampIso: new Date(effectiveCutoffMs).toISOString(),
    spanDurationMs,
    totalProvisionedAtCutoff,
    totalUpdatedAtCutoff,
    pendingFutureNodesCount: blueprint.nodes.length - totalProvisionedAtCutoff,
    activeReplicasAtCutoff,
    monthlyCostAtCutoffUsd: Number(monthlyCostAtCutoffUsd.toFixed(2)),
    events: chronologicalEvents,
    eventsUpToCutoff,
    nodeSpans,
    milestones,
  };
}

export function formatTimelineTimestamp(iso: string): string {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return iso;
  const d = new Date(ms);
  const yyyy = d.getUTCFullYear();
  const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(d.getUTCDate()).padStart(2, '0');
  const hh = String(d.getUTCHours()).padStart(2, '0');
  const min = String(d.getUTCMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd} ${hh}:${min} UTC`;
}

export function formatShortTimelineDate(ms: number): string {
  const d = new Date(ms);
  const months = [
    'Jan',
    'Feb',
    'Mar',
    'Apr',
    'May',
    'Jun',
    'Jul',
    'Aug',
    'Sep',
    'Oct',
    'Nov',
    'Dec',
  ];
  return `${months[d.getUTCMonth()]} ${String(d.getUTCDate()).padStart(2, '0')}`;
}
