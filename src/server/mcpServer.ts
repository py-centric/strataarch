import {
  ArchitectureBlueprint,
  DeploymentEnvironment,
} from '../types/architecture';
import { evaluateCompliance } from '../engine/complianceEngine';
import {
  calculateBlueprintCostSummary,
  getTopCostConsumingNodes,
} from '../engine/costCalculator';
import { generateCsvInventory } from '../engine/csvInventoryExport';
import {
  generateArchifyDocumentation,
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  generateTerraformMultiCloudHcl,
} from '../engine/diagramsSync';
import {
  aggregateCostByMetadataTags,
  upsertNodeMetadataTag,
} from '../engine/nodeMetadata';
import { evaluatePerformance } from '../engine/performanceModel';

export const MCP_PROTOCOL_VERSION = '2025-06-18';
export const MCP_SERVER_NAME = 'strataarch-mcp-server';
export const MCP_SERVER_VERSION = '2.0.0';

export interface McpJsonRpcRequest {
  jsonrpc?: string;
  id?: string | number | null;
  method?: string;
  params?: Record<string, unknown>;
}

export interface McpJsonRpcSuccess {
  jsonrpc: '2.0';
  id: string | number | null;
  result: Record<string, unknown>;
}

export interface McpJsonRpcError {
  jsonrpc: '2.0';
  id: string | number | null;
  error: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export type McpJsonRpcResponse = McpJsonRpcSuccess | McpJsonRpcError;

export interface McpExecutionContext {
  blueprint: ArchitectureBlueprint;
  targetRps?: number;
  regionalBudgets?: Record<string, number>;
  projectId?: string;
  tenantName?: string;
  onMutateBlueprint?: (nextBlueprint: ArchitectureBlueprint) => void;
}

export const MCP_TOOLS_CATALOG = [
  {
    name: 'get_architecture_blueprint',
    description:
      'Returns the active multi-cloud architecture blueprint including all nodes, network edges, replicas, regions, and custom metadata tags.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'inspect_bottlenecks',
    description:
      'Evaluates M/M/c queueing utilization, end-to-end P50/P95/P99 latency, critical path spans, and saturation bottlenecks at a target ingress RPS.',
    inputSchema: {
      type: 'object',
      properties: {
        targetRps: {
          type: 'number',
          description: 'Simulated ingress traffic in requests/sec (100 - 100000). Defaults to 3200.',
        },
      },
    },
  },
  {
    name: 'calculate_cost_report',
    description:
      'Computes monthly and projected annual infrastructure spend, top 5 cost-consuming nodes, regional budget cap alerts, and cost allocation by custom metadata tags.',
    inputSchema: {
      type: 'object',
      properties: {
        topLimit: {
          type: 'number',
          description: 'Number of top cost-consuming nodes to include (1 - 20). Defaults to 5.',
        },
      },
    },
  },
  {
    name: 'check_compliance_policy',
    description:
      'Audits the active blueprint against security, staging/production isolation, encryption-in-transit, and high-availability policy rules.',
    inputSchema: {
      type: 'object',
      properties: {},
    },
  },
  {
    name: 'export_inventory_csv',
    description:
      'Generates an accounting-ready RFC 4180 CSV spreadsheet of all nodes, configurations, replica counts, calculated costs, and custom metadata tags.',
    inputSchema: {
      type: 'object',
      properties: {
        targetRps: {
          type: 'number',
          description: 'Optional target RPS for modelled P99 latency column (defaults to 3200).',
        },
      },
    },
  },
  {
    name: 'synthesize_code_artifact',
    description:
      'Synthesizes synchronized Archify Markdown docs, multi-cloud Terraform HCL (with optional provider filter), Python mingrammer/diagrams, or Graphviz DOT.',
    inputSchema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['archify-docs', 'terraform', 'python-diagrams', 'graphviz-dot'],
          description: 'Artifact format to generate.',
        },
        providers: {
          type: 'array',
          items: {
            type: 'string',
            enum: ['aws', 'azure', 'gcp', 'on-prem', 'hybrid'],
          },
          description: 'Optional provider allowlist for Terraform HCL filtering.',
        },
      },
      required: ['format'],
    },
  },
  {
    name: 'update_node_metadata_tags',
    description:
      'Attaches or updates a custom key-value metadata tag (e.g. cost-center, owner, billing-code) on a blueprint node so it flows into documentation and cost reports.',
    inputSchema: {
      type: 'object',
      properties: {
        nodeId: {
          type: 'string',
          description: 'Target node ID (or exact node name).',
        },
        key: {
          type: 'string',
          description: 'Metadata tag key (alphanumeric, -, _, ., /; max 48 chars).',
        },
        value: {
          type: 'string',
          description: 'Metadata tag value (max 120 chars).',
        },
      },
      required: ['nodeId', 'key', 'value'],
    },
  },
] as const;

export const MCP_RESOURCES_CATALOG = [
  {
    uri: 'strataarch://blueprint/live',
    name: 'Live Multi-Cloud Architecture Blueprint',
    description: 'Complete active topology graph, node configurations, and custom metadata tags.',
    mimeType: 'application/json',
  },
  {
    uri: 'strataarch://telemetry/report',
    name: 'Queueing Telemetry & SLA Report',
    description: 'End-to-end P50/P95/P99 latency, utilization, critical path, and bottleneck diagnostics.',
    mimeType: 'application/json',
  },
  {
    uri: 'strataarch://cost/summary',
    name: 'Infrastructure Cost & Tag Allocation Report',
    description: 'Monthly/annual spend, top 5 cost nodes, regional cap alerts, and FinOps tag chargeback.',
    mimeType: 'application/json',
  },
  {
    uri: 'strataarch://compliance/report',
    name: 'Policy & Security Compliance Findings',
    description: 'Active architecture compliance score and rule-by-rule remediation guidance.',
    mimeType: 'application/json',
  },
  {
    uri: 'strataarch://inventory/csv',
    name: 'Accounting CSV Inventory Spreadsheet',
    description: 'RFC 4180 CSV spreadsheet of all nodes, configs, replicas, costs, and metadata tags.',
    mimeType: 'text/csv',
  },
] as const;

export const MCP_PROMPTS_CATALOG = [
  {
    name: 'well-architected-review',
    description:
      'Structured Well-Architected review prompt grounded in live security, reliability, and cost data.',
    arguments: [
      {
        name: 'focusPillar',
        description: 'Optional pillar focus: security, reliability, cost-optimization, or all.',
        required: false,
      },
    ],
  },
  {
    name: 'cost-optimization-audit',
    description:
      'FinOps right-sizing and regional budget cap remediation brief with top 5 cost drivers.',
    arguments: [],
  },
  {
    name: 'incident-bottleneck-triage',
    description:
      'Rapid queueing saturation and critical-path latency triage brief for peak load spikes.',
    arguments: [
      {
        name: 'targetRps',
        description: 'Peak ingress RPS to evaluate during triage.',
        required: false,
      },
    ],
  },
] as const;

function clampRps(raw: unknown, fallback = 3200): number {
  const num = typeof raw === 'number' ? raw : Number(raw);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(100, Math.min(100000, Math.round(num)));
}

function makeToolTextResult(payload: unknown, isError = false): Record<string, unknown> {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2);
  return {
    content: [{ type: 'text', text }],
    ...(typeof payload === 'object' && payload !== null ? { structuredContent: payload } : {}),
    ...(isError ? { isError: true } : {}),
  };
}

/**
 * Pure, framework-agnostic Model Context Protocol (MCP 2025-06-18) JSON-RPC 2.0
 * request handler. Returns `null` for JSON-RPC notifications (requests with no `id`).
 */
export function handleMcpJsonRpcRequest(
  request: McpJsonRpcRequest,
  context: McpExecutionContext,
): McpJsonRpcResponse | null {
  const hasId = request.id !== undefined;
  const id: string | number | null = request.id ?? null;
  const method = typeof request.method === 'string' ? request.method.trim() : '';
  const params =
    request.params && typeof request.params === 'object'
      ? (request.params as Record<string, unknown>)
      : {};

  // JSON-RPC 2.0 notifications (e.g. notifications/initialized) expect HTTP 202 with no body
  if (method.startsWith('notifications/') && !hasId) {
    return null;
  }

  if (method === 'initialize') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        protocolVersion: MCP_PROTOCOL_VERSION,
        serverInfo: {
          name: MCP_SERVER_NAME,
          version: MCP_SERVER_VERSION,
        },
        capabilities: {
          tools: { listChanged: false },
          resources: { subscribe: false, listChanged: false },
          prompts: { listChanged: false },
        },
        instructions:
          'StrataArch MCP Server exposes live multi-cloud architecture blueprints, M/M/c queueing telemetry, cost & tag allocation reports, compliance checks, CSV inventory export, and IaC/diagram synthesis.',
      },
    };
  }

  if (method === 'ping') {
    return { jsonrpc: '2.0', id, result: {} };
  }

  if (method === 'tools/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        tools: MCP_TOOLS_CATALOG,
      },
    };
  }

  if (method === 'resources/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        resources: MCP_RESOURCES_CATALOG,
      },
    };
  }

  if (method === 'resources/read') {
    const uri = typeof params.uri === 'string' ? params.uri.trim() : '';
    const rps = clampRps(context.targetRps, 3200);

    if (uri === 'strataarch://blueprint/live' || uri === 'arch://topology/live') {
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  projectId: context.projectId ?? context.blueprint.id,
                  tenantName: context.tenantName ?? 'Active Workspace',
                  blueprint: context.blueprint,
                },
                null,
                2,
              ),
            },
          ],
        },
      };
    }

    if (uri === 'strataarch://telemetry/report' || uri === 'arch://telemetry/sla') {
      const perf = evaluatePerformance(context.blueprint, rps);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(perf, null, 2),
            },
          ],
        },
      };
    }

    if (uri === 'strataarch://cost/summary') {
      const cost = calculateBlueprintCostSummary(context.blueprint, context.regionalBudgets);
      const top5 = getTopCostConsumingNodes(cost, 5);
      const tagAllocation = aggregateCostByMetadataTags(context.blueprint.nodes);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(
                {
                  costSummary: cost,
                  topCostConsumers: top5,
                  metadataTagAllocation: tagAllocation,
                },
                null,
                2,
              ),
            },
          ],
        },
      };
    }

    if (uri === 'strataarch://compliance/report') {
      const compliance = evaluateCompliance(context.blueprint);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'application/json',
              text: JSON.stringify(compliance, null, 2),
            },
          ],
        },
      };
    }

    if (uri === 'strataarch://inventory/csv') {
      const cost = calculateBlueprintCostSummary(context.blueprint, context.regionalBudgets);
      const perf = evaluatePerformance(context.blueprint, rps);
      const compliance = evaluateCompliance(context.blueprint);
      const csv = generateCsvInventory(context.blueprint, cost, perf, compliance);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          contents: [
            {
              uri,
              mimeType: 'text/csv',
              text: csv.csvContent,
            },
          ],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32002,
        message: `Unknown MCP resource URI: ${uri || '(empty)'}`,
      },
    };
  }

  if (method === 'prompts/list') {
    return {
      jsonrpc: '2.0',
      id,
      result: {
        prompts: MCP_PROMPTS_CATALOG,
      },
    };
  }

  if (method === 'prompts/get') {
    const promptName = typeof params.name === 'string' ? params.name.trim() : '';
    const promptArgs =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
    const rps = clampRps(promptArgs.targetRps ?? context.targetRps, 3200);
    const perf = evaluatePerformance(context.blueprint, rps);
    const cost = calculateBlueprintCostSummary(context.blueprint, context.regionalBudgets);
    const compliance = evaluateCompliance(context.blueprint);

    if (promptName === 'well-architected-review') {
      const pillar = typeof promptArgs.focusPillar === 'string' ? promptArgs.focusPillar : 'all';
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: `Well-Architected review for ${context.blueprint.name} (focus: ${pillar})`,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Conduct a Well-Architected Framework review (focus: ${pillar}) for "${context.blueprint.name}" (${context.blueprint.nodes.length} nodes, ${cost.totalReplicas} replicas, $${cost.totalMonthlyCostUsd}/mo, P99 ${perf.endToEndP99Ms}ms @ ${rps} RPS, Compliance ${compliance.scorePct}%). Identify top risks and exact configuration patches.`,
              },
            },
          ],
        },
      };
    }

    if (promptName === 'cost-optimization-audit') {
      const top5 = getTopCostConsumingNodes(cost, 5);
      const topSummary = top5.topNodes
        .map((n) => `#${n.rank} ${n.nodeName} (${n.replicas}x @ $${n.monthlyCostPerReplica} = $${n.monthlySubtotalUsd}/mo)`)
        .join('; ');
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: `FinOps cost optimization audit for ${context.blueprint.name}`,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Audit monthly cloud spend ($${cost.totalMonthlyCostUsd}/mo, ${cost.budgetAlerts.length} regional cap alerts) for "${context.blueprint.name}". Top 5 cost drivers: ${topSummary}. Propose right-sizing and regional rebalancing actions.`,
              },
            },
          ],
        },
      };
    }

    if (promptName === 'incident-bottleneck-triage') {
      const bottlenecks = perf.nodeMetrics
        .filter((m) => m.status === 'bottleneck')
        .map((m) => `${m.nodeName} (${Math.round(m.utilization * 100)}% util, ${m.p99Ms}ms P99)`)
        .join(', ');
      return {
        jsonrpc: '2.0',
        id,
        result: {
          description: `Incident bottleneck triage at ${rps} RPS`,
          messages: [
            {
              role: 'user',
              content: {
                type: 'text',
                text: `Triage latency saturation on "${context.blueprint.name}" at ${rps} RPS. End-to-end P99 is ${perf.endToEndP99Ms}ms (Availability ${perf.availabilityPct}%). Saturated nodes: ${bottlenecks || 'none'}. Recommend immediate replica scaling and failover mitigations.`,
              },
            },
          ],
        },
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32602,
        message: `Unknown MCP prompt: ${promptName || '(empty)'}`,
      },
    };
  }

  if (method === 'tools/call') {
    const toolName = typeof params.name === 'string' ? params.name.trim() : '';
    const args =
      params.arguments && typeof params.arguments === 'object'
        ? (params.arguments as Record<string, unknown>)
        : {};
    const rps = clampRps(args.targetRps ?? context.targetRps, 3200);

    if (toolName === 'get_architecture_blueprint') {
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          id: context.blueprint.id,
          name: context.blueprint.name,
          paradigm: context.blueprint.paradigm,
          deploymentStrategy: context.blueprint.deploymentStrategy,
          nodeCount: context.blueprint.nodes.length,
          edgeCount: context.blueprint.edges.length,
          nodes: context.blueprint.nodes,
          edges: context.blueprint.edges,
        }),
      };
    }

    if (toolName === 'inspect_bottlenecks') {
      const perf = evaluatePerformance(context.blueprint, rps);
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          blueprintName: context.blueprint.name,
          targetRps: perf.targetRps,
          endToEndP50Ms: perf.endToEndP50Ms,
          endToEndP95Ms: perf.endToEndP95Ms,
          endToEndP99Ms: perf.endToEndP99Ms,
          availabilityPct: perf.availabilityPct,
          bottleneckCount: perf.bottleneckCount,
          criticalPathNodeIds: perf.criticalPathNodeIds,
          nodeMetrics: perf.nodeMetrics,
          suggestions: perf.suggestions,
        }),
      };
    }

    if (toolName === 'calculate_cost_report') {
      const rawLimit = typeof args.topLimit === 'number' ? args.topLimit : 5;
      const safeLimit = Math.max(1, Math.min(20, Math.round(rawLimit)));
      const cost = calculateBlueprintCostSummary(context.blueprint, context.regionalBudgets);
      const topConsumers = getTopCostConsumingNodes(cost, safeLimit);
      const tagAllocation = aggregateCostByMetadataTags(context.blueprint.nodes);
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          blueprintName: context.blueprint.name,
          totalMonthlyCostUsd: cost.totalMonthlyCostUsd,
          projectedAnnualCostUsd: cost.projectedAnnualCostUsd,
          totalNodes: cost.totalNodes,
          totalReplicas: cost.totalReplicas,
          topCostConsumers: topConsumers,
          regionalBudgetAlerts: cost.budgetAlerts,
          providerBreakdown: cost.providerBreakdown,
          metadataTagAllocation: tagAllocation,
        }),
      };
    }

    if (toolName === 'check_compliance_policy') {
      const compliance = evaluateCompliance(context.blueprint);
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          blueprintName: context.blueprint.name,
          ...compliance,
        }),
      };
    }

    if (toolName === 'export_inventory_csv') {
      const cost = calculateBlueprintCostSummary(context.blueprint, context.regionalBudgets);
      const perf = evaluatePerformance(context.blueprint, rps);
      const compliance = evaluateCompliance(context.blueprint);
      const csv = generateCsvInventory(context.blueprint, cost, perf, compliance);
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          filename: csv.filename,
          rowCount: csv.rowCount,
          columnCount: csv.columnCount,
          dynamicTagKeys: csv.dynamicTagKeys,
          totalMonthlyCostUsd: csv.totalMonthlyCostUsd,
          totalAnnualCostUsd: csv.totalAnnualCostUsd,
          csvContent: csv.csvContent,
        }),
      };
    }

    if (toolName === 'synthesize_code_artifact' || toolName === 'synthesize_diagrams') {
      const format = typeof args.format === 'string' ? args.format : 'terraform';
      if (format === 'archify-docs') {
        const perf = evaluatePerformance(context.blueprint, rps);
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult(generateArchifyDocumentation(context.blueprint, perf)),
        };
      }
      if (format === 'python-diagrams') {
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult(generatePythonDiagramsCode(context.blueprint)),
        };
      }
      if (format === 'graphviz-dot') {
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult(generateGraphvizDotCode(context.blueprint)),
        };
      }
      if (format === 'terraform') {
        const validProviders: DeploymentEnvironment[] = [
          'aws',
          'azure',
          'gcp',
          'on-prem',
          'hybrid',
        ];
        const requested = Array.isArray(args.providers)
          ? (args.providers.filter(
              (p): p is DeploymentEnvironment =>
                typeof p === 'string' && validProviders.includes(p as DeploymentEnvironment),
            ))
          : undefined;
        const hcl = generateTerraformMultiCloudHcl(
          context.blueprint,
          requested && requested.length > 0
            ? { allowedProviders: requested, presetLabel: requested.join(' + ').toUpperCase() }
            : undefined,
        );
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult(hcl),
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult(
          { error: `Unsupported artifact format: ${format}` },
          true,
        ),
      };
    }

    if (toolName === 'update_node_metadata_tags') {
      const targetRef = typeof args.nodeId === 'string' ? args.nodeId.trim() : '';
      const rawKey = typeof args.key === 'string' ? args.key : '';
      const rawValue = typeof args.value === 'string' ? args.value : '';
      const targetNode = context.blueprint.nodes.find(
        (n) => n.id === targetRef || n.name.toLowerCase() === targetRef.toLowerCase(),
      );

      if (!targetNode) {
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult(
            { error: `Node not found: "${targetRef}"` },
            true,
          ),
        };
      }

      const upserted = upsertNodeMetadataTag(targetNode.metadataTags, rawKey, rawValue);
      if (upserted.error) {
        return {
          jsonrpc: '2.0',
          id,
          result: makeToolTextResult({ error: upserted.error }, true),
        };
      }

      const nowIso = new Date().toISOString();
      const updatedBlueprint: ArchitectureBlueprint = {
        ...context.blueprint,
        nodes: context.blueprint.nodes.map((n) =>
          n.id === targetNode.id
            ? {
                ...n,
                metadataTags: upserted.tags,
                last_updated: nowIso,
              }
            : n,
        ),
      };
      context.onMutateBlueprint?.(updatedBlueprint);

      return {
        jsonrpc: '2.0',
        id,
        result: makeToolTextResult({
          status: 'updated',
          nodeId: targetNode.id,
          nodeName: targetNode.name,
          metadataTags: upserted.tags,
          updatedBlueprint,
        }),
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Unknown MCP tool: ${toolName || '(empty)'}`,
      },
    };
  }

  return {
    jsonrpc: '2.0',
    id,
    error: {
      code: -32601,
      message: `Unsupported MCP method: ${method || '(empty)'}`,
    },
  };
}
