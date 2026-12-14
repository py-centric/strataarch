import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  NodeTelemetryMetrics,
  OptimizationSuggestion,
  PerformanceReport,
  TraceSpan,
} from '../types/architecture';

export interface EdgeFaultInjection {
  edgeId: string;
  addedLatencyMs: number;
  packetLossPct: number;
}

export type EdgeFaultMap = Record<string, EdgeFaultInjection>;

export interface EdgeFaultPhysics {
  addedLatencyMs: number;
  packetLossPct: number;
  retryLoadMultiplier: number;
  retransmitTailP99Ms: number;
  effectiveP99LatencyMs: number;
  effectiveP95LatencyMs: number;
  residualDropErrorPct: number;
  hasFault: boolean;
}

export function computeEdgeFaultPhysics(
  edge: ArchEdge,
  fault?: EdgeFaultInjection,
): EdgeFaultPhysics {
  const addedLatencyMs = fault
    ? Math.max(0, Math.min(500, Number(fault.addedLatencyMs) || 0))
    : 0;
  const packetLossPct = fault
    ? Math.max(0, Math.min(45, Number(fault.packetLossPct) || 0))
    : 0;
  const hasFault = addedLatencyMs > 0 || packetLossPct > 0;

  if (!hasFault) {
    return {
      addedLatencyMs: 0,
      packetLossPct: 0,
      retryLoadMultiplier: 1,
      retransmitTailP99Ms: 0,
      effectiveP99LatencyMs: edge.latencyOverheadMs,
      effectiveP95LatencyMs: edge.latencyOverheadMs,
      residualDropErrorPct: 0,
      hasFault: false,
    };
  }

  const lossProb = packetLossPct / 100;
  const retryLoadMultiplier =
    lossProb > 0
      ? Number(
          (
            1 +
            (edge.sync
              ? (lossProb * 1.45) / Math.max(0.35, 1 - lossProb)
              : lossProb * 0.85)
          ).toFixed(3),
        )
      : 1;

  const basePlusInjected = edge.latencyOverheadMs + addedLatencyMs;
  const retransmitTailP99Ms =
    lossProb > 0
      ? Number(
          (
            (basePlusInjected + 18) *
            (1.5 + lossProb * 8.5) *
            Math.min(1, lossProb * 9)
          ).toFixed(1),
        )
      : 0;

  const effectiveP99LatencyMs = Number((basePlusInjected + retransmitTailP99Ms).toFixed(1));
  const effectiveP95LatencyMs = Number(
    (basePlusInjected + retransmitTailP99Ms * 0.55).toFixed(1),
  );
  const residualDropErrorPct =
    lossProb > 0
      ? Number(Math.min(28, packetLossPct * (edge.sync ? 0.48 : 0.22)).toFixed(2))
      : 0;

  return {
    addedLatencyMs,
    packetLossPct,
    retryLoadMultiplier,
    retransmitTailP99Ms,
    effectiveP99LatencyMs,
    effectiveP95LatencyMs,
    residualDropErrorPct,
    hasFault: true,
  };
}

export function evaluatePerformance(
  blueprint: ArchitectureBlueprint,
  targetRps: number,
  edgeFaults?: EdgeFaultMap,
): PerformanceReport {
  const safeRps = Math.max(50, Math.min(50000, targetRps));
  const nodes = blueprint.nodes;
  const edges = blueprint.edges;

  const incomingEdgesByTarget = new Map<string, ArchEdge[]>();
  const outgoingEdgesBySource = new Map<string, ArchEdge[]>();
  const edgePhysicsById = new Map<string, EdgeFaultPhysics>();
  for (const n of nodes) {
    incomingEdgesByTarget.set(n.id, []);
    outgoingEdgesBySource.set(n.id, []);
  }
  for (const e of edges) {
    incomingEdgesByTarget.get(e.target)?.push(e);
    outgoingEdgesBySource.get(e.source)?.push(e);
    edgePhysicsById.set(e.id, computeEdgeFaultPhysics(e, edgeFaults?.[e.id]));
  }

  // Identify root/ingress nodes (nodes with no incoming edges, or explicit ingress category)
  const rootNodes = nodes.filter(
    (n) => (incomingEdgesByTarget.get(n.id)?.length ?? 0) === 0 || n.category === 'ingress',
  );
  const effectiveRoots = rootNodes.length > 0 ? rootNodes : nodes.slice(0, 1);

  const arrivalRps = new Map<string, number>();
  for (const n of nodes) arrivalRps.set(n.id, 0);

  const perRootShare = effectiveRoots.length > 0 ? safeRps / effectiveRoots.length : safeRps;
  for (const r of effectiveRoots) {
    arrivalRps.set(r.id, perRootShare);
  }

  // Propagate traffic breadth-first (including retry amplification from injected packet loss)
  for (let pass = 0; pass < 4; pass++) {
    const nextArrival = new Map<string, number>();
    for (const n of nodes) nextArrival.set(n.id, 0);
    for (const r of effectiveRoots) {
      nextArrival.set(r.id, perRootShare);
    }

    for (const e of edges) {
      const srcLoad = arrivalRps.get(e.source) ?? 0;
      const prev = nextArrival.get(e.target) ?? 0;
      const physics = edgePhysicsById.get(e.id);
      const retryMult = physics ? physics.retryLoadMultiplier : 1;
      nextArrival.set(e.target, prev + srcLoad * e.trafficWeight * retryMult);
    }
    for (const [id, val] of nextArrival.entries()) {
      arrivalRps.set(id, val);
    }
  }

  // Propagate residual packet-loss error rate downstream across edges
  const propagatedNetworkErrorPct = new Map<string, number>();
  for (const n of nodes) propagatedNetworkErrorPct.set(n.id, 0);
  if (edgeFaults && Object.keys(edgeFaults).length > 0) {
    for (let pass = 0; pass < 4; pass++) {
      for (const e of edges) {
        const physics = edgePhysicsById.get(e.id);
        const upstreamErr = propagatedNetworkErrorPct.get(e.source) ?? 0;
        const hopErr = physics ? physics.residualDropErrorPct : 0;
        if (upstreamErr > 0 || hopErr > 0) {
          const combined = Math.min(
            35,
            hopErr + upstreamErr * (e.sync ? 0.72 : 0.35),
          );
          const prev = propagatedNetworkErrorPct.get(e.target) ?? 0;
          if (combined > prev) {
            propagatedNetworkErrorPct.set(e.target, Number(combined.toFixed(2)));
          }
        }
      }
    }
  }

  const providerCostSplit: Record<DeploymentEnvironment, number> = {
    aws: 0,
    azure: 0,
    gcp: 0,
    'on-prem': 0,
    hybrid: 0,
  };

  const nodeMetrics: NodeTelemetryMetrics[] = nodes.map((node) => {
    const incoming = Math.round(arrivalRps.get(node.id) ?? 0);
    const capacity = Math.max(100, node.replicas * node.maxRpsPerReplica);
    const rawUtil = incoming / capacity;
    const clampedUtil = Math.min(0.992, Math.max(0.02, rawUtil));

    // M/M/c queueing tail factor: explodes smoothly as rho approaches 1.0
    const queueFactor =
      rawUtil <= 0.55
        ? 1 + 0.25 * rawUtil
        : 1 + (0.45 * clampedUtil) / Math.max(0.025, 1 - clampedUtil) / Math.sqrt(node.replicas);

    const p50Ms = Number((node.baseLatencyMs * Math.min(4.5, queueFactor * 0.85)).toFixed(1));
    const p95Ms = Number((node.baseLatencyMs * Math.min(9.5, queueFactor * 1.65)).toFixed(1));
    const p99Ms = Number((node.baseLatencyMs * Math.min(16.0, queueFactor * 2.45)).toFixed(1));

    const queueErrorRate =
      rawUtil > 1.0
        ? Number(Math.min(42, (rawUtil - 1.0) * 65 + 1.2).toFixed(2))
        : rawUtil > 0.88
          ? Number(((rawUtil - 0.88) * 8).toFixed(2))
          : 0.01;
    const netErrorRate = propagatedNetworkErrorPct.get(node.id) ?? 0;
    const errorRate =
      netErrorRate > 0
        ? Number(Math.min(55, queueErrorRate + netErrorRate).toFixed(2))
        : queueErrorRate;

    const monthlyCostUsd = Number((node.replicas * node.monthlyCostPerReplica).toFixed(2));
    providerCostSplit[node.provider] = Number(
      (providerCostSplit[node.provider] + monthlyCostUsd).toFixed(2),
    );

    const status: NodeTelemetryMetrics['status'] =
      rawUtil >= 0.85 || netErrorRate >= 4
        ? 'bottleneck'
        : rawUtil >= 0.68 || netErrorRate >= 1.2
          ? 'elevated'
          : 'nominal';

    return {
      nodeId: node.id,
      nodeName: node.name,
      provider: node.provider,
      incomingRps: incoming,
      capacityRps: capacity,
      utilization: Number(Math.min(1.99, rawUtil).toFixed(2)),
      p50Ms,
      p95Ms,
      p99Ms,
      errorRate,
      monthlyCostUsd,
      status,
    };
  });

  const metricById = new Map(nodeMetrics.map((m) => [m.nodeId, m]));

  // Find critical synchronous path from an ingress root (incorporating injected edge faults)
  let bestPath: string[] = [];
  let bestP99 = 0;

  function dfs(currentId: string, visited: Set<string>, path: string[], accP99: number) {
    if (accP99 > bestP99) {
      bestP99 = accP99;
      bestPath = [...path];
    }
    const outs = outgoingEdgesBySource.get(currentId) ?? [];
    for (const edge of outs) {
      if (visited.has(edge.target)) continue;
      const targetMetric = metricById.get(edge.target);
      if (!targetMetric) continue;
      visited.add(edge.target);
      const edgeWeightFactor = edge.sync ? 1.0 : 0.35;
      const physics = edgePhysicsById.get(edge.id);
      const edgeLatencyContribution = physics
        ? physics.hasFault
          ? physics.effectiveP99LatencyMs * (edge.sync ? 1.0 : 0.55)
          : edge.latencyOverheadMs
        : edge.latencyOverheadMs;
      dfs(
        edge.target,
        visited,
        [...path, edge.target],
        accP99 + edgeLatencyContribution + targetMetric.p99Ms * edgeWeightFactor,
      );
      visited.delete(edge.target);
    }
  }

  for (const root of effectiveRoots) {
    const rm = metricById.get(root.id);
    dfs(root.id, new Set([root.id]), [root.id], rm ? rm.p99Ms : 5);
  }

  if (bestPath.length === 0 && nodes.length > 0) {
    bestPath = [nodes[0].id];
  }

  // Build OpenTelemetry distributed trace waterfall along critical path
  const traceSpans: TraceSpan[] = [];
  let cursorMs = 0;
  bestPath.forEach((nid, idx) => {
    const node = nodes.find((n) => n.id === nid);
    const metric = metricById.get(nid);
    if (!node || !metric) return;
    const prevId = idx > 0 ? bestPath[idx - 1] : null;
    const incomingLink = prevId
      ? edges.find((e) => e.source === prevId && e.target === nid)
      : undefined;
    const incomingPhysics = incomingLink ? edgePhysicsById.get(incomingLink.id) : undefined;
    const durationMs = metric.p95Ms;

    let spanStatus: TraceSpan['status'] =
      metric.status === 'bottleneck'
        ? 'critical'
        : metric.status === 'elevated'
          ? 'degraded'
          : 'ok';
    if (incomingPhysics?.hasFault) {
      if (
        incomingPhysics.addedLatencyMs >= 100 ||
        incomingPhysics.packetLossPct >= 5
      ) {
        spanStatus = 'critical';
      } else if (spanStatus === 'ok') {
        spanStatus = 'degraded';
      }
    }

    traceSpans.push({
      spanId: `span-${idx + 1}-${nid}`,
      nodeId: nid,
      serviceName: node.name,
      operation: incomingPhysics?.hasFault
        ? `${node.category.toUpperCase()} · +${incomingPhysics.addedLatencyMs}ms / ${incomingPhysics.packetLossPct}% loss`
        : `${node.category.toUpperCase()} · ${node.serviceType}`,
      startOffsetMs: Number(cursorMs.toFixed(1)),
      durationMs,
      provider: node.provider,
      status: spanStatus,
    });
    const nextId = bestPath[idx + 1];
    const link = edges.find((e) => e.source === nid && e.target === nextId);
    const nextPhysics = link ? edgePhysicsById.get(link.id) : undefined;
    const hopDelayMs = nextPhysics ? nextPhysics.effectiveP95LatencyMs : (link?.latencyOverheadMs ?? 2);
    cursorMs += durationMs * 0.72 + hopDelayMs;
  });

  const endToEndP99Ms = Number(Math.max(8, bestP99).toFixed(1));
  const endToEndP95Ms = Number((endToEndP99Ms * 0.72).toFixed(1));
  const endToEndP50Ms = Number((endToEndP99Ms * 0.44).toFixed(1));

  const worstError = Math.max(0.01, ...nodeMetrics.map((m) => m.errorRate));
  const availabilityPct = Number(Math.max(60, 100 - worstError * 0.45).toFixed(2));
  const totalMonthlyCostUsd = Number(
    nodeMetrics.reduce((sum, m) => sum + m.monthlyCostUsd, 0).toFixed(2),
  );
  const bottleneckCount = nodeMetrics.filter((m) => m.status === 'bottleneck').length;

  // Generate concrete, actionable optimization suggestions
  const suggestions: OptimizationSuggestion[] = [];
  const sortedByStress = [...nodeMetrics].sort((a, b) => b.utilization - a.utilization);

  for (const metric of sortedByStress) {
    const node = nodes.find((n) => n.id === metric.nodeId);
    if (!node) continue;

    if (metric.utilization >= 0.72) {
      suggestions.push({
        id: `opt-scale-${node.id}`,
        targetNodeId: node.id,
        severity: metric.utilization >= 0.85 ? 'high' : 'medium',
        title: `Scale ${node.name} from ${node.replicas} to ${node.replicas + 2} replicas`,
        rationale: `Queue utilization is ${(metric.utilization * 100).toFixed(0)}% (${metric.incomingRps} RPS vs ${metric.capacityRps} RPS capacity), amplifying P99 tail latency to ${metric.p99Ms} ms.`,
        estimatedLatencyDeltaMs: -Math.round(metric.p99Ms * 0.42),
        estimatedCostDeltaUsd: node.monthlyCostPerReplica * 2,
        actionType: 'scale_replicas',
      });
    }

    if (node.category === 'database' && metric.incomingRps > 1600) {
      const hasCache = nodes.some(
        (n) => n.name.toLowerCase().includes('cache') || n.name.toLowerCase().includes('redis'),
      );
      if (!hasCache) {
        suggestions.push({
          id: `opt-cache-${node.id}`,
          targetNodeId: node.id,
          severity: 'high',
          title: `Inject Distributed Read Cache in front of ${node.name}`,
          rationale: `${node.name} absorbs ${metric.incomingRps} synchronous queries/sec. A Redis/Valkey read-through tier offloads ~55% of repetitive point lookups.`,
          estimatedLatencyDeltaMs: -Math.round(metric.p99Ms * 0.48),
          estimatedCostDeltaUsd: 140,
          actionType: 'inject_read_cache',
        });
      }
    }

    if (node.runtime === 'python' && node.category === 'compute' && metric.utilization >= 0.6) {
      suggestions.push({
        id: `opt-rust-${node.id}`,
        targetNodeId: node.id,
        severity: 'medium',
        title: `Offload hot path in ${node.name} to Rust Tokio/PyO3 worker`,
        rationale: `Python compute saturation (${(metric.utilization * 100).toFixed(0)}%) exhibits higher P99 jitter (${metric.p99Ms} ms). Compiling hot serialization & rules with Rust/Axum doubles per-pod throughput.`,
        estimatedLatencyDeltaMs: -Math.round(metric.p99Ms * 0.38),
        estimatedCostDeltaUsd: 0,
        actionType: 'rust_worker_offload',
      });
    }
  }

  const httpSyncEdge = edges.find((e) => e.protocol === 'HTTP/2' && e.sync && e.latencyOverheadMs >= 3);
  if (httpSyncEdge) {
    const targetNode = nodes.find((n) => n.id === httpSyncEdge.target);
    if (targetNode) {
      suggestions.push({
        id: `opt-grpc-${httpSyncEdge.id}`,
        targetNodeId: targetNode.id,
        severity: 'low',
        title: `Upgrade ${targetNode.name} link from HTTP/2 JSON to Multiplexed gRPC`,
        rationale: `Binary Protobuf framing and persistent HTTP/2 stream multiplexing reduce cross-zone serialization overhead on synchronous service hops.`,
        estimatedLatencyDeltaMs: -4,
        estimatedCostDeltaUsd: 0,
        actionType: 'upgrade_protocol_grpc',
      });
    }
  }

  return {
    targetRps: safeRps,
    endToEndP50Ms,
    endToEndP95Ms,
    endToEndP99Ms,
    availabilityPct,
    totalMonthlyCostUsd,
    criticalPathNodeIds: bestPath,
    bottleneckCount,
    nodeMetrics,
    traceSpans,
    suggestions: suggestions.slice(0, 5),
    providerCostSplit,
  };
}

export function applyOptimizationToBlueprint(
  blueprint: ArchitectureBlueprint,
  suggestion: OptimizationSuggestion,
): ArchitectureBlueprint {
  const nextNodes: ArchNode[] = blueprint.nodes.map((n) => ({ ...n, libraries: [...n.libraries] }));
  let nextEdges: ArchEdge[] = blueprint.edges.map((e) => ({ ...e }));

  if (suggestion.actionType === 'scale_replicas') {
    for (const n of nextNodes) {
      if (n.id === suggestion.targetNodeId) {
        n.replicas += 2;
      }
    }
  } else if (suggestion.actionType === 'rust_worker_offload') {
    for (const n of nextNodes) {
      if (n.id === suggestion.targetNodeId) {
        n.runtime = 'rust';
        n.baseLatencyMs = Math.max(4, Math.round(n.baseLatencyMs * 0.55));
        n.maxRpsPerReplica = Math.round(n.maxRpsPerReplica * 1.9);
        n.libraries = ['tokio', 'axum', 'pyo3-ffi', 'tracing-opentelemetry'];
      }
    }
  } else if (suggestion.actionType === 'upgrade_protocol_grpc') {
    nextEdges = nextEdges.map((e) =>
      e.target === suggestion.targetNodeId && e.protocol === 'HTTP/2'
        ? { ...e, protocol: 'gRPC', latencyOverheadMs: Math.max(1, e.latencyOverheadMs - 2) }
        : e,
    );
  } else if (suggestion.actionType === 'inject_read_cache') {
    const dbNode = nextNodes.find((n) => n.id === suggestion.targetNodeId);
    if (dbNode) {
      const cacheId = `n-cache-${Date.now().toString(36).slice(-4)}`;
      const cacheNode: ArchNode = {
        id: cacheId,
        name: 'Valkey Read Cache',
        provider: dbNode.provider,
        category: 'database',
        serviceType: `${dbNode.provider.toUpperCase()} Managed Valkey/Redis`,
        runtime: 'managed',
        libraries: ['redis-rs', 'opentelemetry'],
        region: dbNode.region,
        replicas: 2,
        cpuCores: 4,
        memoryGb: 16,
        baseLatencyMs: 2,
        maxRpsPerReplica: 6500,
        monthlyCostPerReplica: 70,
        x: Math.max(160, dbNode.x - 160),
        y: Math.min(430, dbNode.y + 110),
        tier: 2,
      };
      nextNodes.push(cacheNode);

      // Route incoming DB edges through cache and cut DB trafficWeight by 55%
      const incoming = nextEdges.filter((e) => e.target === dbNode.id);
      for (const edge of incoming) {
        edge.target = cacheId;
        edge.protocol = 'gRPC';
        edge.latencyOverheadMs = 1;
      }
      nextEdges.push({
        id: `e-cache-${Date.now().toString(36).slice(-4)}`,
        source: cacheId,
        target: dbNode.id,
        protocol: 'SQL/TLS',
        sync: true,
        trafficWeight: 0.45,
        latencyOverheadMs: 2,
      });
    }
  }

  return {
    ...blueprint,
    nodes: nextNodes,
    edges: nextEdges,
  };
}
