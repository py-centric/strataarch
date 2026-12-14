import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  EdgeProtocol,
  LanguageRuntime,
  NodeCategory,
} from '../types/architecture';
import { ARCHITECTURE_TEMPLATES, PROVIDER_META } from './catalogAndTemplates';
import {
  generateArchifyDocumentation,
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  generateTerraformMultiCloudHcl,
} from './diagramsSync';
import { applyOptimizationToBlueprint, evaluatePerformance } from './performanceModel';

export interface CliCommandResult {
  outputLines: string[];
  updatedBlueprint?: ArchitectureBlueprint;
  updatedRps?: number;
}

export function executeCliCommand(
  rawInput: string,
  blueprint: ArchitectureBlueprint,
  currentRps: number,
): CliCommandResult {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { outputLines: [] };
  }

  const tokens = trimmed.replace(/^archgrid\s+/i, '').split(/\s+/);
  const cmd = (tokens[0] ?? '').toLowerCase();

  if (cmd === 'help' || cmd === '--help') {
    return {
      outputLines: [
        'StrataArch CLI (archgrid) - Unified Architecture, Telemetry & Codegen Shell',
        'Available commands:',
        '  status                                  Show active blueprint, paradigm, and SLA summary',
        '  nodes                                   List all cloud, hybrid, and on-prem components',
        '  add <provider> <category> <name...>     Add component (e.g. add aws compute OrderWorker)',
        '  scale <nodeIdOrName> <replicas>         Update horizontal replica count',
        '  connect <source> <target> [protocol]    Wire a link (HTTP/2, gRPC, EventStream, WireGuard)',
        '  perf [rps]                              Run queueing-theory bottleneck simulation',
        '  optimize [--apply]                      Inspect or apply top performance optimization',
        '  template <list|id>                      List or load an architecture blueprint template',
        '  export <diagrams|dot|terraform|archify> Print synthesized infrastructure/diagram code',
        '  mcp                                     Inspect active Model Context Protocol (MCP) tools',
      ],
    };
  }

  if (cmd === 'status') {
    const perf = evaluatePerformance(blueprint, currentRps);
    return {
      outputLines: [
        `Blueprint   : ${blueprint.name} (${blueprint.id})`,
        `Paradigm    : ${blueprint.paradigm} · Strategy: ${blueprint.deploymentStrategy}`,
        `Topology    : ${blueprint.nodes.length} nodes · ${blueprint.edges.length} links`,
        `SLA @ ${perf.targetRps} RPS : P50 ${perf.endToEndP50Ms}ms · P95 ${perf.endToEndP95Ms}ms · P99 ${perf.endToEndP99Ms}ms`,
        `Bottlenecks : ${perf.bottleneckCount} · Est. Monthly Infra: $${perf.totalMonthlyCostUsd.toLocaleString()}/mo`,
      ],
    };
  }

  if (cmd === 'nodes') {
    const perf = evaluatePerformance(blueprint, currentRps);
    const lines = [
      'ID              PROVIDER   RUNTIME   REPLICAS   UTIL%    P99(ms)   NAME',
      '--------------------------------------------------------------------------------',
    ];
    for (const n of blueprint.nodes) {
      const m = perf.nodeMetrics.find((nm) => nm.nodeId === n.id);
      const utilStr = m ? `${Math.round(m.utilization * 100)}%` : '-';
      const p99Str = m ? `${m.p99Ms}` : '-';
      lines.push(
        `${n.id.padEnd(15)} ${PROVIDER_META[n.provider].shortLabel.padEnd(10)} ${n.runtime.padEnd(9)} ${String(n.replicas).padEnd(10)} ${utilStr.padEnd(8)} ${p99Str.padEnd(9)} ${n.name}`,
      );
    }
    return { outputLines: lines };
  }

  if (cmd === 'add') {
    const prov = (tokens[1] ?? '').toLowerCase() as DeploymentEnvironment;
    const cat = (tokens[2] ?? '').toLowerCase() as NodeCategory;
    const rawName = tokens.slice(3).filter((t) => !t.startsWith('--')).join(' ');
    const runtimeFlag = tokens.find((t) => t.startsWith('--runtime='));
    const runtime = (runtimeFlag?.split('=')[1] ??
      (cat === 'compute' ? 'rust' : 'managed')) as LanguageRuntime;

    const validProviders: DeploymentEnvironment[] = ['aws', 'azure', 'gcp', 'on-prem', 'hybrid'];
    const validCategories: NodeCategory[] = [
      'ingress',
      'compute',
      'messaging',
      'database',
      'storage',
      'observability',
      'security',
    ];

    if (!validProviders.includes(prov) || !validCategories.includes(cat) || !rawName) {
      return {
        outputLines: [
          'Usage: add <aws|azure|gcp|on-prem|hybrid> <ingress|compute|messaging|database|storage|observability|security> <Name> [--runtime=rust|go|python]',
        ],
      };
    }

    const tier: 0 | 1 | 2 | 3 =
      cat === 'ingress' ? 0 : cat === 'compute' ? 1 : cat === 'database' || cat === 'storage' ? 3 : 2;
    const newNode: ArchNode = {
      id: `n-${Date.now().toString(36).slice(-5)}`,
      name: rawName,
      provider: prov,
      category: cat,
      serviceType: `${PROVIDER_META[prov].shortLabel} ${cat.charAt(0).toUpperCase() + cat.slice(1)}`,
      runtime,
      libraries:
        runtime === 'rust'
          ? ['tokio', 'axum', 'tracing-opentelemetry']
          : runtime === 'go'
            ? ['chi', 'otel-go']
            : runtime === 'python'
              ? ['fastapi', 'pydantic']
              : ['terraform'],
      region: PROVIDER_META[prov].defaultRegion,
      replicas: 2,
      cpuCores: 4,
      memoryGb: 8,
      baseLatencyMs: 7,
      maxRpsPerReplica: 2400,
      monthlyCostPerReplica: 130,
      x: 180 + ((blueprint.nodes.length * 190) % 720),
      y: 120 + ((blueprint.nodes.length * 95) % 280),
      tier,
    };

    return {
      outputLines: [
        `Added node ${newNode.id} (${newNode.name}) on ${PROVIDER_META[prov].label} [${runtime}]`,
      ],
      updatedBlueprint: {
        ...blueprint,
        nodes: [...blueprint.nodes, newNode],
      },
    };
  }

  if (cmd === 'scale') {
    const query = (tokens[1] ?? '').toLowerCase();
    const replicas = Number(tokens[2]);
    if (!query || !Number.isInteger(replicas) || replicas < 1 || replicas > 32) {
      return { outputLines: ['Usage: scale <nodeIdOrName> <replicas 1..32>'] };
    }
    const target = blueprint.nodes.find(
      (n) => n.id.toLowerCase() === query || n.name.toLowerCase().includes(query),
    );
    if (!target) {
      return { outputLines: [`No component matching "${tokens[1]}" found.`] };
    }
    const updated = {
      ...blueprint,
      nodes: blueprint.nodes.map((n) => (n.id === target.id ? { ...n, replicas } : n)),
    };
    return {
      outputLines: [`Scaled ${target.name} (${target.id}) to ${replicas} replicas.`],
      updatedBlueprint: updated,
    };
  }

  if (cmd === 'connect') {
    const srcQ = (tokens[1] ?? '').toLowerCase();
    const dstQ = (tokens[2] ?? '').toLowerCase();
    const proto = (tokens[3] ?? 'gRPC') as EdgeProtocol;
    const src = blueprint.nodes.find(
      (n) => n.id.toLowerCase() === srcQ || n.name.toLowerCase().includes(srcQ),
    );
    const dst = blueprint.nodes.find(
      (n) => n.id.toLowerCase() === dstQ || n.name.toLowerCase().includes(dstQ),
    );
    if (!src || !dst || src.id === dst.id) {
      return { outputLines: ['Usage: connect <sourceIdOrName> <targetIdOrName> [gRPC|HTTP/2|EventStream|WireGuard|SQL/TLS]'] };
    }
    const validProtos: EdgeProtocol[] = ['HTTP/2', 'gRPC', 'EventStream', 'WireGuard', 'SQL/TLS', 'OTLP'];
    const chosenProto = validProtos.includes(proto) ? proto : 'gRPC';
    const nextEdge = {
      id: `e-${Date.now().toString(36).slice(-5)}`,
      source: src.id,
      target: dst.id,
      protocol: chosenProto,
      sync: chosenProto !== 'EventStream' && chosenProto !== 'OTLP',
      trafficWeight: 0.85,
      latencyOverheadMs: 2,
    };
    return {
      outputLines: [`Connected ${src.name} -> ${dst.name} via ${chosenProto}.`],
      updatedBlueprint: {
        ...blueprint,
        edges: [...blueprint.edges, nextEdge],
      },
    };
  }

  if (cmd === 'perf') {
    const nextRps = tokens[1] ? Number(tokens[1]) : currentRps;
    const validRps = Number.isFinite(nextRps) && nextRps >= 50 ? Math.round(nextRps) : currentRps;
    const report = evaluatePerformance(blueprint, validRps);
    const lines = [
      `Performance Model @ ${report.targetRps} RPS:`,
      `  End-to-End Latency : P50 ${report.endToEndP50Ms}ms | P95 ${report.endToEndP95Ms}ms | P99 ${report.endToEndP99Ms}ms`,
      `  Availability       : ${report.availabilityPct}% | Bottlenecks: ${report.bottleneckCount}`,
    ];
    for (const s of report.suggestions.slice(0, 3)) {
      lines.push(`  [${s.severity.toUpperCase()}] ${s.title} (${s.estimatedLatencyDeltaMs}ms P99)`);
    }
    return {
      outputLines: lines,
      updatedRps: validRps !== currentRps ? validRps : undefined,
    };
  }

  if (cmd === 'optimize') {
    const apply = tokens.includes('--apply');
    const report = evaluatePerformance(blueprint, currentRps);
    if (report.suggestions.length === 0) {
      return { outputLines: ['All components operating within nominal queueing thresholds.'] };
    }
    const top = report.suggestions[0];
    if (!apply) {
      return {
        outputLines: [
          `Top Recommendation: ${top.title}`,
          `Rationale: ${top.rationale}`,
          `Run "optimize --apply" to mutate the live topology automatically.`,
        ],
      };
    }
    const nextBp = applyOptimizationToBlueprint(blueprint, top);
    const after = evaluatePerformance(nextBp, currentRps);
    return {
      outputLines: [
        `Applied: ${top.title}`,
        `P99 Latency improved from ${report.endToEndP99Ms}ms -> ${after.endToEndP99Ms}ms.`,
      ],
      updatedBlueprint: nextBp,
    };
  }

  if (cmd === 'template') {
    const sub = tokens[1];
    if (!sub || sub === 'list') {
      return {
        outputLines: [
          'Available Architecture Templates:',
          ...ARCHITECTURE_TEMPLATES.map((t) => `  ${t.id.padEnd(28)} ${t.paradigm.padEnd(14)} ${t.name}`),
        ],
      };
    }
    const found = ARCHITECTURE_TEMPLATES.find((t) => t.id === sub);
    if (!found) {
      return { outputLines: [`Template "${sub}" not found. Run "template list" to see IDs.`] };
    }
    return {
      outputLines: [`Loaded template "${found.name}" (${found.nodes.length} nodes, ${found.edges.length} edges).`],
      updatedBlueprint: structuredClone(found),
    };
  }

  if (cmd === 'export') {
    const fmt = (tokens[1] ?? 'diagrams').toLowerCase();
    if (fmt === 'diagrams') {
      return { outputLines: generatePythonDiagramsCode(blueprint).split('\n') };
    }
    if (fmt === 'dot') {
      return { outputLines: generateGraphvizDotCode(blueprint).split('\n') };
    }
    if (fmt === 'terraform') {
      return { outputLines: generateTerraformMultiCloudHcl(blueprint).split('\n') };
    }
    if (fmt === 'archify') {
      const perf = evaluatePerformance(blueprint, currentRps);
      return { outputLines: generateArchifyDocumentation(blueprint, perf).split('\n').slice(0, 28) };
    }
    return { outputLines: ['Usage: export <diagrams|dot|terraform|archify>'] };
  }

  if (cmd === 'mcp') {
    return {
      outputLines: [
        'MCP Server Endpoint: POST /api/mcp/rpc (JSON-RPC 2.0) & POST /api/mcp/agent',
        'Registered MCP Tools & Resources:',
        '  resource  arch://topology/live           Live multi-cloud node & edge graph JSON',
        '  resource  arch://telemetry/bottlenecks   Real-time queueing saturation & critical path',
        '  tool      inspect_bottlenecks            Evaluate P50/P95/P99 & capacity headroom at target RPS',
        '  tool      synthesize_diagrams            Export Python mingrammer/diagrams + Graphviz DOT',
        '  tool      propose_service_patch          AI Architect Agent proposes nodes, links & scaling',
      ],
    };
  }

  return {
    outputLines: [`Unknown command "${cmd}". Run "help" for supported commands.`],
  };
}
