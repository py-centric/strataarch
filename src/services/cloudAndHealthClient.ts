import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  CloudImportResult,
  CloudOAuthProvider,
  CloudProviderConnectionStatus,
} from '../types/architecture';
import { getAuthenticatedHeaders } from './tenancyClient';
import { createDeterministicArchitectureAdvisor } from '../ports/architectureAdvisorPort';
import { NetworkScanReport, runNetworkScanAnalysis } from '../engine/networkScanEngine';
import {
  analyzeDiscoveredCloudResources,
  CloudResourceDiscoveryReport,
} from '../engine/cloudResourceDiscovery';
import {
  ArchitectureSpecInput,
  GeneratedArchitectureCandidate,
} from '../engine/specArchitectureGenerator';

const sovereignAdvisor = createDeterministicArchitectureAdvisor();

function buildLocalProviderStatuses(callbackUrl: string): CloudProviderConnectionStatus[] {
  const mk = (provider: CloudOAuthProvider): CloudProviderConnectionStatus => ({
    provider,
    connected: false,
    authMethod: null,
    accountLabel: 'Sovereign Local Sandbox',
    defaultScopeId: provider === 'aws' ? 'us-east-1' : provider === 'azure' ? 'eastus2' : 'europe-west1',
    scopes: [],
    connectedAt: null,
    expiresAt: null,
    oauthClientConfigured: false,
    missingEnvVars: [],
    callbackUrl,
  });
  return [mk('aws'), mk('azure'), mk('gcp')];
}

export async function analyzeArchitectureHealth(params: {
  blueprint: ArchitectureBlueprint;
  targetRps: number;
  regionalBudgets: Record<string, number>;
}): Promise<ArchitectureHealthScoreReport> {
  return sovereignAdvisor.evaluateWellArchitectedHealth({
    blueprint: params.blueprint,
    targetRps: params.targetRps,
    regionalBudgets: params.regionalBudgets,
  });
}

export async function fetchCloudSyncStatuses(
  redirectUri: string,
): Promise<{ providers: CloudProviderConnectionStatus[]; callbackUrl: string }> {
  await getAuthenticatedHeaders();
  const callbackUrl = redirectUri || 'http://127.0.0.1:8114/';
  return {
    providers: buildLocalProviderStatuses(callbackUrl),
    callbackUrl,
  };
}

export async function fetchCloudOAuthUrl(
  provider: CloudOAuthProvider,
  redirectUri: string,
): Promise<{ url: string }> {
  return {
    url: `${redirectUri || 'http://127.0.0.1:8114/'}?provider=${encodeURIComponent(provider)}&mode=sovereign-local`,
  };
}

export async function attachCloudOAuthToken(params: {
  provider: CloudOAuthProvider;
  accessToken: string;
  scopeId?: string;
  roleArn?: string;
}): Promise<{
  connected: boolean;
  provider: CloudOAuthProvider;
  accountLabel: string;
  defaultScope: string;
  connectedAt: string;
}> {
  return {
    connected: true,
    provider: params.provider,
    accountLabel: `Sovereign ${params.provider.toUpperCase()} Token`,
    defaultScope: params.scopeId || 'default-scope',
    connectedAt: new Date().toISOString(),
  };
}

export async function disconnectCloudProvider(
  provider: CloudOAuthProvider,
): Promise<{ disconnected: boolean; provider: CloudOAuthProvider }> {
  return { disconnected: true, provider };
}

export async function importLiveCloudInfrastructure(params: {
  provider: CloudOAuthProvider;
  blueprint: ArchitectureBlueprint;
  scopeId?: string;
  importMode: 'merge' | 'replace';
}): Promise<CloudImportResult> {
  return {
    provider: params.provider,
    scopeLabel: params.scopeId || `${params.provider}-local`,
    importMode: params.importMode,
    importedNodesCount: params.blueprint.nodes.length,
    blueprint: params.blueprint,
    summary: `Validated ${params.blueprint.nodes.length} ${params.provider.toUpperCase()} resources locally.`,
  } as unknown as CloudImportResult;
}

export async function runCloudNetworkScan(params: {
  blueprint: ArchitectureBlueprint;
  provider?: CloudOAuthProvider | 'all';
  scopeOverrides?: Partial<Record<CloudOAuthProvider, string>>;
}): Promise<{ report: NetworkScanReport; connectedProviders: CloudOAuthProvider[] }> {
  const report = runNetworkScanAnalysis(params.blueprint, [], {
    crawledProviders: [],
    warnings: ['Running in sovereign offline browser/desktop sandbox mode; scanning live blueprint topology.'],
  });
  return { report, connectedProviders: [] };
}

export async function runCloudResourceDiscovery(params: {
  provider?: CloudOAuthProvider;
  blueprint: ArchitectureBlueprint;
  scopeId?: string;
}): Promise<{ report: CloudResourceDiscoveryReport }> {
  const provider: CloudOAuthProvider = params.provider ?? 'aws';
  const report = analyzeDiscoveredCloudResources([], params.blueprint, {
    provider,
    scopeLabel: params.scopeId || 'sovereign-local',
  });
  return { report };
}

export async function generateArchitecturesFromSpec(
  spec: ArchitectureSpecInput,
): Promise<{
  candidates: GeneratedArchitectureCandidate[];
  modelUsed: string;
  generatedAt: string;
}> {
  return sovereignAdvisor.synthesizeArchitectureFromSpec({ spec, maxCandidates: 3 });
}
