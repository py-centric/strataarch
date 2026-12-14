import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArchitectureBlueprint,
  CloudImportResult,
  CloudOAuthProvider,
  CloudProviderConnectionStatus,
} from '../types/architecture';
import {
  attachCloudOAuthToken,
  disconnectCloudProvider,
  fetchCloudOAuthUrl,
  fetchCloudSyncStatuses,
  importLiveCloudInfrastructure,
  runCloudResourceDiscovery,
} from '../services/cloudAndHealthClient';
import {
  CloudResourceDiscoveryReport,
  CloudResourceSuggestion,
} from '../engine/cloudResourceDiscovery';
import { formatUsd } from '../engine/costCalculator';
import { NetworkScanFinding, NetworkScanReport } from '../engine/networkScanEngine';
import { NetworkScanPanel } from './NetworkScanPanel';
import { RegionalWorldMapPanel } from './RegionalWorldMapPanel';
import {
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  DownloadCloud,
  ExternalLink,
  KeyRound,
  LogOut,
  Plus,
  Radar,
  RefreshCw,
} from 'lucide-react';

interface CloudProviderSyncViewProps {
  blueprint: ArchitectureBlueprint;
  onImportBlueprint: (result: CloudImportResult, mode: 'merge' | 'replace') => void;
  onAddDiscoveredSuggestions: (
    suggestions: CloudResourceSuggestion[],
    provider: CloudOAuthProvider,
  ) => void;
  onInspectInStudio: () => void;
  networkScanReport: NetworkScanReport | null;
  networkScanLoading: boolean;
  networkScanError: string | null;
  appliedScanFindingIds: string[];
  onRunNetworkScan: (
    providerFilter: CloudOAuthProvider | 'all',
    scopeOverrides?: Partial<Record<CloudOAuthProvider, string>>,
  ) => void;
  onApplyScanFinding: (finding: NetworkScanFinding) => void;
  onApplyAllScanFindings: (findings: NetworkScanFinding[]) => void;
}

interface ProviderCardMeta {
  provider: CloudOAuthProvider;
  title: string;
  consoleName: string;
  scopeFieldLabel: string;
  scopePlaceholder: string;
  cliTokenCommand: string;
  servicesDiscoveredText: string;
}

const PROVIDER_CARDS: ProviderCardMeta[] = [
  {
    provider: 'aws',
    title: 'Amazon Web Services (AWS)',
    consoleName: 'AWS IAM Identity Center / Cognito OIDC',
    scopeFieldLabel: 'AWS Region',
    scopePlaceholder: 'us-east-1',
    cliTokenCommand: 'OIDC WebIdentity JWT + IAM Role ARN (STS AssumeRoleWithWebIdentity)',
    servicesDiscoveredText: 'EC2, EKS, Lambda, ALB, RDS/Aurora, DynamoDB, S3, SQS/SNS, KMS',
  },
  {
    provider: 'azure',
    title: 'Microsoft Azure',
    consoleName: 'Microsoft Entra ID (OAuth 2.0)',
    scopeFieldLabel: 'Subscription UUID',
    scopePlaceholder: '00000000-0000-0000-0000-000000000000',
    cliTokenCommand:
      'az account get-access-token --resource https://management.azure.com/ --query accessToken -o tsv',
    servicesDiscoveredText: 'AKS, App Service, Front Door, Cosmos DB, Azure SQL, Key Vault, Service Bus',
  },
  {
    provider: 'gcp',
    title: 'Google Cloud Platform (GCP)',
    consoleName: 'Google Cloud Console OAuth 2.0',
    scopeFieldLabel: 'GCP Project ID',
    scopePlaceholder: 'my-production-project',
    cliTokenCommand: 'gcloud auth print-access-token',
    servicesDiscoveredText: 'Cloud Run, GCE Instances, Cloud SQL, Pub/Sub Topics',
  },
];

export const CloudProviderSyncView: React.FC<CloudProviderSyncViewProps> = ({
  blueprint,
  onImportBlueprint,
  onAddDiscoveredSuggestions,
  onInspectInStudio,
  networkScanReport,
  networkScanLoading,
  networkScanError,
  appliedScanFindingIds,
  onRunNetworkScan,
  onApplyScanFinding,
  onApplyAllScanFindings,
}) => {
  const redirectUri = useMemo(() => `${window.location.origin}/auth/cloud-callback`, []);

  const [statuses, setStatuses] = useState<CloudProviderConnectionStatus[]>([]);
  const [loadingStatus, setLoadingStatus] = useState<boolean>(true);
  const [copiedUri, setCopiedUri] = useState<boolean>(false);
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');

  const [expandedTokenProvider, setExpandedTokenProvider] = useState<CloudOAuthProvider | null>(
    null,
  );
  const [tokenDrafts, setTokenDrafts] = useState<Record<CloudOAuthProvider, string>>({
    aws: '',
    azure: '',
    gcp: '',
  });
  const [awsRoleArnDraft, setAwsRoleArnDraft] = useState<string>('');
  const [scopeDrafts, setScopeDrafts] = useState<Record<CloudOAuthProvider, string>>({
    aws: 'us-east-1',
    azure: '',
    gcp: '',
  });

  const [busyProvider, setBusyProvider] = useState<CloudOAuthProvider | null>(null);
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastImportResult, setLastImportResult] = useState<CloudImportResult | null>(null);

  // Cloud Resource Discovery (Read-Only Scan) State
  const [discoveryProvider, setDiscoveryProvider] = useState<CloudOAuthProvider>('aws');
  const [discoveryReport, setDiscoveryReport] = useState<CloudResourceDiscoveryReport | null>(null);
  const [discoveryLoading, setDiscoveryLoading] = useState<boolean>(false);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [selectedSuggestionIds, setSelectedSuggestionIds] = useState<string[]>([]);
  const [addedSuggestionIds, setAddedSuggestionIds] = useState<string[]>([]);

  const loadStatuses = useCallback(async () => {
    setLoadingStatus(true);
    try {
      const data = await fetchCloudSyncStatuses(redirectUri);
      setStatuses(data.providers);
      setScopeDrafts((prev) => {
        const next = { ...prev };
        for (const p of data.providers) {
          if (p.defaultScopeId && !next[p.provider]) {
            next[p.provider] = p.defaultScopeId;
          }
        }
        return next;
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Unable to load cloud sync status.',
      });
    } finally {
      setLoadingStatus(false);
    }
  }, [redirectUri]);

  useEffect(() => {
    loadStatuses();
  }, [loadStatuses]);

  // Listen for OAuth 2.0 popup postMessage completion
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const origin = event.origin || '';
      if (
        origin !== window.location.origin &&
        !origin.endsWith('.run.app') &&
        !origin.includes('localhost')
      ) {
        return;
      }
      if (event.data?.type === 'CLOUD_OAUTH_SUCCESS') {
        const prov = String(event.data?.provider ?? '').toUpperCase();
        setFeedback({
          kind: 'success',
          message: `${prov || 'Cloud'} OAuth 2.0 authentication completed. Ready to import live infrastructure.`,
        });
        loadStatuses();
      } else if (event.data?.type === 'CLOUD_OAUTH_ERROR') {
        setFeedback({
          kind: 'error',
          message: String(event.data?.message || 'Cloud OAuth popup reported an error.'),
        });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [loadStatuses]);

  const statusByProvider = useMemo(
    () => new Map(statuses.map((s) => [s.provider, s])),
    [statuses],
  );

  const connectedProviders = useMemo(
    () => statuses.filter((s) => s.connected).map((s) => s.provider),
    [statuses],
  );

  // Keep discoveryProvider aligned with an active authenticated provider when one connects
  useEffect(() => {
    if (connectedProviders.length > 0 && !connectedProviders.includes(discoveryProvider)) {
      setDiscoveryProvider(connectedProviders[0]);
    }
  }, [connectedProviders, discoveryProvider]);

  const handleCopyRedirectUri = async () => {
    try {
      await navigator.clipboard.writeText(redirectUri);
      setCopiedUri(true);
      window.setTimeout(() => setCopiedUri(false), 2000);
    } catch {
      setCopiedUri(false);
    }
  };

  const handlePopupOAuthConnect = async (provider: CloudOAuthProvider) => {
    setBusyProvider(provider);
    setFeedback(null);
    try {
      const { url } = await fetchCloudOAuthUrl(provider, redirectUri);
      const authWindow = window.open(url, 'cloud_oauth_popup', 'width=600,height=700');
      if (!authWindow) {
        setFeedback({
          kind: 'error',
          message:
            'Popup window was blocked by the browser. Allow popups for this site or attach a CLI OAuth token below.',
        });
      }
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to start OAuth popup flow.',
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleRunResourceDiscovery = async (providerOverride?: CloudOAuthProvider) => {
    const target = providerOverride ?? discoveryProvider;
    setDiscoveryProvider(target);
    setDiscoveryLoading(true);
    setDiscoveryError(null);

    try {
      const { report } = await runCloudResourceDiscovery({
        provider: target,
        blueprint,
        scopeId: scopeDrafts[target].trim() || undefined,
      });
      setDiscoveryReport(report);
      setAddedSuggestionIds([]);
      setSelectedSuggestionIds(report.suggestedAdditions.map((s) => s.suggestionId));
    } catch (err) {
      setDiscoveryError(
        err instanceof Error ? err.message : 'Read-only cloud resource discovery failed.',
      );
    } finally {
      setDiscoveryLoading(false);
    }
  };

  const handleToggleSuggestionSelection = (suggestionId: string) => {
    setSelectedSuggestionIds((prev) =>
      prev.includes(suggestionId)
        ? prev.filter((id) => id !== suggestionId)
        : [...prev, suggestionId],
    );
  };

  const handleAddSingleSuggestion = (suggestion: CloudResourceSuggestion) => {
    if (!discoveryReport) return;
    onAddDiscoveredSuggestions([suggestion], discoveryReport.provider);
    setAddedSuggestionIds((prev) =>
      prev.includes(suggestion.suggestionId) ? prev : [...prev, suggestion.suggestionId],
    );
    setSelectedSuggestionIds((prev) => prev.filter((id) => id !== suggestion.suggestionId));
  };

  const handleAddSelectedSuggestions = () => {
    if (!discoveryReport) return;
    const toAdd = discoveryReport.suggestedAdditions.filter(
      (s) =>
        selectedSuggestionIds.includes(s.suggestionId) &&
        !addedSuggestionIds.includes(s.suggestionId),
    );
    if (toAdd.length === 0) return;
    onAddDiscoveredSuggestions(toAdd, discoveryReport.provider);
    const newlyAdded = toAdd.map((s) => s.suggestionId);
    setAddedSuggestionIds((prev) => Array.from(new Set([...prev, ...newlyAdded])));
    setSelectedSuggestionIds((prev) => prev.filter((id) => !newlyAdded.includes(id)));
  };

  const handleAttachCliToken = async (e: React.FormEvent, provider: CloudOAuthProvider) => {
    e.preventDefault();
    const rawToken = tokenDrafts[provider].trim();
    if (!rawToken) {
      setFeedback({
        kind: 'error',
        message: `Enter a valid ${provider.toUpperCase()} OAuth Bearer / OIDC token before verifying.`,
      });
      return;
    }

    setBusyProvider(provider);
    setFeedback(null);
    try {
      const result = await attachCloudOAuthToken({
        provider,
        accessToken: rawToken,
        scopeId: scopeDrafts[provider].trim() || undefined,
        roleArn: provider === 'aws' ? awsRoleArnDraft.trim() || undefined : undefined,
      });

      setTokenDrafts((prev) => ({ ...prev, [provider]: '' }));
      setExpandedTokenProvider(null);
      if (result.defaultScope) {
        setScopeDrafts((prev) => ({ ...prev, [provider]: result.defaultScope }));
      }
      setFeedback({
        kind: 'success',
        message: `Verified ${provider.toUpperCase()} OAuth session (${result.accountLabel}) in server memory.`,
      });
      await loadStatuses();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'OAuth token verification failed.',
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleDisconnect = async (provider: CloudOAuthProvider) => {
    setBusyProvider(provider);
    setFeedback(null);
    try {
      await disconnectCloudProvider(provider);
      setFeedback({
        kind: 'success',
        message: `Disconnected ${provider.toUpperCase()} and cleared server-side OAuth credentials.`,
      });
      await loadStatuses();
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Failed to disconnect provider.',
      });
    } finally {
      setBusyProvider(null);
    }
  };

  const handleImportLiveState = async (provider: CloudOAuthProvider) => {
    setBusyProvider(provider);
    setFeedback(null);
    try {
      const result = await importLiveCloudInfrastructure({
        provider,
        blueprint,
        scopeId: scopeDrafts[provider].trim() || undefined,
        importMode,
      });
      setLastImportResult(result);
      onImportBlueprint(result, importMode);
      setFeedback({
        kind: 'success',
        message: `Imported ${result.importedNodesCount} live ${provider.toUpperCase()} resources (${result.inferredEdgesCount} inferred links) into StrataArch.`,
      });
    } catch (err) {
      setFeedback({
        kind: 'error',
        message: err instanceof Error ? err.message : 'Live infrastructure import failed.',
      });
    } finally {
      setBusyProvider(null);
    }
  };

  return (
    <div
      data-testid="cloud-provider-sync-view"
      className="h-full overflow-y-auto bg-slate-50 dark:bg-slate-950 p-6 space-y-6"
    >
      {/* Top Control Header & OAuth Redirect URI Bar */}
      <section className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <h1 className="text-xl font-bold font-display text-slate-900 dark:text-slate-100">
              Automated Cloud Provider Sync · OAuth 2.0 Live Discovery
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Authenticate securely with AWS, Azure, and GCP via OAuth 2.0 popup or verified CLI
              OAuth Bearer tokens. Tokens stay exclusively in server memory while live cloud
              resources map directly into <strong>{blueprint.name}</strong>.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Import Mode Segmented Control */}
            <div
              role="group"
              aria-label="Blueprint Import Mode"
              className="flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700"
            >
              <button
                type="button"
                onClick={() => setImportMode('merge')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  importMode === 'merge'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Merge into Blueprint
              </button>
              <button
                type="button"
                onClick={() => setImportMode('replace')}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                  importMode === 'replace'
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Replace Blueprint
              </button>
            </div>

            <button
              type="button"
              onClick={loadStatuses}
              disabled={loadingStatus}
              aria-label="Refresh OAuth connection status"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loadingStatus ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {/* Exact OAuth Callback URI Reference */}
        <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <span className="font-medium text-slate-700 dark:text-slate-300">
              Authorized OAuth Redirect URI:
            </span>
            <code
              data-testid="oauth-redirect-uri-code"
              className="px-2.5 py-1 rounded bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-slate-900 dark:text-slate-100 truncate max-w-full"
            >
              {redirectUri}
            </code>
          </div>

          <button
            type="button"
            onClick={handleCopyRedirectUri}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
          >
            {copiedUri ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedUri ? 'Copied Redirect URI' : 'Copy Redirect URI'}</span>
          </button>
        </div>
      </section>

      {/* Inline Feedback Banner */}
      {feedback && (
        <section
          role="status"
          data-testid="cloud-sync-feedback"
          className={`rounded-lg border p-4 flex items-start gap-2.5 text-xs ${
            feedback.kind === 'error'
              ? 'border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-300'
              : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
          }`}
        >
          {feedback.kind === 'error' ? (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <div className="flex-1">{feedback.message}</div>
        </section>
      )}

      {/* Interactive Regional Map View Overlaying Deployed Nodes onto Geographic World Map */}
      <RegionalWorldMapPanel
        blueprint={blueprint}
        discoveryReport={discoveryReport}
        onInspectInStudio={onInspectInStudio}
      />

      {/* 3 Cloud Provider OAuth & Discovery Columns */}
      <section className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-start">
        {PROVIDER_CARDS.map((card) => {
          const st = statusByProvider.get(card.provider);
          const connected = Boolean(st?.connected);
          const oauthReady = Boolean(st?.oauthClientConfigured);
          const isBusy = busyProvider === card.provider;
          const tokenOpen = expandedTokenProvider === card.provider;

          return (
            <div
              key={card.provider}
              data-testid={`cloud-provider-card-${card.provider}`}
              className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 divide-y divide-slate-200 dark:divide-slate-800"
            >
              {/* Provider Header & Status */}
              <div className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5">
                    <div className="flex items-center gap-2">
                      <Cloud className="w-4 h-4 text-sky-500 shrink-0" />
                      <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {card.title}
                      </h2>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {card.consoleName}
                    </div>
                  </div>

                  {connected && (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDisconnect(card.provider)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline whitespace-nowrap shrink-0"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Disconnect</span>
                    </button>
                  )}
                </div>

                {/* Unboxed Status Line */}
                <div className="text-xs font-mono tabular-nums">
                  {connected ? (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      Authenticated · {st?.accountLabel}
                    </span>
                  ) : oauthReady ? (
                    <span className="text-sky-600 dark:text-sky-400">
                      Not Connected · OAuth Client Ready
                    </span>
                  ) : (
                    <span className="text-slate-500 dark:text-slate-400">
                      Not Connected · Attach OAuth Token or Set{' '}
                      {(st?.missingEnvVars ?? []).join(' / ')}
                    </span>
                  )}
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  Discovers: {card.servicesDiscoveredText}
                </p>

                {/* OAuth Authentication Controls */}
                <div className="pt-1 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    data-testid={`oauth-popup-btn-${card.provider}`}
                    disabled={isBusy}
                    onClick={() => handlePopupOAuthConnect(card.provider)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-60 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>{connected ? 'Re-Authenticate OAuth' : 'Sign in with OAuth Popup'}</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`toggle-token-form-${card.provider}`}
                    onClick={() =>
                      setExpandedTokenProvider((prev) =>
                        prev === card.provider ? null : card.provider,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 transition-colors whitespace-nowrap shrink-0"
                  >
                    <KeyRound className="w-3.5 h-3.5" />
                    <span>Attach OAuth Token</span>
                  </button>
                </div>
              </div>

              {/* Expandable Direct CLI OAuth Token Attachment Form */}
              {tokenOpen && (
                <form
                  onSubmit={(e) => handleAttachCliToken(e, card.provider)}
                  data-testid={`token-form-${card.provider}`}
                  className="p-5 space-y-3 bg-slate-50/70 dark:bg-slate-950/50 text-xs"
                >
                  <div className="text-slate-600 dark:text-slate-400">
                    Generate a short-lived token locally ({' '}
                    <code className="font-mono text-slate-800 dark:text-slate-200">
                      {card.cliTokenCommand}
                    </code>{' '}
                    ) and verify it on the server:
                  </div>

                  {card.provider === 'aws' && (
                    <div>
                      <label
                        htmlFor="aws-role-arn-input"
                        className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                      >
                        AWS IAM Role ARN (STS AssumeRoleWithWebIdentity)
                      </label>
                      <input
                        id="aws-role-arn-input"
                        type="text"
                        placeholder="arn:aws:iam::123456789012:role/StrataArchReadOnly"
                        value={awsRoleArnDraft}
                        onChange={(e) => setAwsRoleArnDraft(e.target.value)}
                        className="w-full px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor={`oauth-token-input-${card.provider}`}
                      className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                    >
                      {card.provider === 'aws'
                        ? 'OIDC WebIdentity Token (JWT)'
                        : 'OAuth 2.0 Bearer Access Token'}
                    </label>
                    <input
                      id={`oauth-token-input-${card.provider}`}
                      type="password"
                      autoComplete="off"
                      placeholder="Paste short-lived OAuth Bearer token..."
                      value={tokenDrafts[card.provider]}
                      onChange={(e) =>
                        setTokenDrafts((prev) => ({
                          ...prev,
                          [card.provider]: e.target.value,
                        }))
                      }
                      className="w-full px-3 py-2 rounded bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setExpandedTokenProvider(null)}
                      className="px-3 py-1.5 rounded border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
                    >
                      Cancel
                    </button>
                    <button
                      type="submit"
                      data-testid={`verify-token-btn-${card.provider}`}
                      disabled={isBusy}
                      className="px-3.5 py-1.5 rounded bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium hover:opacity-90 disabled:opacity-60 transition-opacity whitespace-nowrap shrink-0"
                    >
                      {isBusy ? 'Verifying...' : 'Verify & Connect'}
                    </button>
                  </div>
                </form>
              )}

              {/* Target Scope & Live Import Action */}
              <div className="p-5 space-y-3 text-xs">
                <div>
                  <label
                    htmlFor={`scope-input-${card.provider}`}
                    className="block font-medium text-slate-700 dark:text-slate-300 mb-1"
                  >
                    {card.scopeFieldLabel}
                  </label>
                  <input
                    id={`scope-input-${card.provider}`}
                    type="text"
                    placeholder={card.scopePlaceholder}
                    value={scopeDrafts[card.provider]}
                    onChange={(e) =>
                      setScopeDrafts((prev) => ({
                        ...prev,
                        [card.provider]: e.target.value,
                      }))
                    }
                    className="w-full px-3 py-2 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    data-testid={`discover-resources-btn-${card.provider}`}
                    disabled={!connected || isBusy || discoveryLoading}
                    onClick={() => void handleRunResourceDiscovery(card.provider)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg border border-sky-500/45 bg-sky-50 dark:bg-sky-950/40 hover:bg-sky-100 dark:hover:bg-sky-900/50 disabled:opacity-45 disabled:pointer-events-none text-sky-700 dark:text-sky-300 font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <Radar className="w-3.5 h-3.5" />
                    <span>Discover New</span>
                  </button>

                  <button
                    type="button"
                    data-testid={`import-live-infra-btn-${card.provider}`}
                    disabled={!connected || isBusy}
                    onClick={() => handleImportLiveState(card.provider)}
                    className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:pointer-events-none text-white font-semibold transition-colors whitespace-nowrap shrink-0"
                  >
                    <DownloadCloud className="w-3.5 h-3.5" />
                    <span>
                      {isBusy ? 'Importing...' : `Import ${card.provider.toUpperCase()}`}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </section>

      {/* Cloud Resource Discovery: Read-Only Scan for Unmapped Running Resources */}
      <section
        data-testid="cloud-resource-discovery-panel"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
      >
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5 max-w-2xl">
            <div className="flex items-center gap-2">
              <Radar className="w-4 h-4 text-sky-500 shrink-0" />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Cloud Resource Discovery · Read-Only Unmapped Resource Scan
              </h2>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              Scans the currently authenticated cloud provider using read-only APIs to detect running
              infrastructure not yet modeled in <strong>{blueprint.name}</strong> and suggests
              selectable additions.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <label htmlFor="discovery-provider-select" className="sr-only">
              Select authenticated provider for read-only discovery scan
            </label>
            <select
              id="discovery-provider-select"
              data-testid="discovery-provider-select"
              value={discoveryProvider}
              onChange={(e) => setDiscoveryProvider(e.target.value as CloudOAuthProvider)}
              className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-900 dark:text-slate-100"
            >
              {PROVIDER_CARDS.map((p) => {
                const isAuth = Boolean(statusByProvider.get(p.provider)?.connected);
                return (
                  <option key={p.provider} value={p.provider}>
                    {p.provider.toUpperCase()} {isAuth ? '(Authenticated)' : '(Not connected)'}
                  </option>
                );
              })}
            </select>

            <button
              type="button"
              data-testid="run-cloud-discovery-btn"
              disabled={discoveryLoading || !statusByProvider.get(discoveryProvider)?.connected}
              onClick={() => void handleRunResourceDiscovery()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 disabled:opacity-45 disabled:pointer-events-none text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
            >
              <Radar className={`w-3.5 h-3.5 ${discoveryLoading ? 'animate-spin' : ''}`} />
              <span>
                {discoveryLoading
                  ? `Scanning ${discoveryProvider.toUpperCase()}...`
                  : `Scan Running Resources`}
              </span>
            </button>
          </div>
        </div>

        <div className="p-6 space-y-4">
          {discoveryError && (
            <div
              role="alert"
              data-testid="cloud-discovery-error"
              className="p-3.5 rounded-lg border border-rose-500/40 bg-rose-500/10 flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300"
            >
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{discoveryError}</span>
            </div>
          )}

          {!discoveryReport && !discoveryLoading && (
            <div
              data-testid="cloud-discovery-empty-state"
              className="rounded-lg border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/40 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
            >
              <div className="space-y-1">
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {connectedProviders.length > 0
                    ? `Ready to scan ${discoveryProvider.toUpperCase()} (${scopeDrafts[discoveryProvider] || statusByProvider.get(discoveryProvider)?.defaultScopeId || 'default scope'})`
                    : 'Authenticate with AWS, Azure, or GCP above to enable read-only resource discovery'}
                </div>
                <p className="text-slate-600 dark:text-slate-400">
                  Read-only scopes used: AWS ResourceGroupsTaggingAPI (<code>tag:GetResources</code>),
                  Azure ARM Resources List, and GCP Cloud Run / GCE / Cloud SQL / Pub/Sub list APIs.
                  Nothing is modified in your cloud account or blueprint until you approve additions.
                </p>
              </div>
              {connectedProviders.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleRunResourceDiscovery()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 font-medium whitespace-nowrap shrink-0"
                >
                  <Radar className="w-3.5 h-3.5" />
                  <span>Start Read-Only Scan</span>
                </button>
              )}
            </div>
          )}

          {discoveryReport && (
            <div data-testid="cloud-discovery-results" className="space-y-4">
              {/* Discovery Summary KPI Row */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Running Detected ({discoveryReport.provider.toUpperCase()})
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {discoveryReport.totalRunningResources}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400 truncate">
                    Scope: {discoveryReport.scopeLabel}
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Already in Blueprint
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                    {discoveryReport.alreadyInBlueprintCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Matched existing nodes
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Suggested Additions
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-sky-600 dark:text-sky-400">
                    {discoveryReport.suggestedAdditionsCount}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Not yet in active blueprint
                  </div>
                </div>

                <div className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/50">
                  <div className="text-[11px] font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Est. Added Spend
                  </div>
                  <div className="mt-1 text-lg font-bold font-mono tabular-nums text-slate-900 dark:text-slate-100">
                    {formatUsd(discoveryReport.estimatedAddedMonthlyCostUsd)}/mo
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    If all suggestions added
                  </div>
                </div>
              </div>

              {discoveryReport.suggestedAdditions.length === 0 ? (
                <div className="p-4 rounded-lg border border-emerald-500/35 bg-emerald-500/10 flex items-center gap-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>
                    All {discoveryReport.totalRunningResources} detected{' '}
                    {discoveryReport.provider.toUpperCase()} resources in{' '}
                    <strong>{discoveryReport.scopeLabel}</strong> are already modeled in{' '}
                    <strong>{blueprint.name}</strong>.
                  </span>
                </div>
              ) : (
                <div className="space-y-3">
                  {/* Bulk Selection Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div className="flex items-center gap-3">
                      <span className="font-semibold text-slate-800 dark:text-slate-200">
                        Potential Blueprint Additions ({discoveryReport.suggestedAdditions.length})
                      </span>
                      <span className="font-mono tabular-nums text-[11px] text-slate-500 dark:text-slate-400">
                        {selectedSuggestionIds.length} selected · {addedSuggestionIds.length} added
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      {addedSuggestionIds.length > 0 && (
                        <button
                          type="button"
                          onClick={onInspectInStudio}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 text-xs font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap shrink-0"
                        >
                          <span>Inspect in Studio</span>
                          <ArrowUpRight className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid="discovery-add-selected-btn"
                        disabled={selectedSuggestionIds.length === 0}
                        onClick={handleAddSelectedSuggestions}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 disabled:pointer-events-none text-white text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Selected ({selectedSuggestionIds.length})</span>
                      </button>
                    </div>
                  </div>

                  {/* Suggested Additions Table */}
                  <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                          <th className="py-2.5 pl-4 pr-2 w-8">
                            <span className="sr-only">Select</span>
                          </th>
                          <th className="py-2.5 px-3">Running Resource</th>
                          <th className="py-2.5 px-3">Mapped Blueprint Type</th>
                          <th className="py-2.5 px-3">Region &amp; Links</th>
                          <th className="py-2.5 px-3 text-right">Est. Cost</th>
                          <th className="py-2.5 pl-3 pr-4 text-right">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                        {discoveryReport.suggestedAdditions.map((item) => {
                          const isAdded = addedSuggestionIds.includes(item.suggestionId);
                          const isChecked = selectedSuggestionIds.includes(item.suggestionId);
                          const tagPairs = Object.entries(item.proposedNode.metadataTags ?? {});
                          return (
                            <tr
                              key={item.suggestionId}
                              data-testid={`discovery-suggestion-row-${item.suggestionId}`}
                              className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40"
                            >
                              <td className="py-3 pl-4 pr-2 align-top">
                                <input
                                  type="checkbox"
                                  aria-label={`Select ${item.proposedNode.name}`}
                                  disabled={isAdded}
                                  checked={isChecked}
                                  onChange={() => handleToggleSuggestionSelection(item.suggestionId)}
                                  className="mt-0.5 rounded border-slate-300 dark:border-slate-700 text-sky-600 focus:ring-sky-500"
                                />
                              </td>
                              <td className="py-3 px-3 align-top">
                                <div className="font-semibold text-slate-900 dark:text-slate-100">
                                  {item.proposedNode.name}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.resource.nativeType}
                                </div>
                                {tagPairs.length > 0 && (
                                  <div className="mt-1 font-mono text-[10px] text-sky-700 dark:text-sky-400">
                                    {tagPairs
                                      .slice(0, 3)
                                      .map(([k, v]) => `${k}=${v}`)
                                      .join(' · ')}
                                  </div>
                                )}
                              </td>
                              <td className="py-3 px-3 align-top">
                                <div className="text-slate-800 dark:text-slate-200 font-medium">
                                  {item.proposedNode.serviceType}
                                </div>
                                <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                                  {item.proposedNode.category} · {item.proposedNode.runtime} ·{' '}
                                  {item.proposedNode.replicas}x
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top font-mono text-[11px] text-slate-600 dark:text-slate-400">
                                <div>{item.proposedNode.region}</div>
                                <div className="text-slate-500 dark:text-slate-500">
                                  +{item.suggestedEdges.length} inferred link
                                  {item.suggestedEdges.length === 1 ? '' : 's'}
                                </div>
                              </td>
                              <td className="py-3 px-3 align-top text-right font-mono tabular-nums font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
                                {formatUsd(item.estimatedMonthlyCostUsd)}/mo
                              </td>
                              <td className="py-3 pl-3 pr-4 align-top text-right whitespace-nowrap">
                                {isAdded ? (
                                  <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-medium">
                                    <CheckCircle2 className="w-3.5 h-3.5" />
                                    Added
                                  </span>
                                ) : (
                                  <button
                                    type="button"
                                    data-testid={`discovery-add-btn-${item.suggestionId}`}
                                    onClick={() => handleAddSingleSuggestion(item)}
                                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-medium transition-colors whitespace-nowrap shrink-0"
                                  >
                                    <Plus className="w-3 h-3" />
                                    <span>Add to Blueprint</span>
                                  </button>
                                )}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {discoveryReport.matchedExisting.length > 0 && (
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono">
                  Already modeled ({discoveryReport.matchedExisting.length}):{' '}
                  {discoveryReport.matchedExisting
                    .slice(0, 6)
                    .map((m) => m.resourceName)
                    .join(', ')}
                  {discoveryReport.matchedExisting.length > 6
                    ? ` +${discoveryReport.matchedExisting.length - 6} more`
                    : ''}
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      {/* Network Scan: Crawl Connected Cloud Providers for Orphaned Resources & Unlinked Dependencies */}
      <NetworkScanPanel
        report={networkScanReport}
        loading={networkScanLoading}
        error={networkScanError}
        connectedProviders={connectedProviders}
        appliedFindingIds={appliedScanFindingIds}
        onRunScan={(providerFilter) => onRunNetworkScan(providerFilter, scopeDrafts)}
        onApplyFinding={onApplyScanFinding}
        onApplyAllFindings={onApplyAllScanFindings}
        onInspectInCanvas={onInspectInStudio}
      />

      {/* Discovered Resources Audit Table (after live import) */}
      {lastImportResult && (
        <section
          data-testid="cloud-import-results-table"
          className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
        >
          <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Imported {lastImportResult.provider.toUpperCase()} Infrastructure ·{' '}
                {lastImportResult.scopeLabel}
              </h2>
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums mt-0.5">
                {lastImportResult.importedNodesCount} of {lastImportResult.discoveredCount} resources
                synced ({lastImportResult.importMode}) · +{lastImportResult.inferredEdgesCount}{' '}
                inferred links
              </div>
            </div>

            <button
              type="button"
              onClick={onInspectInStudio}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
            >
              <span>Inspect Imported Topology in Studio</span>
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-2.5 px-6 font-medium">Resource Name</th>
                  <th className="py-2.5 px-4 font-medium">Native Cloud Type</th>
                  <th className="py-2.5 px-4 font-medium">Region</th>
                  <th className="py-2.5 px-6 font-medium text-right">Replicas</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {lastImportResult.resources.map((res) => (
                  <tr
                    key={`${res.provider}-${res.externalId}`}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/50"
                  >
                    <td className="py-2.5 px-6 font-medium text-slate-900 dark:text-slate-100">
                      {res.name}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {res.nativeType}
                    </td>
                    <td className="py-2.5 px-4 font-mono text-slate-600 dark:text-slate-400">
                      {res.region}
                    </td>
                    <td className="py-2.5 px-6 font-mono tabular-nums text-right text-slate-900 dark:text-slate-100">
                      {res.replicaCount ?? 2}x
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
};
