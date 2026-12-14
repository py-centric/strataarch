import type {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  McpPatchProposal,
  PerformanceReport,
} from '../types/architecture.ts';
import type { BlueprintCostSummary } from '../engine/costCalculator.ts';
import { calculateBlueprintCostSummary } from '../engine/costCalculator.ts';
import { evaluateCompliance } from '../engine/complianceEngine.ts';
import { evaluatePerformance } from '../engine/performanceModel.ts';
import type {
  ArchitectureSpecInput,
  GeneratedArchitectureCandidate,
} from '../engine/specArchitectureGenerator.ts';
import {
  buildBlueprintAuditDigest,
  normalizeHealthScorePayload,
} from '../engine/wellArchitectedParser.ts';

export interface WellArchitectedAuditRequest {
  blueprint: ArchitectureBlueprint;
  targetRps?: number;
  regionalBudgets?: Record<string, number>;
}

export interface McpArchitecturePatchRequest {
  prompt: string;
  blueprint: ArchitectureBlueprint;
  performanceSummary?: PerformanceReport;
}

export interface SpecSynthesisRequest {
  spec: ArchitectureSpecInput;
  maxCandidates?: number;
}

export interface SpecSynthesisResult {
  candidates: GeneratedArchitectureCandidate[];
  modelUsed: string;
  generatedAt: string;
}

/**
 * Provider-agnostic AI Advisor port replacing legacy server-side Google GenAI SDK calls.
 * Implementations may route to sovereign PyCentric AI Core (:8096), Ollama/vLLM,
 * or deterministic offline heuristics.
 */
export interface ArchitectureAdvisorPort {
  readonly providerId: string;
  readonly modelId: string;
  evaluateWellArchitectedHealth(
    request: WellArchitectedAuditRequest,
  ): Promise<ArchitectureHealthScoreReport>;
  proposeMcpArchitecturePatch(
    request: McpArchitecturePatchRequest,
  ): Promise<McpPatchProposal>;
  synthesizeArchitectureFromSpec(
    request: SpecSynthesisRequest,
  ): Promise<SpecSynthesisResult>;
}

/**
 * Deterministic offline baseline implementation of ArchitectureAdvisorPort using
 * StrataArch compliance, performance queueing, and FinOps cost engines.
 */
export function createDeterministicArchitectureAdvisor(
  modelId: string = 'deterministic-strataarch-advisor-v1',
): ArchitectureAdvisorPort {
  return {
    providerId: 'pycentric-deterministic-local',
    modelId,

    async evaluateWellArchitectedHealth(
      request: WellArchitectedAuditRequest,
    ): Promise<ArchitectureHealthScoreReport> {
      const targetRps = request.targetRps ?? 3200;
      const perf = evaluatePerformance(request.blueprint, targetRps);
      const comp = evaluateCompliance(request.blueprint);
      const cost: BlueprintCostSummary = calculateBlueprintCostSummary(
        request.blueprint,
        request.regionalBudgets,
      );
      const digest = buildBlueprintAuditDigest(
        request.blueprint,
        perf,
        comp,
        cost,
      );

      const spofNodeIds = request.blueprint.nodes
        .filter((n) => (n.environmentStage ?? 'production') === 'production' && n.replicas < 2)
        .map((n) => n.id);
      const overBudgetRegions = digest.regionalBudgetAlerts.map((a) => a.region);

      const raw = {
        overallScore: Math.round(
          (comp.scorePct +
            Math.max(0, 100 - perf.bottleneckCount * 15) +
            Math.max(0, 100 - overBudgetRegions.length * 15)) /
            3,
        ),
        executiveSummary: `Evaluated ${digest.nodeCount} components across ${digest.edgeCount} protocol links at ${targetRps} RPS (P99 ${perf.endToEndP99Ms}ms, compliance ${comp.scorePct}%).`,
        security: {
          score: comp.scorePct,
          summary: `Detected ${comp.criticalCount} critical and ${comp.warningCount} warning policy findings.`,
          bullets: comp.violations.slice(0, 4).map((v) => ({
            priority: v.severity === 'critical' ? 'critical' : 'high',
            title: v.title,
            recommendation: v.remediationHint,
            affectedNodeIds: v.affectedNodeIds,
            estimatedImpact: `Resolves ${v.ruleCode}`,
          })),
        },
        reliability: {
          score: Math.max(20, 100 - perf.bottleneckCount * 18 - spofNodeIds.length * 8),
          summary: `Modelled availability ${perf.availabilityPct}% with ${perf.bottleneckCount} saturated node(s).`,
          bullets: spofNodeIds.slice(0, 3).map((nodeId) => ({
            priority: 'high',
            title: `Eliminate single point of failure on ${nodeId}`,
            recommendation: 'Scale replicas to at least 2 for production high availability.',
            affectedNodeIds: [nodeId],
            estimatedImpact: '+0.4% availability headroom',
            patch: { targetNodeId: nodeId, setReplicas: 2 },
          })),
        },
        costOptimization: {
          score: Math.max(25, 100 - digest.regionalBudgetAlerts.length * 20),
          summary: `Monthly baseline spend across ${digest.regionalBudgetAlerts.length} alerted region(s).`,
          bullets: digest.regionalBudgetAlerts.slice(0, 3).map((alert) => ({
            priority: 'high',
            title: `Rebalance regional spend in ${alert.region}`,
            recommendation: 'Shift excess replicas or adjust regional allocation caps.',
            affectedNodeIds: [],
            estimatedImpact: `Addresses ${alert.region} cap overage`,
          })),
        },
      };

      return normalizeHealthScorePayload(raw, request.blueprint, modelId);
    },

    async proposeMcpArchitecturePatch(
      request: McpArchitecturePatchRequest,
    ): Promise<McpPatchProposal> {
      const perf = request.performanceSummary ?? evaluatePerformance(request.blueprint, 3200);
      const bottlenecks = perf.nodeMetrics
        .filter((m) => m.status !== 'nominal')
        .slice(0, 3);
      const scaleAdjustments = bottlenecks.map((m) => {
        const node = request.blueprint.nodes.find((n) => n.id === m.nodeId);
        return {
          nodeId: m.nodeId,
          replicas: Math.max(2, (node?.replicas ?? 1) + 1),
        };
      });

      return {
        summary:
          scaleAdjustments.length > 0
            ? `Scale ${scaleAdjustments.length} saturated component(s) to restore queueing headroom for: ${request.prompt}`
            : `Topology satisfies current latency targets for: ${request.prompt}`,
        architecturalReasoning:
          `Evaluated ${request.blueprint.nodes.length} nodes at ${perf.targetRps} RPS (P99 ${perf.endToEndP99Ms}ms). ` +
          (scaleAdjustments.length > 0
            ? `Targeting nodes above nominal utilization: ${bottlenecks.map((b) => b.nodeName).join(', ')}.`
            : 'All active nodes operate within nominal queueing utilization bounds.'),
        risksMitigated:
          scaleAdjustments.length > 0
            ? ['Queueing saturation at peak RPS', 'Tail P99 latency degradation']
            : ['Verified baseline availability headroom'],
        nodesToAdd: [],
        edgesToAdd: [],
        scaleAdjustments,
      };
    },

    async synthesizeArchitectureFromSpec(
      request: SpecSynthesisRequest,
    ): Promise<SpecSynthesisResult> {
      const { spec } = request;
      const providers: ArchitectureBlueprint['nodes'][0]['provider'][] =
        spec.preferredProviders.length > 0 ? spec.preferredProviders : ['aws', 'gcp'];
      const primaryProvider = providers[0];
      const secondaryProvider = providers[1] ?? primaryProvider;
      const baseTitle = spec.title.trim() || 'Distributed Service';

      const makeCandidate = (
        strategyLabel: string,
        runtime: 'rust' | 'go' | 'python' | 'managed',
        replicas: number,
        unitCostUsd: number,
        paradigm: ArchitectureBlueprint['paradigm'],
        deploymentStrategy: ArchitectureBlueprint['deploymentStrategy'],
      ): GeneratedArchitectureCandidate => {
        const blueprint: ArchitectureBlueprint = {
          id: `spec-${strategyLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
          name: `${baseTitle} - ${strategyLabel}`,
          subtitle: `${runtime} + ${primaryProvider.toUpperCase()}`,
          paradigm,
          deploymentStrategy,
          description: `Synthesized ${strategyLabel} topology for ${spec.specification.slice(0, 80)}.`,
          tradeoffs: {
            strengths: [`Targets <= ${spec.latencySlaP99Ms}ms P99 at ${spec.targetRps} RPS`],
            constraints: [`Configured with ${replicas} base replica(s) per compute tier`],
          },
          nodes: [
            {
              id: 'n-ingress',
              name: 'API Edge Gateway',
              provider: primaryProvider,
              category: 'ingress',
              serviceType: 'API Gateway',
              runtime: 'managed',
              libraries: ['TLS 1.3'],
              region: 'us-east-1',
              replicas: Math.max(2, replicas),
              cpuCores: 2,
              memoryGb: 4,
              baseLatencyMs: 6,
              maxRpsPerReplica: 4500,
              monthlyCostPerReplica: 65,
              x: 120,
              y: 160,
              tier: 0,
              environmentStage: 'production',
            },
            {
              id: 'n-compute',
              name: `${baseTitle} Core`,
              provider: primaryProvider,
              category: 'compute',
              serviceType: 'Worker Mesh',
              runtime,
              libraries: [runtime === 'rust' ? 'axum' : 'stdlib'],
              region: 'us-east-1',
              replicas,
              cpuCores: 4,
              memoryGb: 8,
              baseLatencyMs: runtime === 'rust' ? 8 : 16,
              maxRpsPerReplica: 2500,
              monthlyCostPerReplica: unitCostUsd,
              x: 420,
              y: 160,
              tier: 1,
              environmentStage: 'production',
            },
            {
              id: 'n-db',
              name: 'Primary State Store',
              provider: secondaryProvider,
              category: 'database',
              serviceType: 'Managed PostgreSQL',
              runtime: 'managed',
              libraries: ['PostgreSQL 16'],
              region: 'europe-west1',
              replicas: 2,
              cpuCores: 4,
              memoryGb: 16,
              baseLatencyMs: 12,
              maxRpsPerReplica: 3000,
              monthlyCostPerReplica: 220,
              x: 720,
              y: 160,
              tier: 2,
              environmentStage: 'production',
            },
          ],
          edges: [
            {
              id: 'e-1',
              source: 'n-ingress',
              target: 'n-compute',
              protocol: runtime === 'rust' ? 'gRPC' : 'HTTP/2',
              sync: true,
              trafficWeight: 1,
              latencyOverheadMs: 3,
            },
            {
              id: 'e-2',
              source: 'n-compute',
              target: 'n-db',
              protocol: 'SQL/TLS',
              sync: true,
              trafficWeight: 1,
              latencyOverheadMs: 5,
            },
          ],
        };
        const perf = evaluatePerformance(blueprint, spec.targetRps);
        const cost = calculateBlueprintCostSummary(blueprint);
        const comp = evaluateCompliance(blueprint);
        const targetAvailability = parseFloat(spec.availabilityTarget.replace('%', '')) || 99.95;
        return {
          id: blueprint.id,
          strategyLabel,
          rationale: `Balances ${runtime} runtime efficiency with ${cost.totalReplicas} active replicas.`,
          requirementFitScore: Math.max(0, Math.min(100, comp.scorePct)),
          estimatedMonthlyCostUsd: cost.totalMonthlyCostUsd,
          estimatedP99Ms: perf.endToEndP99Ms,
          estimatedAvailabilityPct: perf.availabilityPct,
          complianceScorePct: comp.scorePct,
          bottleneckCount: perf.bottleneckCount,
          meetsBudget: cost.totalMonthlyCostUsd <= spec.maxMonthlyBudgetUsd,
          meetsLatencySla: perf.endToEndP99Ms <= spec.latencySlaP99Ms,
          meetsAvailabilitySla: perf.availabilityPct >= targetAvailability,
          blueprint,
        };
      };

      const allCandidates: GeneratedArchitectureCandidate[] = [
        makeCandidate(
          'Low-Latency Performance Mesh',
          'rust',
          3,
          140,
          'microservices',
          'Active-Active Multi-Cloud',
        ),
        makeCandidate(
          'Cost-Optimized Managed & Serverless',
          'go',
          2,
          95,
          'serverless',
          'Canary Serverless',
        ),
        makeCandidate(
          'High-Resilience Fault-Isolated Topology',
          'python',
          3,
          115,
          'event-driven',
          'Immutable Event Mesh',
        ),
      ];

      const limit = request.maxCandidates ?? 3;
      return {
        candidates: allCandidates.slice(0, Math.max(1, limit)),
        modelUsed: modelId,
        generatedAt: new Date().toISOString(),
      };
    },
  };
}
