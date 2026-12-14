export type DeploymentEnvironment = 'aws' | 'azure' | 'gcp' | 'on-prem' | 'hybrid';

export type LanguageRuntime =
  | 'python'
  | 'rust'
  | 'typescript'
  | 'javascript'
  | 'html'
  | 'css'
  | 'go'
  | 'cpp'
  | 'lean4'
  | 'java'
  | 'kotlin'
  | 'csharp'
  | 'ruby'
  | 'php'
  | 'sql'
  | 'managed';

export type SoftwareParadigm =
  | 'microservices'
  | 'serverless'
  | 'event-driven'
  | 'monolithic'
  | 'oop'
  | 'functional';

export type NodeCategory =
  | 'ingress'
  | 'compute'
  | 'messaging'
  | 'database'
  | 'storage'
  | 'observability'
  | 'security';

export type EdgeProtocol =
  | 'HTTP/2'
  | 'gRPC'
  | 'EventStream'
  | 'WireGuard'
  | 'SQL/TLS'
  | 'OTLP';

export type DeploymentStrategy =
  | 'Active-Active Multi-Cloud'
  | 'Blue-Green Hybrid'
  | 'Canary Serverless'
  | 'Rolling Modular'
  | 'Immutable Event Mesh';

export type EnvironmentStage = 'production' | 'staging' | 'development';

export interface ArchNode {
  id: string;
  name: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  serviceType: string;
  runtime: LanguageRuntime;
  libraries: string[];
  region: string;
  replicas: number;
  cpuCores: number;
  memoryGb: number;
  baseLatencyMs: number;
  maxRpsPerReplica: number;
  monthlyCostPerReplica: number;
  x: number;
  y: number;
  tier: 0 | 1 | 2 | 3;
  environmentStage?: EnvironmentStage;
  availabilityZone?: string;
  metadataTags?: Record<string, string>;
  created_at?: string;
  last_updated?: string;
}

export interface ArchEdge {
  id: string;
  source: string;
  target: string;
  protocol: EdgeProtocol;
  sync: boolean;
  trafficWeight: number;
  latencyOverheadMs: number;
}

export interface ArchitectureBlueprint {
  id: string;
  name: string;
  subtitle: string;
  paradigm: SoftwareParadigm;
  deploymentStrategy: DeploymentStrategy;
  description: string;
  tradeoffs: {
    strengths: string[];
    constraints: string[];
  };
  nodes: ArchNode[];
  edges: ArchEdge[];
}

export interface ComponentCatalogItem {
  key: string;
  name: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  serviceType: string;
  runtime: LanguageRuntime;
  libraries: string[];
  defaultRegion: string;
  replicas: number;
  cpuCores: number;
  memoryGb: number;
  baseLatencyMs: number;
  maxRpsPerReplica: number;
  monthlyCostPerReplica: number;
  tier: 0 | 1 | 2 | 3;
}

export interface NodeTelemetryMetrics {
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  incomingRps: number;
  capacityRps: number;
  utilization: number;
  p50Ms: number;
  p95Ms: number;
  p99Ms: number;
  errorRate: number;
  monthlyCostUsd: number;
  status: 'nominal' | 'elevated' | 'bottleneck';
}

export interface TraceSpan {
  spanId: string;
  nodeId: string;
  serviceName: string;
  operation: string;
  startOffsetMs: number;
  durationMs: number;
  provider: DeploymentEnvironment;
  status: 'ok' | 'degraded' | 'critical';
}

export interface OptimizationSuggestion {
  id: string;
  targetNodeId: string;
  severity: 'high' | 'medium' | 'low';
  title: string;
  rationale: string;
  estimatedLatencyDeltaMs: number;
  estimatedCostDeltaUsd: number;
  actionType: 'scale_replicas' | 'upgrade_protocol_grpc' | 'inject_read_cache' | 'rust_worker_offload';
}

export interface PerformanceReport {
  targetRps: number;
  endToEndP50Ms: number;
  endToEndP95Ms: number;
  endToEndP99Ms: number;
  availabilityPct: number;
  totalMonthlyCostUsd: number;
  criticalPathNodeIds: string[];
  bottleneckCount: number;
  nodeMetrics: NodeTelemetryMetrics[];
  traceSpans: TraceSpan[];
  suggestions: OptimizationSuggestion[];
  providerCostSplit: Record<DeploymentEnvironment, number>;
}

export interface RepoFileNode {
  path: string;
  language:
    | 'python'
    | 'rust'
    | 'typescript'
    | 'javascript'
    | 'html'
    | 'css'
    | 'go'
    | 'cpp'
    | 'lean4'
    | 'java'
    | 'kotlin'
    | 'csharp'
    | 'ruby'
    | 'php'
    | 'sql'
    | 'hcl'
    | 'yaml'
    | 'markdown'
    | 'dot';
  summary: string;
  content: string;
}

export interface McpPatchProposal {
  summary: string;
  architecturalReasoning: string;
  risksMitigated: string[];
  nodesToAdd: Array<{
    name: string;
    provider: DeploymentEnvironment;
    category: NodeCategory;
    serviceType: string;
    runtime: LanguageRuntime;
    libraries: string[];
    region: string;
    replicas: number;
  }>;
  edgesToAdd: Array<{
    sourceNameOrId: string;
    targetNameOrId: string;
    protocol: EdgeProtocol;
  }>;
  scaleAdjustments: Array<{
    nodeId: string;
    replicas: number;
  }>;
}

export type ComplianceSeverity = 'critical' | 'warning';

export type ComplianceRuleCode =
  | 'ENV-001'
  | 'NET-002'
  | 'HA-003'
  | 'SEC-004'
  | 'DATA-005';

export interface ComplianceViolation {
  id: string;
  ruleCode: ComplianceRuleCode;
  severity: ComplianceSeverity;
  title: string;
  description: string;
  remediationHint: string;
  affectedNodeIds: string[];
  affectedEdgeIds: string[];
}

export interface ComplianceReport {
  scorePct: number;
  status: 'compliant' | 'warning' | 'non-compliant';
  criticalCount: number;
  warningCount: number;
  violations: ComplianceViolation[];
  violationsByNodeId: Record<string, ComplianceViolation[]>;
  violatingEdgeIds: string[];
}

export interface BulkInventoryPatch {
  replicas?: number;
  tier?: 0 | 1 | 2 | 3;
  region?: string;
  environmentStage?: EnvironmentStage;
}

export interface TenantProjectRecord {
  id: string;
  tenantId: string;
  name: string;
  environment: EnvironmentStage;
  updatedAt: string;
  updatedBy: string;
  blueprint: ArchitectureBlueprint;
}

export interface TenantOrganization {
  id: string;
  name: string;
  slug: string;
  complianceTier: 'SOC2-Type-II' | 'PCI-DSS' | 'ISO-27001';
  role: 'owner' | 'architect' | 'viewer';
  projectCount: number;
}

export interface WorkspaceSessionInfo {
  sessionId: string;
  userId: string;
  email: string;
  displayName: string;
  authMode: 'workspace-session' | 'authenticated';
  issuedAt: string;
  expiresAt: string;
  activeTenantId: string;
  activeProjectId: string;
}

export type TimelineEventKind = 'created' | 'updated';

export interface DeploymentTimelineEvent {
  id: string;
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  serviceType: string;
  region: string;
  tier: 0 | 1 | 2 | 3;
  replicas: number;
  monthlyCostUsd: number;
  kind: TimelineEventKind;
  timestampIso: string;
  timestampMs: number;
  createdAtIso: string;
  lastUpdatedIso: string;
  summary: string;
}

export interface NodeTimelineSpan {
  nodeId: string;
  nodeName: string;
  provider: DeploymentEnvironment;
  category: NodeCategory;
  serviceType: string;
  region: string;
  tier: 0 | 1 | 2 | 3;
  replicas: number;
  monthlyCostUsd: number;
  createdAtIso: string;
  createdAtMs: number;
  lastUpdatedIso: string;
  lastUpdatedMs: number;
  wasUpdatedAfterCreation: boolean;
  createdOffsetPct: number;
  updatedOffsetPct: number;
  isProvisionedAtCutoff: boolean;
  isUpdatedAtCutoff: boolean;
}

export interface TimelineMilestonePoint {
  timestampMs: number;
  timestampIso: string;
  activeNodeCount: number;
  activeReplicas: number;
  cumulativeMonthlyCostUsd: number;
  eventCountAtPoint: number;
}

export interface DeploymentTimelineReport {
  minTimestampMs: number;
  maxTimestampMs: number;
  cutoffTimestampMs: number;
  cutoffTimestampIso: string;
  spanDurationMs: number;
  totalProvisionedAtCutoff: number;
  totalUpdatedAtCutoff: number;
  pendingFutureNodesCount: number;
  activeReplicasAtCutoff: number;
  monthlyCostAtCutoffUsd: number;
  events: DeploymentTimelineEvent[];
  eventsUpToCutoff: DeploymentTimelineEvent[];
  nodeSpans: NodeTimelineSpan[];
  milestones: TimelineMilestonePoint[];
}

export type WellArchitectedPillar = 'security' | 'reliability' | 'cost-optimization';

export interface WellArchitectedActionPatch {
  targetNodeId: string;
  setReplicas?: number;
  setEnvironmentStage?: EnvironmentStage;
  setRegion?: string;
}

export interface WellArchitectedBullet {
  id: string;
  pillar: WellArchitectedPillar;
  priority: 'critical' | 'high' | 'medium';
  title: string;
  recommendation: string;
  affectedNodeIds: string[];
  estimatedImpact: string;
  patch?: WellArchitectedActionPatch;
}

export interface WellArchitectedPillarEvaluation {
  pillar: WellArchitectedPillar;
  label: string;
  score: number;
  summary: string;
  bullets: WellArchitectedBullet[];
}

export interface ArchitectureHealthScoreReport {
  evaluatedAt: string;
  modelUsed: string;
  blueprintId: string;
  blueprintName: string;
  overallScore: number;
  postureLabel: 'Well-Architected' | 'Needs Hardening' | 'Critical Risk';
  executiveSummary: string;
  pillars: {
    security: WellArchitectedPillarEvaluation;
    reliability: WellArchitectedPillarEvaluation;
    costOptimization: WellArchitectedPillarEvaluation;
  };
}

export type CloudOAuthProvider = 'aws' | 'azure' | 'gcp';

export interface CloudProviderConnectionStatus {
  provider: CloudOAuthProvider;
  connected: boolean;
  authMethod: 'oauth-popup' | 'oauth-token' | null;
  accountLabel: string | null;
  defaultScopeId: string | null;
  scopes: string[];
  connectedAt: string | null;
  expiresAt: string | null;
  oauthClientConfigured: boolean;
  missingEnvVars: string[];
  callbackUrl: string;
}

export interface DiscoveredCloudResource {
  externalId: string;
  name: string;
  provider: CloudOAuthProvider;
  nativeType: string;
  region: string;
  replicaCount?: number;
  runtimeHint?: LanguageRuntime;
  environmentStage?: EnvironmentStage;
  tags?: Record<string, string>;
  createdAtIso?: string;
  updatedAtIso?: string;
}

export interface CloudImportResult {
  provider: CloudOAuthProvider;
  scopeLabel: string;
  importMode: 'merge' | 'replace';
  discoveredCount: number;
  importedNodesCount: number;
  inferredEdgesCount: number;
  resources: DiscoveredCloudResource[];
  blueprint: ArchitectureBlueprint;
}



