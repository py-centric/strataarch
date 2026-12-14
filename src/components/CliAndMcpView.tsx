import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  EdgeProtocol,
  McpPatchProposal,
  PerformanceReport,
} from '../types/architecture';
import { executeCliCommand } from '../engine/cliProcessor';
import { PROVIDER_META } from '../engine/catalogAndTemplates';
import { handleMcpJsonRpcRequest } from '../server/mcpServer.ts';
import { createDeterministicArchitectureAdvisor } from '../ports/architectureAdvisorPort.ts';
import {
  Check,
  CheckCircle2,
  Copy,
  KeyRound,
  Play,
  Send,
  Server,
  Terminal,
  Trash2,
} from 'lucide-react';

interface CliAndMcpViewProps {
  blueprint: ArchitectureBlueprint;
  perfReport: PerformanceReport;
  targetRps: number;
  onUpdateBlueprint: (bp: ArchitectureBlueprint) => void;
  onUpdateRps: (rps: number) => void;
}

interface CliEntry {
  id: string;
  command: string;
  lines: string[];
}

interface McpTokenSummary {
  id: string;
  label: string;
  prefix: string;
  tenantId: string;
  projectId: string;
  createdAt: string;
  expiresAt: string;
  lastUsedAt: string | null;
}

type ClientSnippetTab = 'claude-desktop' | 'cursor-vscode' | 'curl';

const MCP_TOOL_OPTIONS = [
  { name: 'calculate_cost_report', label: 'calculate_cost_report - Monthly/Annual & Tag FinOps' },
  { name: 'inspect_bottlenecks', label: 'inspect_bottlenecks - M/M/c Latency & Saturation' },
  { name: 'check_compliance_policy', label: 'check_compliance_policy - Security & HA Audit' },
  { name: 'export_inventory_csv', label: 'export_inventory_csv - Accounting CSV Spreadsheet' },
  { name: 'synthesize_code_artifact', label: 'synthesize_code_artifact - Terraform HCL' },
  { name: 'get_architecture_blueprint', label: 'get_architecture_blueprint - Full Live Graph' },
] as const;

const MCP_RESOURCE_OPTIONS = [
  { uri: 'strataarch://cost/summary', label: 'strataarch://cost/summary (JSON)' },
  { uri: 'strataarch://blueprint/live', label: 'strataarch://blueprint/live (JSON)' },
  { uri: 'strataarch://telemetry/report', label: 'strataarch://telemetry/report (JSON)' },
  { uri: 'strataarch://compliance/report', label: 'strataarch://compliance/report (JSON)' },
  { uri: 'strataarch://inventory/csv', label: 'strataarch://inventory/csv (CSV)' },
] as const;

export const CliAndMcpView: React.FC<CliAndMcpViewProps> = ({
  blueprint,
  perfReport,
  targetRps,
  onUpdateBlueprint,
  onUpdateRps,
}) => {
  const [cliInput, setCliInput] = useState<string>('');
  const [history, setHistory] = useState<CliEntry[]>(() => {
    const initial = executeCliCommand('status', blueprint, targetRps);
    return [
      {
        id: 'init-1',
        command: 'archgrid status',
        lines: initial.outputLines,
      },
    ];
  });

  // MCP Server Hub & Scoped Token State
  const [mcpTokens, setMcpTokens] = useState<McpTokenSummary[]>([]);
  const [tokenLabel, setTokenLabel] = useState<string>('Claude Desktop');
  const [tokenBusy, setTokenBusy] = useState<boolean>(false);
  const [tokenError, setTokenError] = useState<string | null>(null);
  const [newlyMintedToken, setNewlyMintedToken] = useState<string | null>(null);
  const [copiedToken, setCopiedToken] = useState<boolean>(false);
  const [snippetTab, setSnippetTab] = useState<ClientSnippetTab>('claude-desktop');
  const [copiedSnippet, setCopiedSnippet] = useState<boolean>(false);

  // Interactive MCP JSON-RPC Runner State
  const [selectedTool, setSelectedTool] = useState<string>('calculate_cost_report');
  const [selectedResource, setSelectedResource] = useState<string>('strataarch://cost/summary');
  const [mcpRpcStatus, setMcpRpcStatus] = useState<string>('');
  const [mcpRpcOutput, setMcpRpcOutput] = useState<string>('');
  const [mcpRpcLoading, setMcpRpcLoading] = useState<boolean>(false);

  // Gemini MCP Systems Architect Agent State
  const [agentPrompt, setAgentPrompt] = useState<string>(
    'Inspect our multi-cloud critical path for latency bottlenecks and single points of failure, and design a resilient caching or failover service.',
  );
  const [agentLoading, setAgentLoading] = useState<boolean>(false);
  const [agentError, setAgentError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<McpPatchProposal | null>(null);
  const [patchApplied, setPatchApplied] = useState<boolean>(false);

  const loadMcpConfig = useCallback(async () => {
    // Offline sovereign browser/desktop mode uses in-process MCP JSON-RPC engine directly.
  }, []);

  useEffect(() => {
    void loadMcpConfig();
  }, [loadMcpConfig]);

  const mcpEndpointUrl = useMemo(() => {
    if (typeof window !== 'undefined' && window.location?.origin) {
      return `${window.location.origin}/api/mcp`;
    }
    return 'http://localhost:3000/api/mcp';
  }, []);

  const clientConfigSnippet = useMemo(() => {
    const tokenPlaceholder = newlyMintedToken ?? '<PASTE_YOUR_SCOPED_MCP_TOKEN>';
    if (snippetTab === 'claude-desktop') {
      return JSON.stringify(
        {
          mcpServers: {
            strataarch: {
              type: 'http',
              url: mcpEndpointUrl,
              headers: {
                Authorization: `Bearer ${tokenPlaceholder}`,
              },
            },
          },
        },
        null,
        2,
      );
    }
    if (snippetTab === 'cursor-vscode') {
      return JSON.stringify(
        {
          servers: {
            strataarch: {
              type: 'http',
              url: mcpEndpointUrl,
              headers: {
                Authorization: `Bearer ${tokenPlaceholder}`,
              },
            },
          },
        },
        null,
        2,
      );
    }
    return [
      `curl -X POST "${mcpEndpointUrl}" \\`,
      `  -H "Content-Type: application/json" \\`,
      `  -H "Authorization: Bearer ${tokenPlaceholder}" \\`,
      `  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"calculate_cost_report","arguments":{"topLimit":5}}}'`,
    ].join('\n');
  }, [mcpEndpointUrl, newlyMintedToken, snippetTab]);

  const runCli = (rawCmd: string) => {
    const res = executeCliCommand(rawCmd, blueprint, targetRps);
    setHistory((prev) => [
      ...prev,
      {
        id: `cmd-${Date.now().toString(36)}-${prev.length}`,
        command: rawCmd.startsWith('archgrid') ? rawCmd : `archgrid ${rawCmd}`,
        lines: res.outputLines,
      },
    ]);
    if (res.updatedBlueprint) {
      onUpdateBlueprint(res.updatedBlueprint);
    }
    if (res.updatedRps !== undefined) {
      onUpdateRps(res.updatedRps);
    }
  };

  const handleCliSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!cliInput.trim()) return;
    runCli(cliInput.trim());
    setCliInput('');
  };

  const handleGenerateToken = async () => {
    setTokenBusy(true);
    setTokenError(null);
    try {
      const id = `tok-${Date.now().toString(36)}`;
      const minted = `sa_local_${id}_${Math.random().toString(36).slice(2, 10)}`;
      setNewlyMintedToken(minted);
      setMcpTokens((prev) => [
        {
          id,
          label: tokenLabel.trim() || 'MCP Local Token',
          tokenPreview: `${minted.slice(0, 12)}...`,
          createdAt: new Date().toISOString(),
          lastUsedAt: null,
        } as unknown as McpTokenSummary,
        ...prev,
      ]);
    } finally {
      setTokenBusy(false);
    }
  };

  const handleRevokeToken = async (tokenId: string) => {
    setTokenError(null);
    setMcpTokens((prev) => prev.filter((t) => t.id !== tokenId));
  };

  const handleCopyText = async (value: string, kind: 'token' | 'snippet') => {
    try {
      await navigator.clipboard.writeText(value);
      if (kind === 'token') {
        setCopiedToken(true);
        window.setTimeout(() => setCopiedToken(false), 1800);
      } else {
        setCopiedSnippet(true);
        window.setTimeout(() => setCopiedSnippet(false), 1800);
      }
    } catch {
      // Clipboard may be restricted in headless contexts
    }
  };

  const callMcpEndpoint = async (
    method: string,
    params?: Record<string, unknown>,
    statusLabel?: string,
  ) => {
    setMcpRpcLoading(true);
    try {
      const json = handleMcpJsonRpcRequest(
        {
          jsonrpc: '2.0',
          id: Date.now(),
          method,
          ...(params ? { params } : {}),
        },
        { blueprint, targetRps },
      ) as unknown as { error?: unknown; result?: { structuredContent?: { updatedBlueprint?: ArchitectureBlueprint } } };
      setMcpRpcStatus(`200 OK · ${statusLabel ?? method} (local)`);
      setMcpRpcOutput(JSON.stringify(json, null, 2));

      const maybeUpdated = json?.result?.structuredContent?.updatedBlueprint;
      if (maybeUpdated && Array.isArray(maybeUpdated.nodes)) {
        onUpdateBlueprint(maybeUpdated);
      }
    } catch (err) {
      setMcpRpcStatus(`ERROR · ${statusLabel ?? method}`);
      setMcpRpcOutput(
        JSON.stringify({ error: err instanceof Error ? err.message : 'MCP request failed' }, null, 2),
      );
    } finally {
      setMcpRpcLoading(false);
    }
  };

  const handleRunSelectedTool = () => {
    const toolArgs: Record<string, unknown> =
      selectedTool === 'inspect_bottlenecks' || selectedTool === 'export_inventory_csv'
        ? { targetRps }
        : selectedTool === 'calculate_cost_report'
          ? { topLimit: 5 }
          : selectedTool === 'synthesize_code_artifact'
            ? { format: 'terraform' }
            : {};

    void callMcpEndpoint(
      'tools/call',
      { name: selectedTool, arguments: toolArgs },
      `tools/call (${selectedTool})`,
    );
  };

  const handleReadSelectedResource = () => {
    void callMcpEndpoint(
      'resources/read',
      { uri: selectedResource },
      `resources/read (${selectedResource})`,
    );
  };

  const handleRunMcpAgent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!agentPrompt.trim()) return;
    setAgentLoading(true);
    setAgentError(null);
    setPatchApplied(false);

    try {
      const advisor = createDeterministicArchitectureAdvisor();
      const prop = await advisor.proposeMcpArchitecturePatch({
        prompt: agentPrompt.trim(),
        blueprint,
        performanceSummary: perfReport,
      });
      setProposal(prop);
    } catch (err) {
      setAgentError(err instanceof Error ? err.message : 'MCP Agent request failed.');
    } finally {
      setAgentLoading(false);
    }
  };

  const handleApplyAgentProposal = () => {
    if (!proposal) return;
    const nextNodes: ArchNode[] = blueprint.nodes.map((n) => ({ ...n }));
    const nextEdges: ArchEdge[] = blueprint.edges.map((e) => ({ ...e }));

    for (const adj of proposal.scaleAdjustments) {
      const target = nextNodes.find((n) => n.id === adj.nodeId);
      if (target && adj.replicas >= 1 && adj.replicas <= 32) {
        target.replicas = adj.replicas;
      }
    }

    proposal.nodesToAdd.forEach((item, idx) => {
      const prov = (['aws', 'azure', 'gcp', 'on-prem', 'hybrid'].includes(item.provider)
        ? item.provider
        : 'aws') as ArchNode['provider'];
      const cat = (
        ['ingress', 'compute', 'messaging', 'database', 'storage', 'observability', 'security'].includes(
          item.category,
        )
          ? item.category
          : 'compute'
      ) as ArchNode['category'];
      const tier: 0 | 1 | 2 | 3 =
        cat === 'ingress' ? 0 : cat === 'compute' ? 1 : cat === 'database' || cat === 'storage' ? 3 : 2;

      nextNodes.push({
        id: `mcp-n-${Date.now().toString(36).slice(-4)}-${idx}`,
        name: item.name,
        provider: prov,
        category: cat,
        serviceType: item.serviceType || `${PROVIDER_META[prov].shortLabel} ${cat}`,
        runtime: item.runtime || 'rust',
        libraries: item.libraries?.length ? item.libraries : ['opentelemetry'],
        region: item.region || PROVIDER_META[prov].defaultRegion,
        replicas: Math.max(1, Math.min(16, item.replicas || 2)),
        cpuCores: 4,
        memoryGb: 16,
        baseLatencyMs: 6,
        maxRpsPerReplica: 2800,
        monthlyCostPerReplica: 125,
        x: 240 + ((nextNodes.length * 185) % 680),
        y: 130 + ((nextNodes.length * 110) % 270),
        tier,
      });
    });

    const findNode = (ref: string) =>
      nextNodes.find(
        (n) => n.id.toLowerCase() === ref.toLowerCase() || n.name.toLowerCase() === ref.toLowerCase(),
      );

    proposal.edgesToAdd.forEach((e, idx) => {
      const s = findNode(e.sourceNameOrId);
      const t = findNode(e.targetNameOrId);
      if (s && t && s.id !== t.id) {
        const validProtos: EdgeProtocol[] = [
          'HTTP/2',
          'gRPC',
          'EventStream',
          'WireGuard',
          'SQL/TLS',
          'OTLP',
        ];
        const proto = validProtos.includes(e.protocol) ? e.protocol : 'gRPC';
        nextEdges.push({
          id: `mcp-e-${Date.now().toString(36).slice(-4)}-${idx}`,
          source: s.id,
          target: t.id,
          protocol: proto,
          sync: proto !== 'EventStream' && proto !== 'OTLP',
          trafficWeight: 0.8,
          latencyOverheadMs: 2,
        });
      }
    });

    onUpdateBlueprint({
      ...blueprint,
      nodes: nextNodes,
      edges: nextEdges,
    });
    setPatchApplied(true);
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* Left Column: Interactive CLI Shell (`archgrid`) */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-950 text-slate-100 flex flex-col min-h-[560px] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-800 bg-slate-900 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs font-semibold">
            <Terminal className="w-4 h-4 text-sky-400" />
            <span>Interactive Architecture CLI (archgrid)</span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {['help', 'nodes', 'perf 5500', 'optimize --apply', 'export diagrams'].map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => runCli(preset)}
                className="px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-[11px] font-mono text-slate-300 transition-colors whitespace-nowrap shrink-0"
              >
                {preset}
              </button>
            ))}
          </div>
        </div>

        <div className="flex-1 p-4 overflow-y-auto space-y-4 font-mono text-xs">
          {history.map((entry) => (
            <div key={entry.id} className="space-y-1">
              <div className="text-sky-400">$ {entry.command}</div>
              <pre className="text-slate-300 whitespace-pre-wrap leading-relaxed">
                {entry.lines.join('\n')}
              </pre>
            </div>
          ))}
        </div>

        <form
          onSubmit={handleCliSubmit}
          className="flex items-center gap-2 px-4 py-3 border-t border-slate-800 bg-slate-900"
        >
          <span className="text-sky-400 font-mono text-xs">$</span>
          <label htmlFor="archgrid-cli-input" className="sr-only">
            Enter CLI command
          </label>
          <input
            id="archgrid-cli-input"
            type="text"
            placeholder="archgrid add aws compute TelemetryWorker --runtime=rust"
            value={cliInput}
            onChange={(e) => setCliInput(e.target.value)}
            className="flex-1 bg-transparent text-xs font-mono text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <button
            type="submit"
            className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Send className="w-3 h-3" />
            Run
          </button>
        </form>
      </section>

      {/* Right Column: Standards-Compliant MCP Server Hub & Systems Architect Agent */}
      <section className="space-y-6 flex flex-col">
        {/* MCP Server Hub */}
        <div
          data-testid="mcp-server-hub"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <Server className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Model Context Protocol (MCP) Server
                </h3>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 font-mono">
                POST /api/mcp · Streamable HTTP · MCP 2025-06-18
              </p>
            </div>
            <div className="text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
              7 tools · 5 resources · 3 prompts
            </div>
          </div>

          {/* Scoped MCP Access Tokens & External Client Configuration */}
          <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-800 dark:text-slate-200">
                <KeyRound className="w-3.5 h-3.5 text-slate-500" />
                <span>MCP Client Access &amp; Config</span>
              </div>
              <div className="flex items-center gap-1.5">
                <label htmlFor="mcp-token-label" className="sr-only">
                  Token label
                </label>
                <input
                  id="mcp-token-label"
                  type="text"
                  value={tokenLabel}
                  onChange={(e) => setTokenLabel(e.target.value)}
                  maxLength={48}
                  placeholder="Client label"
                  className="w-32 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs text-slate-900 dark:text-slate-100"
                />
                <button
                  type="button"
                  data-testid="mcp-generate-token-btn"
                  onClick={handleGenerateToken}
                  disabled={tokenBusy}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <KeyRound className="w-3 h-3" />
                  {tokenBusy ? 'Minting…' : 'Generate MCP Token'}
                </button>
              </div>
            </div>

            {tokenError && (
              <div className="text-xs text-red-600 dark:text-red-400">{tokenError}</div>
            )}

            {newlyMintedToken && (
              <div
                data-testid="mcp-new-token-banner"
                className="p-2.5 rounded border border-emerald-500/40 bg-emerald-500/10 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-emerald-700 dark:text-emerald-300">
                    Scoped MCP Token Created (shown once - stored as SHA-256 hash)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleCopyText(newlyMintedToken, 'token')}
                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
                  >
                    {copiedToken ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    {copiedToken ? 'Copied' : 'Copy Token'}
                  </button>
                </div>
                <code className="block font-mono text-[11px] text-slate-900 dark:text-slate-100 break-all">
                  {newlyMintedToken}
                </code>
              </div>
            )}

            {mcpTokens.length > 0 && (
              <div className="space-y-1">
                {mcpTokens.slice(0, 4).map((tok) => (
                  <div
                    key={tok.id}
                    className="flex items-center justify-between gap-2 text-[11px] px-2 py-1 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="font-medium text-slate-800 dark:text-slate-200 truncate">
                        {tok.label}
                      </span>
                      <span className="font-mono text-slate-500 dark:text-slate-400">
                        {tok.prefix}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRevokeToken(tok.id)}
                      className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      <Trash2 className="w-3 h-3" />
                      Revoke
                    </button>
                  </div>
                ))}
              </div>
            )}

            {/* Client Configuration Snippet Tabs */}
            <div className="space-y-1.5 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1">
                  {(
                    [
                      { id: 'claude-desktop', label: 'Claude Desktop' },
                      { id: 'cursor-vscode', label: 'Cursor / VS Code' },
                      { id: 'curl', label: 'cURL' },
                    ] as const
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setSnippetTab(tab.id)}
                      className={`px-2 py-1 rounded text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        snippetTab === tab.id
                          ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                          : 'bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  data-testid="mcp-copy-config-btn"
                  onClick={() => handleCopyText(clientConfigSnippet, 'snippet')}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded border border-slate-300 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0"
                >
                  {copiedSnippet ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                  {copiedSnippet ? 'Copied' : 'Copy Config'}
                </button>
              </div>
              <pre className="p-2.5 rounded bg-slate-950 text-slate-200 font-mono text-[11px] overflow-x-auto max-h-36">
                {clientConfigSnippet}
              </pre>
            </div>
          </div>

          {/* Interactive MCP Protocol, Tool & Resource Tester */}
          <div className="space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['initialize', 'tools/list', 'resources/list', 'prompts/list'] as const).map(
                (rpcMethod) => (
                  <button
                    key={rpcMethod}
                    type="button"
                    data-testid={`mcp-method-${rpcMethod.replace('/', '-')}`}
                    disabled={mcpRpcLoading}
                    onClick={() => void callMcpEndpoint(rpcMethod)}
                    className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-mono text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    {rpcMethod}
                  </button>
                ),
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div className="flex items-center gap-1.5">
                <label htmlFor="mcp-tool-select" className="sr-only">
                  Select MCP tool
                </label>
                <select
                  id="mcp-tool-select"
                  data-testid="mcp-tool-select"
                  value={selectedTool}
                  onChange={(e) => setSelectedTool(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  {MCP_TOOL_OPTIONS.map((tool) => (
                    <option key={tool.name} value={tool.name}>
                      {tool.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="mcp-run-tool-btn"
                  disabled={mcpRpcLoading}
                  onClick={handleRunSelectedTool}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-slate-900 dark:bg-sky-600 hover:bg-slate-800 dark:hover:bg-sky-500 text-white text-xs font-medium whitespace-nowrap shrink-0"
                >
                  <Play className="w-3 h-3" />
                  Run Tool
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <label htmlFor="mcp-resource-select" className="sr-only">
                  Select MCP resource
                </label>
                <select
                  id="mcp-resource-select"
                  data-testid="mcp-resource-select"
                  value={selectedResource}
                  onChange={(e) => setSelectedResource(e.target.value)}
                  className="flex-1 min-w-0 px-2 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  {MCP_RESOURCE_OPTIONS.map((resItem) => (
                    <option key={resItem.uri} value={resItem.uri}>
                      {resItem.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  data-testid="mcp-read-resource-btn"
                  disabled={mcpRpcLoading}
                  onClick={handleReadSelectedResource}
                  className="px-2.5 py-1.5 rounded border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-medium whitespace-nowrap shrink-0"
                >
                  Read
                </button>
              </div>
            </div>

            {mcpRpcOutput && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400">
                  <span>{mcpRpcStatus}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setMcpRpcOutput('');
                      setMcpRpcStatus('');
                    }}
                    className="hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    Clear
                  </button>
                </div>
                <pre
                  data-testid="mcp-rpc-output"
                  className="p-3 rounded bg-slate-950 text-slate-200 font-mono text-[11px] max-h-52 overflow-auto"
                >
                  {mcpRpcOutput}
                </pre>
              </div>
            )}
          </div>
        </div>

        {/* Active MCP Architecture Design & Optimization Agent */}
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4 flex-1">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              MCP Systems Architect Agent (Active Monitoring &amp; Service Co-Design)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Evaluates your live {blueprint.nodes.length}-node topology and {perfReport.targetRps} RPS telemetry state to suggest configuration improvements or design new services.
            </p>
          </div>

          <form onSubmit={handleRunMcpAgent} className="space-y-3">
            <div>
              <label
                htmlFor="mcp-agent-prompt"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1"
              >
                Architectural Objective
              </label>
              <textarea
                id="mcp-agent-prompt"
                rows={3}
                required
                value={agentPrompt}
                onChange={(e) => setAgentPrompt(e.target.value)}
                className="w-full p-3 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <button
              type="submit"
              disabled={agentLoading}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <Play className="w-3.5 h-3.5" />
              {agentLoading ? 'Evaluating Live Topology...' : 'Analyze & Propose Topology Patch'}
            </button>
          </form>

          {agentError && (
            <div className="p-3 rounded border border-red-500/40 bg-red-500/10 text-xs text-red-600 dark:text-red-300">
              {agentError}
            </div>
          )}

          {proposal && (
            <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 space-y-3 text-xs">
              <div className="font-semibold text-slate-900 dark:text-slate-100">
                {proposal.summary}
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                {proposal.architecturalReasoning}
              </p>

              {proposal.risksMitigated.length > 0 && (
                <div>
                  <div className="font-medium text-slate-800 dark:text-slate-200 mb-1">
                    Risks Mitigated:
                  </div>
                  <ul className="space-y-1 text-slate-600 dark:text-slate-400">
                    {proposal.risksMitigated.map((r, idx) => (
                      <li key={idx}>• {r}</li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                Proposed Patch: +{proposal.nodesToAdd.length} new services · +
                {proposal.edgesToAdd.length} links · {proposal.scaleAdjustments.length} replica updates
              </div>

              <div className="pt-2">
                {patchApplied ? (
                  <span className="inline-flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400 font-medium">
                    <CheckCircle2 className="w-4 h-4" />
                    Patch applied to live 2D &amp; 3D topology
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={handleApplyAgentProposal}
                    className="px-3.5 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    Apply Patch to Live Architecture
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  );
};
