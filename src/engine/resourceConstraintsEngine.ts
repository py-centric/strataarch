import type {
  ArchitectureBlueprint,
  ArchNode,
  PerformanceReport,
} from '../types/architecture.ts';
import {
  sanitizeMetadataTags,
} from './nodeMetadata.ts';

export type ConstraintStatus = 'ok' | 'near-limit' | 'exceeded';

export type ConstraintEnforcementMode = 'interactive' | 'diagnostics-only' | 'strict-gate';

export type ConstraintDimension =
  | 'message-size'
  | 'payload-size'
  | 'connection-pool'
  | 'execution-timeout'
  | 'history-events'
  | 'transition-rate'
  | 'concurrency';

export type MitigationAction =
  | 'claim-check-s3'
  | 'chunked-streaming'
  | 'connection-pooler'
  | 'async-decouple'
  | 'express-workflow-split'
  | 'sqs-transition-buffer'
  | 'distributed-map-batch';

export interface ConstraintWaiver {
  nodeId: string;
  ruleCode: string;
  reason: string;
  waivedBy?: string;
}

export interface NodeConstraintEvaluation {
  id: string;
  nodeId: string;
  nodeName: string;
  serviceType: string;
  ruleCode: string;
  dimension: ConstraintDimension;
  limitTitle: string;
  hardLimitValue: number;
  currentDemandValue: number;
  unit: 'KB' | 'conns' | 'ms' | 'events' | 'tps' | 's' | 'execs';
  utilizationPct: number;
  status: ConstraintStatus;
  badgeLabel: string;
  shortBadge: string;
  explanation: string;
  mitigationLabel: string;
  mitigationAction: MitigationAction;
  waived?: boolean;
  waiverReason?: string;
}

export interface ResourceConstraintsReport {
  mode: ConstraintEnforcementMode;
  simulatedPayloadKb: number;
  simulatedTransitionsPerSec: number;
  exceededCount: number;
  nearLimitCount: number;
  okCount: number;
  waivedCount: number;
  exportBlocked: boolean;
  evaluations: NodeConstraintEvaluation[];
  topConstraintByNodeId: Record<string, NodeConstraintEvaluation>;
}

interface HardQuotaRule {
  ruleCode: string;
  dimension: ConstraintDimension;
  limitTitle: string;
  hardLimitValue: number;
  unit: NodeConstraintEvaluation['unit'];
  shortTag: string;
  mitigationLabel: string;
  mitigationAction: MitigationAction;
}

const STEPFN_MAX_PAYLOAD_KB = 256;
const STEPFN_STANDARD_MAX_HISTORY = 25000;
const STEPFN_STANDARD_BURST_TPS = 4000;
const STEPFN_EXPRESS_MAX_DURATION_S = 300;
const STEPFN_DIST_MAP_MAX_CONCURRENCY = 10000;

/**
 * Resolves real-world cloud service hard quotas (AWS Step Functions 256 KB state payload,
 * 25,000 history events, 4,000/s burst transition rate, 300s Express max duration, 10K Map concurrency;
 * EventBridge/SQS 256 KB, Kafka 1 MB, gRPC 4 MB, Lambda 6 MB, API Gateway 29s/10 MB, DB max_connections).
 */
export function getServiceHardQuotas(
  node: ArchNode,
  hasGrpcEdge: boolean,
): HardQuotaRule[] {
  const svc = node.serviceType.toLowerCase();
  const cleanTags = sanitizeMetadataTags(node.metadataTags);
  const rules: HardQuotaRule[] = [];

  if (svc.includes('step functions') || svc.includes('step_functions') || svc.includes('workflow') || svc.includes('saga')) {
    rules.push({
      ruleCode: 'STEPFN-256KB',
      dimension: 'message-size',
      limitTitle: 'Step Functions State / Task Payload Limit',
      hardLimitValue: STEPFN_MAX_PAYLOAD_KB,
      unit: 'KB',
      shortTag: '256KB',
      mitigationLabel: 'Apply Claim-Check S3 Offload',
      mitigationAction: 'claim-check-s3',
    });
    rules.push({
      ruleCode: 'STEPFN-25K-HISTORY',
      dimension: 'history-events',
      limitTitle: 'Step Functions Standard 25,000 History Event Cap',
      hardLimitValue: STEPFN_STANDARD_MAX_HISTORY,
      unit: 'events',
      shortTag: '25K Hist',
      mitigationLabel: 'Split into Child Express Workflows',
      mitigationAction: 'express-workflow-split',
    });
    rules.push({
      ruleCode: 'STEPFN-TRANSITION-RATE',
      dimension: 'transition-rate',
      limitTitle: 'Step Functions State Transition Rate (4,000/s Burst)',
      hardLimitValue: STEPFN_STANDARD_BURST_TPS,
      unit: 'tps',
      shortTag: '4K/s TPS',
      mitigationLabel: 'Insert SQS / EventBridge Smoothing Buffer',
      mitigationAction: 'sqs-transition-buffer',
    });

    const workflowMode = (cleanTags['workflow_mode'] || '').toLowerCase();
    const expressDurationSec = Number(cleanTags['execution_duration_sec'] || 0);
    if (workflowMode === 'express' || expressDurationSec > 0) {
      rules.push({
        ruleCode: 'STEPFN-EXPRESS-300S',
        dimension: 'execution-timeout',
        limitTitle: 'Step Functions Express 300s Max Duration',
        hardLimitValue: STEPFN_EXPRESS_MAX_DURATION_S,
        unit: 's',
        shortTag: '300s Exp',
        mitigationLabel: 'Async Standard Workflow Decouple',
        mitigationAction: 'async-decouple',
      });
    }

    const mapConcurrency = Number(cleanTags['map_concurrency'] || 0);
    if (workflowMode === 'distributed' || mapConcurrency > 0) {
      rules.push({
        ruleCode: 'STEPFN-DIST-MAP-10K',
        dimension: 'concurrency',
        limitTitle: 'Step Functions Distributed Map 10,000 Child Limit',
        hardLimitValue: STEPFN_DIST_MAP_MAX_CONCURRENCY,
        unit: 'execs',
        shortTag: '10K Map',
        mitigationLabel: 'Cap MaxConcurrency & ItemBatcher',
        mitigationAction: 'distributed-map-batch',
      });
    }
  } else if (svc.includes('eventbridge') || svc.includes('sqs')) {
    rules.push({
      ruleCode: 'EVENT-256KB',
      dimension: 'message-size',
      limitTitle: 'EventBridge / SQS Max Message Payload',
      hardLimitValue: 256,
      unit: 'KB',
      shortTag: '256KB',
      mitigationLabel: 'Apply Claim-Check S3 Offload',
      mitigationAction: 'claim-check-s3',
    });
  } else if (node.category === 'messaging' || svc.includes('pub/sub') || svc.includes('kafka')) {
    rules.push({
      ruleCode: 'BROKER-1MB',
      dimension: 'message-size',
      limitTitle: 'Event Stream Max Record / Frame Size',
      hardLimitValue: 1024,
      unit: 'KB',
      shortTag: '1MB',
      mitigationLabel: 'Apply Claim-Check S3 Offload',
      mitigationAction: 'claim-check-s3',
    });
  }

  if (svc.includes('lambda') || svc.includes('cloud functions') || svc.includes('azure functions')) {
    rules.push({
      ruleCode: 'FN-ASYNC-256KB',
      dimension: 'message-size',
      limitTitle: 'Serverless Async Event Queue Limit',
      hardLimitValue: 256,
      unit: 'KB',
      shortTag: '256KB',
      mitigationLabel: 'Apply Claim-Check S3 Offload',
      mitigationAction: 'claim-check-s3',
    });
    rules.push({
      ruleCode: 'FN-SYNC-6MB',
      dimension: 'payload-size',
      limitTitle: 'Serverless Sync Invocation Payload',
      hardLimitValue: 6144,
      unit: 'KB',
      shortTag: '6MB',
      mitigationLabel: 'Enable Chunked Streaming',
      mitigationAction: 'chunked-streaming',
    });
  } else if (hasGrpcEdge || node.libraries.some((l) => l.toLowerCase().includes('grpc') || l.toLowerCase().includes('tonic'))) {
    rules.push({
      ruleCode: 'GRPC-4MB',
      dimension: 'payload-size',
      limitTitle: 'gRPC Default MaxInboundMessageSize',
      hardLimitValue: 4096,
      unit: 'KB',
      shortTag: '4MB gRPC',
      mitigationLabel: 'Enable Chunked Streaming',
      mitigationAction: 'chunked-streaming',
    });
  } else if (node.category === 'ingress' || svc.includes('api gateway') || svc.includes('front door') || svc.includes('load balancer')) {
    rules.push({
      ruleCode: 'INGRESS-29S',
      dimension: 'execution-timeout',
      limitTitle: 'Edge Gateway Upstream Timeout Quota',
      hardLimitValue: 29000,
      unit: 'ms',
      shortTag: '29s GW',
      mitigationLabel: 'Decouple Async Callback',
      mitigationAction: 'async-decouple',
    });
    rules.push({
      ruleCode: 'INGRESS-10MB',
      dimension: 'payload-size',
      limitTitle: 'Edge Gateway Request Body Limit',
      hardLimitValue: 10240,
      unit: 'KB',
      shortTag: '10MB GW',
      mitigationLabel: 'Apply Claim-Check S3 Offload',
      mitigationAction: 'claim-check-s3',
    });
  }

  if (node.category === 'database') {
    if (svc.includes('cosmos') || svc.includes('dynamo')) {
      rules.push({
        ruleCode: 'NOSQL-400KB',
        dimension: 'message-size',
        limitTitle: svc.includes('cosmos')
          ? 'Cosmos DB Transactional Item Limit'
          : 'DynamoDB Item Size Hard Limit',
        hardLimitValue: svc.includes('cosmos') ? 2048 : 400,
        unit: 'KB',
        shortTag: svc.includes('cosmos') ? '2MB Item' : '400KB Item',
        mitigationLabel: 'Apply Claim-Check S3 Offload',
        mitigationAction: 'claim-check-s3',
      });
    } else {
      const hasPooler =
        node.libraries.some((l) => /pgbouncer|rds-proxy|cloud-sql-proxy/i.test(l)) ||
        cleanTags['connection_pool'] === 'pgbouncer';
      const maxConns = (hasPooler ? 2400 : 90 * Math.max(1, node.cpuCores)) * Math.max(1, node.replicas);
      rules.push({
        ruleCode: 'DB-MAX-CONN',
        dimension: 'connection-pool',
        limitTitle: 'Database max_connections Hard Ceiling',
        hardLimitValue: maxConns,
        unit: 'conns',
        shortTag: 'Conns',
        mitigationLabel: 'Attach PgBouncer / RDS Proxy Pool',
        mitigationAction: 'connection-pooler',
      });
    }
  }

  if (rules.length === 0) {
    rules.push({
      ruleCode: 'HTTP-PAYLOAD-2MB',
      dimension: 'payload-size',
      limitTitle: 'Service Buffer Max Payload Frame',
      hardLimitValue: 2048,
      unit: 'KB',
      shortTag: '2MB HTTP',
      mitigationLabel: 'Enable Chunked Streaming',
      mitigationAction: 'chunked-streaming',
    });
  }

  return rules;
}

export interface EvaluateResourceConstraintsOptions {
  simulatedTransitionsPerSec?: number;
  mode?: ConstraintEnforcementMode;
  waivers?: ReadonlyArray<ConstraintWaiver>;
}

/**
 * Evaluates all blueprint nodes against hard service quotas (message limits, payload ceilings,
 * Step Functions history events & state transition rate buckets, connection pools, and gateway timeouts).
 */
export function evaluateResourceConstraints(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  simulatedPayloadKb = 192,
  options: EvaluateResourceConstraintsOptions = {},
): ResourceConstraintsReport {
  const mode = options.mode ?? 'interactive';
  const simulatedTransitionsPerSec = Math.max(1, options.simulatedTransitionsPerSec ?? 950);
  const waiverMap = new Map<string, ConstraintWaiver>();
  for (const w of options.waivers ?? []) {
    waiverMap.set(`${w.nodeId}:${w.ruleCode}`, w);
  }

  const metricMap = new Map(perfReport.nodeMetrics.map((m) => [m.nodeId, m]));
  const grpcConnectedIds = new Set<string>();
  for (const edge of blueprint.edges) {
    if (edge.protocol === 'gRPC') {
      grpcConnectedIds.add(edge.source);
      grpcConnectedIds.add(edge.target);
    }
  }

  const evaluations: NodeConstraintEvaluation[] = [];
  const topConstraintByNodeId: Record<string, NodeConstraintEvaluation> = {};
  let exceededCount = 0;
  let nearLimitCount = 0;
  let okCount = 0;
  let waivedCount = 0;

  for (const node of blueprint.nodes) {
    const cleanTags = sanitizeMetadataTags(node.metadataTags);
    const metric = metricMap.get(node.id);
    const customPayloadKb = Number(cleanTags['payload_kb'] || cleanTags['message_kb']);
    const basePayloadKb =
      Number.isFinite(customPayloadKb) && customPayloadKb > 0
        ? customPayloadKb
        : Math.max(1, simulatedPayloadKb);

    const hasClaimCheck = cleanTags['claim_check_offload'] === 's3-pointer';
    const hasChunkedStream = cleanTags['streaming_mode'] === 'chunked';
    const hasChildExpressSplit = cleanTags['workflow_partition'] === 'child-express';
    const hasTransitionBuffer = cleanTags['transition_smoothing'] === 'sqs-buffer';
    const hasDistMapBatcher = cleanTags['map_batch_mode'] === 'item-batcher-capped';

    const rules = getServiceHardQuotas(node, grpcConnectedIds.has(node.id));
    let worstForNode: NodeConstraintEvaluation | null = null;

    for (const rule of rules) {
      let currentDemand = basePayloadKb;

      if (rule.dimension === 'message-size') {
        currentDemand = hasClaimCheck ? Math.min(4, basePayloadKb) : basePayloadKb;
      } else if (rule.dimension === 'payload-size') {
        currentDemand = hasChunkedStream
          ? Math.min(128, Math.round(basePayloadKb * 0.12))
          : hasClaimCheck
            ? Math.min(16, basePayloadKb)
            : basePayloadKb;
      } else if (rule.dimension === 'history-events') {
        const customHist = Number(cleanTags['history_events']);
        const baseHist =
          Number.isFinite(customHist) && customHist > 0
            ? customHist
            : Math.round(simulatedTransitionsPerSec * 12);
        currentDemand = hasChildExpressSplit ? Math.min(1200, Math.round(baseHist * 0.08)) : baseHist;
      } else if (rule.dimension === 'transition-rate') {
        const customTps = Number(cleanTags['transition_tps']);
        const baseTps =
          Number.isFinite(customTps) && customTps > 0
            ? customTps
            : Math.max(simulatedTransitionsPerSec, Math.round((metric?.incomingRps ?? 400) * 1.4));
        currentDemand = hasTransitionBuffer ? Math.min(1200, Math.round(baseTps * 0.35)) : baseTps;
      } else if (rule.dimension === 'concurrency') {
        const rawConc = Number(cleanTags['map_concurrency'] || 1500);
        currentDemand = hasDistMapBatcher ? Math.min(2500, Math.round(rawConc * 0.25)) : rawConc;
      } else if (rule.dimension === 'connection-pool') {
        const incomingRps = metric?.incomingRps ?? 400;
        currentDemand = Math.max(
          12,
          Math.round(incomingRps * (cleanTags['connection_pool'] === 'pgbouncer' ? 0.14 : 0.62)),
        );
      } else if (rule.dimension === 'execution-timeout') {
        if (rule.ruleCode === 'STEPFN-EXPRESS-300S') {
          const customDur = Number(cleanTags['execution_duration_sec'] || 45);
          currentDemand = cleanTags['gateway_pattern'] === 'async-202' ? Math.min(30, customDur) : customDur;
        } else {
          const hasAsyncCallback = cleanTags['gateway_pattern'] === 'async-202';
          currentDemand = hasAsyncCallback
            ? Math.min(120, perfReport.endToEndP99Ms)
            : Math.round(perfReport.endToEndP99Ms * (metric?.status === 'bottleneck' ? 14 : 4));
        }
      }

      const utilizationPct = Math.round(
        (currentDemand / Math.max(1, rule.hardLimitValue)) * 100,
      );

      const status: ConstraintStatus =
        currentDemand > rule.hardLimitValue
          ? 'exceeded'
          : utilizationPct >= 72
            ? 'near-limit'
            : 'ok';

      const waiver = waiverMap.get(`${node.id}:${rule.ruleCode}`);
      const waived = Boolean(waiver);

      if (status === 'exceeded' && !waived) exceededCount += 1;
      else if (status === 'near-limit' && !waived) nearLimitCount += 1;
      else okCount += 1;
      if (waived) waivedCount += 1;

      const formatVal = (val: number, unit: NodeConstraintEvaluation['unit']): string => {
        if (unit === 'KB' && val >= 1024) {
          const mb = val / 1024;
          return `${Number.isInteger(mb) ? mb : mb.toFixed(1)}MB`;
        }
        if (unit === 'ms' && val >= 1000) {
          return `${Number((val / 1000).toFixed(1))}s`;
        }
        if (unit === 'events') return `${val >= 1000 ? `${(val / 1000).toFixed(1)}K` : val} ev`;
        if (unit === 'tps') return `${val}/s`;
        if (unit === 's') return `${val}s`;
        if (unit === 'execs') return `${val} execs`;
        return `${val}${unit === 'conns' ? ' conn' : unit}`;
      };

      const badgeLabel =
        status === 'exceeded'
          ? `${formatVal(currentDemand, rule.unit)} > ${formatVal(rule.hardLimitValue, rule.unit)} !`
          : status === 'near-limit'
            ? `${utilizationPct}% of ${formatVal(rule.hardLimitValue, rule.unit)}`
            : `${formatVal(rule.hardLimitValue, rule.unit)} MAX`;

      const shortBadge =
        status === 'exceeded'
          ? `${rule.shortTag}! (${utilizationPct}%)`
          : status === 'near-limit'
            ? `${rule.shortTag} (${utilizationPct}%)`
            : `${rule.shortTag} OK`;

      const explanation =
        status === 'exceeded'
          ? `${node.name} (${node.serviceType}) reaches ${formatVal(currentDemand, rule.unit)}, exceeding its hard ${rule.limitTitle} of ${formatVal(rule.hardLimitValue, rule.unit)}.`
          : status === 'near-limit'
            ? `${node.name} is at ${utilizationPct}% (${formatVal(currentDemand, rule.unit)} / ${formatVal(rule.hardLimitValue, rule.unit)}) of its ${rule.limitTitle}.`
            : `${node.name} operates within its ${formatVal(rule.hardLimitValue, rule.unit)} ${rule.limitTitle} (${utilizationPct}%).`;

      const evalItem: NodeConstraintEvaluation = {
        id: `${node.id}:${rule.ruleCode}`,
        nodeId: node.id,
        nodeName: node.name,
        serviceType: node.serviceType,
        ruleCode: rule.ruleCode,
        dimension: rule.dimension,
        limitTitle: rule.limitTitle,
        hardLimitValue: rule.hardLimitValue,
        currentDemandValue: currentDemand,
        unit: rule.unit,
        utilizationPct,
        status,
        badgeLabel,
        shortBadge,
        explanation,
        mitigationLabel: rule.mitigationLabel,
        mitigationAction: rule.mitigationAction,
        ...(waiver ? { waived: true, waiverReason: waiver.reason } : {}),
      };

      evaluations.push(evalItem);

      const itemWeight = waived ? -1 : utilizationPct;
      const worstWeight = worstForNode ? (worstForNode.waived ? -1 : worstForNode.utilizationPct) : -2;
      if (!worstForNode || itemWeight > worstWeight) {
        worstForNode = evalItem;
      }
    }

    if (worstForNode) {
      topConstraintByNodeId[node.id] = worstForNode;
    }
  }

  evaluations.sort((a, b) => {
    const rank = (e: NodeConstraintEvaluation) =>
      e.waived ? 0 : e.status === 'exceeded' ? 3 : e.status === 'near-limit' ? 2 : 1;
    return rank(b) - rank(a) || b.utilizationPct - a.utilizationPct;
  });

  return {
    mode,
    simulatedPayloadKb,
    simulatedTransitionsPerSec,
    exceededCount,
    nearLimitCount,
    okCount,
    waivedCount,
    exportBlocked: mode === 'strict-gate' && exceededCount > 0,
    evaluations,
    topConstraintByNodeId,
  };
}

/**
 * Applies an architectural mitigation pattern (Claim-Check S3 offload, child Express workflow split,
 * SQS transition smoothing, Distributed Map ItemBatcher, chunked streaming, PgBouncer pooler, or Async 202)
 * to resolve a resource constraint.
 */
export function applyResourceConstraintMitigation(
  blueprint: ArchitectureBlueprint,
  evaluation: NodeConstraintEvaluation,
): ArchitectureBlueprint {
  const nextNodes = blueprint.nodes.map((node) => {
    if (node.id !== evaluation.nodeId) return node;
    const existing = sanitizeMetadataTags(node.metadataTags);

    if (evaluation.mitigationAction === 'claim-check-s3') {
      const nextLibs = node.libraries.includes('aws-sdk-s3')
        ? node.libraries
        : [...node.libraries, 'aws-sdk-s3'];
      return {
        ...node,
        libraries: nextLibs,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          claim_check_offload: 's3-pointer',
        }),
      };
    }

    if (evaluation.mitigationAction === 'express-workflow-split') {
      return {
        ...node,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          workflow_partition: 'child-express',
        }),
      };
    }

    if (evaluation.mitigationAction === 'sqs-transition-buffer') {
      const nextLibs = node.libraries.includes('aws-sqs-buffer')
        ? node.libraries
        : [...node.libraries, 'aws-sqs-buffer'];
      return {
        ...node,
        libraries: nextLibs,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          transition_smoothing: 'sqs-buffer',
        }),
      };
    }

    if (evaluation.mitigationAction === 'distributed-map-batch') {
      return {
        ...node,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          map_batch_mode: 'item-batcher-capped',
        }),
      };
    }

    if (evaluation.mitigationAction === 'chunked-streaming') {
      return {
        ...node,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          streaming_mode: 'chunked',
        }),
      };
    }

    if (evaluation.mitigationAction === 'connection-pooler') {
      const nextLibs = node.libraries.includes('pgbouncer')
        ? node.libraries
        : [...node.libraries, 'pgbouncer'];
      return {
        ...node,
        libraries: nextLibs,
        metadataTags: sanitizeMetadataTags({
          ...existing,
          connection_pool: 'pgbouncer',
        }),
      };
    }

    return {
      ...node,
      metadataTags: sanitizeMetadataTags({
        ...existing,
        gateway_pattern: 'async-202',
      }),
    };
  });

  return {
    ...blueprint,
    nodes: nextNodes,
  };
}

/**
 * Serializes a StrataArch blueprint and its evaluated constraints into pc_sitemap / ArchifyIR v2
 * compatible blueprint ingress JSON for seamless import into pc_sitemap, docuverse, and pc_spatial_canvas.
 */
export function buildStrataArchToArchifyIrV2Json(
  blueprint: ArchitectureBlueprint,
  constraintsReport: ResourceConstraintsReport,
): string {
  const payload = {
    schema_version: 'pc-sitemap.arch/v2',
    source: 'strataarch',
    id: blueprint.id,
    name: blueprint.name,
    nodes: blueprint.nodes.map((node) => {
      const top = constraintsReport.topConstraintByNodeId[node.id];
      const tags = sanitizeMetadataTags(node.metadataTags);
      return {
        id: node.id,
        name: node.name,
        category: node.category,
        service_type: node.serviceType,
        provider: node.provider,
        x: node.x,
        y: node.y,
        payload_kb: Number(tags['payload_kb'] || constraintsReport.simulatedPayloadKb),
        transitions_per_sec: Number(tags['transition_tps'] || constraintsReport.simulatedTransitionsPerSec),
        history_events: Number(tags['history_events'] || 0) || undefined,
        workflow_mode: tags['workflow_mode'] || undefined,
        top_constraint: top
          ? {
              rule_code: top.ruleCode,
              status: top.status,
              utilization_pct: top.utilizationPct,
              badge: top.shortBadge,
              waived: Boolean(top.waived),
            }
          : null,
      };
    }),
    edges: blueprint.edges.map((edge) => ({
      id: edge.id,
      source: edge.source,
      target: edge.target,
      protocol: edge.protocol,
    })),
    constraint_summary: {
      mode: constraintsReport.mode,
      exceeded_count: constraintsReport.exceededCount,
      near_limit_count: constraintsReport.nearLimitCount,
      waived_count: constraintsReport.waivedCount,
      export_blocked: constraintsReport.exportBlocked,
    },
  };
  return JSON.stringify(payload, null, 2);
}
