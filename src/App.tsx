import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArchitectureBlueprint,
  ArchitectureHealthScoreReport,
  ArchNode,
  BulkInventoryPatch,
  CloudImportResult,
  CloudOAuthProvider,
  ComplianceViolation,
  ComponentCatalogItem,
  EdgeProtocol,
  EnvironmentStage,
  OptimizationSuggestion,
  WellArchitectedBullet,
} from './types/architecture';
import { ARCHITECTURE_TEMPLATES } from './engine/catalogAndTemplates';
import {
  applyOptimizationToBlueprint,
  EdgeFaultMap,
} from './engine/performanceModel';
import {
  applyResourceConstraintMitigation,
  ConstraintEnforcementMode,
  ConstraintWaiver,
  evaluateResourceConstraints,
  NodeConstraintEvaluation,
} from './engine/resourceConstraintsEngine';
import {
  buildChaosPresetFaults,
  ChaosPresetId,
  simulateNetworkLatency,
} from './engine/networkLatencySimulator';
import {
  applyBulkInventoryUpdate,
  evaluateCompliance,
  remediateComplianceViolation,
} from './engine/complianceEngine';
import {
  hardenAllSecurityHotspots,
  hardenSecurityHotspot,
  SecurityHotspot,
} from './engine/complianceAndSecurityEngine';
import { hardenDataComplianceBlueprint } from './engine/dataComplianceEngine';
import { runSmartForceLayout } from './engine/smartLayoutEngine';
import {
  applyCanvasBulkNodePatch,
  CanvasBulkNodePatch,
} from './engine/canvasSelectionAndTelemetry';
import { CatalogSidebar } from './components/CatalogSidebar';
import { Canvas2DEditor } from './components/Canvas2DEditor';
import { Spatial3DView } from './components/Spatial3DView';
import { NodeAndCodePanel, RightPanelTab } from './components/NodeAndCodePanel';
import { InventoryPanelView } from './components/InventoryPanelView';
import { DeploymentTimelineView } from './components/DeploymentTimelineView';
import { RepoAndArchifyView } from './components/RepoAndArchifyView';
import { TelemetryLabView } from './components/TelemetryLabView';
import { TemplatesLibraryView } from './components/TemplatesLibraryView';
import { CliAndMcpView } from './components/CliAndMcpView';
import { WellArchitectedHealthView } from './components/WellArchitectedHealthView';
import { CloudProviderSyncView } from './components/CloudProviderSyncView';
import { GlobalSearchBar } from './components/GlobalSearchBar';
import { NightModeControl } from './components/NightModeControl';
import { TenancyWorkspaceModal } from './components/TenancyWorkspaceModal';
import { ExportBlueprintModal } from './components/ExportBlueprintModal';
import { NetworkScanPanel } from './components/NetworkScanPanel';
import { useBlueprintHistory } from './hooks/useBlueprintHistory';
import {
  createDefaultNightModeConfig,
  NightModeScheduleConfig,
  resolveThemeSchedule,
} from './engine/nightModeSchedule';
import { GlobalSearchMatch } from './engine/globalBlueprintSearch';
import {
  calculateBlueprintCostSummary,
  DEFAULT_REGIONAL_BUDGETS,
  formatUsd,
} from './engine/costCalculator';
import { stampBlueprintNodeTimestamps } from './engine/deploymentTimeline';
import {
  BlueprintVersionSnapshot,
  buildComparableVersions,
  computeBlueprintDiff,
} from './engine/blueprintDiff';
import {
  applyAutoScalingToBlueprint,
  simulateAutoScaling,
} from './engine/autoScaler';
import {
  bootstrapWorkspaceSession,
  createTenantOrganization,
  createTenantProject,
  loginWorkspaceAccount,
  logoutAndStartFreshSession,
  registerWorkspaceAccount,
  saveProjectBlueprint,
  switchTenancyContext,
  TenancyStateSnapshot,
} from './services/tenancyClient';
import { applyWellArchitectedAction } from './engine/wellArchitectedParser';
import {
  applyAllNetworkScanFindings,
  applyNetworkScanFinding,
  NetworkScanFinding,
  NetworkScanReport,
} from './engine/networkScanEngine';
import {
  applyCloudDiscoverySuggestions,
  CloudResourceSuggestion,
} from './engine/cloudResourceDiscovery';
import {
  createQuickCheckpointSnapshot,
  SuggestedNeighborLink,
} from './engine/canvasResourceSuggestions';
import { SpecArchitectView } from './components/SpecArchitectView';
import { analyzeArchitectureHealth, runCloudNetworkScan } from './services/cloudAndHealthClient';
import {
  Activity,
  Building2,
  CheckCircle2,
  CloudCog,
  GitCompare,
  History,
  LayoutTemplate,
  Radar,
  Redo2,
  ShieldAlert,
  Undo2,
  Wand2,
  X,
} from 'lucide-react';

type ActiveSection =
  | 'studio'
  | 'inventory'
  | 'timeline'
  | 'health'
  | 'cloud-sync'
  | 'repo'
  | 'telemetry'
  | 'patterns'
  | 'spec-architect'
  | 'cli-mcp';
type StudioViewportMode = '2d' | 'split' | '3d';

export default function App() {
  const [activeSection, setActiveSection] = useState<ActiveSection>('studio');
  const [viewportMode, setViewportMode] = useState<StudioViewportMode>('2d');
  // Canvas-first default view: full-bleed interactive visual diagram immediately on load
  const [canvasExpanded, setCanvasExpanded] = useState<boolean>(true);
  const [rightPanelTab, setRightPanelTab] = useState<RightPanelTab>('inspector');
  const {
    blueprint,
    pastHistory,
    canUndo,
    canRedo,
    undoCount,
    redoCount,
    undoLabel,
    redoLabel,
    commitBlueprint: rawCommitBlueprint,
    activateProjectScope,
    undo,
    redo,
  } = useBlueprintHistory(ARCHITECTURE_TEMPLATES[0]);

  const commitBlueprint = useCallback(
    (
      nextOrUpdater:
        | ArchitectureBlueprint
        | ((prev: ArchitectureBlueprint) => ArchitectureBlueprint),
      label: string,
      options?: { coalesceKey?: string; coalesceWindowMs?: number },
    ) => {
      rawCommitBlueprint(
        (prev) => {
          const computed =
            typeof nextOrUpdater === 'function' ? nextOrUpdater(prev) : nextOrUpdater;
          return stampBlueprintNodeTimestamps(prev, computed);
        },
        label,
        options,
      );
    },
    [rawCommitBlueprint],
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(
    ARCHITECTURE_TEMPLATES[0].nodes[0]?.id ?? null,
  );
  const [targetRps, setTargetRps] = useState<number>(3200);
  const [autoScaleTargetUtilPct, setAutoScaleTargetUtilPct] = useState<number>(65);
  const [liveAutoScaleEnabled, setLiveAutoScaleEnabled] = useState<boolean>(false);
  const [diffModeActive, setDiffModeActive] = useState<boolean>(false);
  const [savedCheckpoints, setSavedCheckpoints] = useState<BlueprintVersionSnapshot[]>([]);
  const [selectedBaselineId, setSelectedBaselineId] = useState<string>('');
  const [regionalBudgets, setRegionalBudgets] = useState<Record<string, number>>(() => ({
    ...DEFAULT_REGIONAL_BUDGETS,
  }));
  const [nightModeConfig, setNightModeConfig] = useState<NightModeScheduleConfig>(() =>
    createDefaultNightModeConfig(),
  );
  const [scheduleClockMs, setScheduleClockMs] = useState<number>(() => Date.now());
  const [exportModalOpen, setExportModalOpen] = useState<boolean>(false);
  const [tenancyModalOpen, setTenancyModalOpen] = useState<boolean>(false);
  const [tenancySnapshot, setTenancySnapshot] = useState<TenancyStateSnapshot | null>(null);
  const [statusBanner, setStatusBanner] = useState<string | null>(null);
  const [healthReport, setHealthReport] = useState<ArchitectureHealthScoreReport | null>(null);
  const [healthLoading, setHealthLoading] = useState<boolean>(false);
  const [healthError, setHealthError] = useState<string | null>(null);
  const [appliedHealthBulletIds, setAppliedHealthBulletIds] = useState<string[]>([]);
  const [networkScanReport, setNetworkScanReport] = useState<NetworkScanReport | null>(null);
  const [networkScanLoading, setNetworkScanLoading] = useState<boolean>(false);
  const [networkScanError, setNetworkScanError] = useState<string | null>(null);
  const [connectedCloudProviders, setConnectedCloudProviders] = useState<CloudOAuthProvider[]>([]);
  const [appliedScanFindingIds, setAppliedScanFindingIds] = useState<string[]>([]);
  const [networkScanDrawerOpen, setNetworkScanDrawerOpen] = useState<boolean>(false);
  const [edgeFaults, setEdgeFaults] = useState<EdgeFaultMap>({});
  const [simulatedPayloadKb, setSimulatedPayloadKb] = useState<number>(280);
  const [simulatedTransitionsPerSec, setSimulatedTransitionsPerSec] = useState<number>(950);
  const [constraintMode, setConstraintMode] = useState<ConstraintEnforcementMode>('interactive');
  const [constraintWaivers, setConstraintWaivers] = useState<ConstraintWaiver[]>([]);
  const [calmMode, setCalmMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('pycentric_calm_mode') === 'true';
    } catch {
      return false;
    }
  });

  const lastSyncedBlueprintJsonRef = useRef<string>('');
  const bootstrappedRef = useRef<boolean>(false);

  const comparableVersions = useMemo(
    () => buildComparableVersions(blueprint, pastHistory, savedCheckpoints),
    [blueprint, pastHistory, savedCheckpoints],
  );

  const effectiveBaseline = useMemo(
    () =>
      comparableVersions.find((v) => v.id === selectedBaselineId) ??
      comparableVersions[0] ??
      null,
    [comparableVersions, selectedBaselineId],
  );

  const diffReport = useMemo(
    () =>
      effectiveBaseline
        ? computeBlueprintDiff(
            effectiveBaseline.blueprint,
            blueprint,
            effectiveBaseline.label,
            'Current Blueprint',
          )
        : null,
    [effectiveBaseline, blueprint],
  );

  const selectedNodeDiff = useMemo(
    () =>
      diffModeActive && diffReport && selectedNodeId
        ? diffReport.nodesById[selectedNodeId] ?? null
        : null,
    [diffModeActive, diffReport, selectedNodeId],
  );

  const resolvedThemeSchedule = useMemo(
    () => resolveThemeSchedule(nightModeConfig, new Date(scheduleClockMs)),
    [nightModeConfig, scheduleClockMs],
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', resolvedThemeSchedule.darkMode);
    document
      .querySelector('meta[name="color-scheme"]')
      ?.setAttribute('content', resolvedThemeSchedule.darkMode ? 'dark' : 'light');
  }, [resolvedThemeSchedule.darkMode]);

  useEffect(() => {
    document.documentElement.dataset.calm = calmMode ? 'true' : 'false';
    try {
      window.localStorage.setItem('pycentric_calm_mode', String(calmMode));
    } catch {
      // Ignore storage write errors
    }
  }, [calmMode]);

  // Automated sunrise/sunset scheduler: refresh clock periodically and schedule exact transition
  useEffect(() => {
    if (nightModeConfig.mode !== 'auto') return;
    const intervalId = window.setInterval(() => {
      setScheduleClockMs(Date.now());
    }, 30000);

    const msUntilTransition = resolvedThemeSchedule.nextTransitionMs - Date.now();
    let timeoutId: number | undefined;
    if (msUntilTransition > 0 && msUntilTransition <= 24 * 60 * 60 * 1000) {
      timeoutId = window.setTimeout(() => {
        setScheduleClockMs(Date.now());
      }, msUntilTransition + 500);
    }

    return () => {
      window.clearInterval(intervalId);
      if (timeoutId !== undefined) window.clearTimeout(timeoutId);
    };
  }, [nightModeConfig.mode, resolvedThemeSchedule.nextTransitionMs]);

  useEffect(() => {
    if (!selectedNodeId) return;
    const existsInCurrent = blueprint.nodes.some((n) => n.id === selectedNodeId);
    const existsInDiff = Boolean(diffModeActive && diffReport?.nodesById[selectedNodeId]);
    if (!existsInCurrent && !existsInDiff) {
      setSelectedNodeId(blueprint.nodes[0]?.id ?? null);
    }
  }, [blueprint.nodes, diffModeActive, diffReport, selectedNodeId]);

  const applyTenancySnapshot = useCallback(
    (snap: TenancyStateSnapshot) => {
      setTenancySnapshot(snap);
      if (snap.activeProject) {
        const scopeKey = `${snap.session.sessionId}:${snap.activeProject.id}`;
        lastSyncedBlueprintJsonRef.current = JSON.stringify(snap.activeProject.blueprint);
        activateProjectScope(scopeKey, snap.activeProject.blueprint);
        setSelectedNodeId(snap.activeProject.blueprint.nodes[0]?.id ?? null);
      }
    },
    [activateProjectScope],
  );

  useEffect(() => {
    let cancelled = false;
    bootstrapWorkspaceSession()
      .then((snap) => {
        if (cancelled) return;
        bootstrappedRef.current = true;
        applyTenancySnapshot(snap);
      })
      .catch(() => {
        // Keep local blueprint functioning if backend session bootstrap is unreachable
      });
    return () => {
      cancelled = true;
    };
  }, [applyTenancySnapshot]);

  const activeProjectId = tenancySnapshot?.session.activeProjectId ?? '';

  // Persist blueprint mutations to the active tenant project (debounced)
  useEffect(() => {
    if (!bootstrappedRef.current || !activeProjectId) return;
    const serialized = JSON.stringify(blueprint);
    if (serialized === lastSyncedBlueprintJsonRef.current) return;

    const timer = window.setTimeout(() => {
      saveProjectBlueprint(activeProjectId, blueprint)
        .then((savedProject) => {
          lastSyncedBlueprintJsonRef.current = serialized;
          if (!savedProject) return;
          setTenancySnapshot((prev) => {
            if (!prev) return prev;
            return {
              ...prev,
              activeProject:
                prev.activeProject?.id === savedProject.id ? savedProject : prev.activeProject,
              projects: prev.projects.map((p) => (p.id === savedProject.id ? savedProject : p)),
            };
          });
        })
        .catch(() => undefined);
    }, 600);

    return () => window.clearTimeout(timer);
  }, [activeProjectId, blueprint]);

  const costSummary = useMemo(
    () => calculateBlueprintCostSummary(blueprint, regionalBudgets),
    [blueprint, regionalBudgets],
  );

  const handleUpdateRegionalBudget = useCallback((region: string, nextLimitUsd: number) => {
    setRegionalBudgets((prev) => ({
      ...prev,
      [region]: Math.max(0, Number(nextLimitUsd.toFixed(2))),
    }));
  }, []);

  const handleResetRegionalBudgets = useCallback(() => {
    setRegionalBudgets({ ...DEFAULT_REGIONAL_BUDGETS });
  }, []);

  const latencySimReport = useMemo(
    () => simulateNetworkLatency(blueprint, targetRps, edgeFaults),
    [blueprint, targetRps, edgeFaults],
  );

  const perfReport = latencySimReport.simulatedReport;

  const handleChangeEdgeFault = useCallback(
    (edgeId: string, patch: { addedLatencyMs?: number; packetLossPct?: number }) => {
      setEdgeFaults((prev) => {
        const current = prev[edgeId] ?? {
          edgeId,
          addedLatencyMs: 0,
          packetLossPct: 0,
        };
        const nextLatency =
          patch.addedLatencyMs !== undefined ? patch.addedLatencyMs : current.addedLatencyMs;
        const nextLoss =
          patch.packetLossPct !== undefined ? patch.packetLossPct : current.packetLossPct;
        if (nextLatency <= 0 && nextLoss <= 0) {
          const rest = { ...prev };
          delete rest[edgeId];
          return rest;
        }
        return {
          ...prev,
          [edgeId]: {
            edgeId,
            addedLatencyMs: nextLatency,
            packetLossPct: nextLoss,
          },
        };
      });
    },
    [],
  );

  const handleApplyChaosPreset = useCallback(
    (preset: ChaosPresetId) => {
      const next = buildChaosPresetFaults(
        blueprint,
        latencySimReport.baselineReport,
        preset,
      );
      setEdgeFaults(next);
      const labels: Record<ChaosPresetId, string> = {
        'cross-region-spike': 'Injected Cross-Region Latency Spike (+120ms)',
        'packet-loss-storm': 'Injected Packet Loss Storm (8% loss)',
        'wan-brownout': 'Injected Multi-Hop WAN Brownout',
      };
      notify(labels[preset]);
    },
    [blueprint, latencySimReport.baselineReport],
  );

  const handleResetEdgeFaults = useCallback(() => {
    setEdgeFaults({});
    notify('Cleared all simulated network edge faults');
  }, []);

  const autoScaleReport = useMemo(
    () =>
      simulateAutoScaling(blueprint, targetRps, {
        targetUtilization: autoScaleTargetUtilPct / 100,
      }),
    [blueprint, targetRps, autoScaleTargetUtilPct],
  );

  const complianceReport = useMemo(
    () => evaluateCompliance(blueprint),
    [blueprint],
  );

  const constraintsReport = useMemo(
    () =>
      evaluateResourceConstraints(blueprint, perfReport, simulatedPayloadKb, {
        simulatedTransitionsPerSec,
        mode: constraintMode,
        waivers: constraintWaivers,
      }),
    [blueprint, perfReport, simulatedPayloadKb, simulatedTransitionsPerSec, constraintMode, constraintWaivers],
  );

  const handleApplyConstraintMitigation = useCallback(
    (evaluation: NodeConstraintEvaluation) => {
      if (constraintMode === 'diagnostics-only') {
        notify('Constraint Diagnostics Only mode is active; switch to Interactive to auto-mitigate.');
        return;
      }
      commitBlueprint(
        (prev) => applyResourceConstraintMitigation(prev, evaluation),
        `Mitigate ${evaluation.ruleCode} (${evaluation.mitigationLabel})`,
      );
      notify(`Applied ${evaluation.mitigationLabel} on ${evaluation.nodeName}`);
    },
    [commitBlueprint, constraintMode],
  );

  const handleWaiveConstraint = useCallback(
    (nodeId: string, ruleCode: string, reason: string) => {
      setConstraintWaivers((prev) => {
        const filtered = prev.filter((w) => !(w.nodeId === nodeId && w.ruleCode === ruleCode));
        return [...filtered, { nodeId, ruleCode, reason: reason.trim() || 'Architect waiver' }];
      });
      notify(`Waived ${ruleCode} on node ${nodeId}`);
    },
    [],
  );

  const activeTenant = useMemo(() => {
    if (!tenancySnapshot) return null;
    return (
      tenancySnapshot.tenants.find((t) => t.id === tenancySnapshot.session.activeTenantId) ??
      tenancySnapshot.tenants[0] ??
      null
    );
  }, [tenancySnapshot]);

  const notify = (msg: string) => {
    setStatusBanner(msg);
    window.setTimeout(() => {
      setStatusBanner((prev) => (prev === msg ? null : prev));
    }, 3200);
  };

  const handleChangeTargetRps = useCallback(
    (nextRps: number) => {
      setTargetRps(nextRps);
      if (liveAutoScaleEnabled) {
        const sim = simulateAutoScaling(blueprint, nextRps, {
          targetUtilization: autoScaleTargetUtilPct / 100,
        });
        if (sim.recommendations.some((r) => r.replicaDelta !== 0)) {
          commitBlueprint(
            (prev) => applyAutoScalingToBlueprint(prev, sim),
            `Auto-scale replicas for ${nextRps.toLocaleString()} RPS`,
            { coalesceKey: 'live-autoscale-rps', coalesceWindowMs: 1200 },
          );
        }
      }
    },
    [autoScaleTargetUtilPct, blueprint, commitBlueprint, liveAutoScaleEnabled],
  );

  const handleChangeAutoScaleTargetUtilPct = useCallback(
    (nextPct: number) => {
      setAutoScaleTargetUtilPct(nextPct);
      if (liveAutoScaleEnabled) {
        const sim = simulateAutoScaling(blueprint, targetRps, {
          targetUtilization: nextPct / 100,
        });
        if (sim.recommendations.some((r) => r.replicaDelta !== 0)) {
          commitBlueprint(
            (prev) => applyAutoScalingToBlueprint(prev, sim),
            `Auto-scale replicas (${nextPct}% target load)`,
          );
        }
      }
    },
    [blueprint, commitBlueprint, liveAutoScaleEnabled, targetRps],
  );

  const handleToggleLiveAutoScale = useCallback(() => {
    setLiveAutoScaleEnabled((prev) => {
      const next = !prev;
      if (next) {
        const sim = simulateAutoScaling(blueprint, targetRps, {
          targetUtilization: autoScaleTargetUtilPct / 100,
        });
        if (sim.recommendations.some((r) => r.replicaDelta !== 0)) {
          commitBlueprint(
            (bp) => applyAutoScalingToBlueprint(bp, sim),
            `Enable live auto-scaling (${targetRps.toLocaleString()} RPS)`,
          );
        }
        notify('Enabled Live Dynamic Auto-Scaling');
      } else {
        notify('Paused Live Dynamic Auto-Scaling');
      }
      return next;
    });
  }, [autoScaleTargetUtilPct, blueprint, commitBlueprint, targetRps]);

  const handleApplyAllAutoScaling = useCallback(() => {
    const changedCount = autoScaleReport.recommendations.filter(
      (r) => r.replicaDelta !== 0,
    ).length;
    if (changedCount === 0) return;
    commitBlueprint(
      (prev) => applyAutoScalingToBlueprint(prev, autoScaleReport),
      `Auto-scale ${changedCount} component${changedCount === 1 ? '' : 's'} @ ${targetRps.toLocaleString()} RPS`,
    );
    notify(
      `Auto-scaled ${changedCount} component${changedCount === 1 ? '' : 's'} to ${autoScaleReport.recommendedTotalReplicas} total replicas`,
    );
  }, [autoScaleReport, commitBlueprint, targetRps]);

  const handleApplySingleNodeAutoScale = useCallback(
    (nodeId: string) => {
      const rec = autoScaleReport.recommendationsByNodeId[nodeId];
      if (!rec || rec.replicaDelta === 0) return;
      commitBlueprint(
        (prev) => applyAutoScalingToBlueprint(prev, autoScaleReport, nodeId),
        `Auto-scale ${rec.nodeName} to ${rec.recommendedReplicas}x`,
      );
      notify(
        `Scaled ${rec.nodeName} from ${rec.currentReplicas}x to ${rec.recommendedReplicas}x`,
      );
    },
    [autoScaleReport, commitBlueprint],
  );

  const handleSaveCheckpoint = useCallback(() => {
    const { snapshot, checkpointNumber } = createQuickCheckpointSnapshot(
      blueprint,
      savedCheckpoints,
    );
    setSavedCheckpoints((prev) => [snapshot, ...prev]);
    setSelectedBaselineId(snapshot.id);
    setDiffModeActive(true);
    notify(`Saved comparison snapshot #${checkpointNumber}`);
  }, [blueprint, savedCheckpoints]);

  const handleQuickSnapshot = useCallback(() => {
    const { snapshot, checkpointNumber } = createQuickCheckpointSnapshot(
      blueprint,
      savedCheckpoints,
    );
    setSavedCheckpoints((prev) => [snapshot, ...prev]);
    setSelectedBaselineId(snapshot.id);
    notify(
      `Saved Quick Snapshot #${checkpointNumber} (${blueprint.nodes.length} nodes) - ready in Diff checkpoints`,
    );
  }, [blueprint, savedCheckpoints]);

  const handleRestoreRemovedNode = useCallback(
    (removedNode: ArchNode) => {
      commitBlueprint((prev) => {
        if (prev.nodes.some((n) => n.id === removedNode.id)) return prev;
        const nextNodes = [...prev.nodes, structuredClone(removedNode)];
        const nodeIds = new Set(nextNodes.map((n) => n.id));
        const existingEdgeKeys = new Set(
          prev.edges.map((e) => `${e.source}::${e.target}`),
        );
        const restoredEdges = (effectiveBaseline?.blueprint.edges ?? [])
          .filter(
            (e) =>
              (e.source === removedNode.id || e.target === removedNode.id) &&
              nodeIds.has(e.source) &&
              nodeIds.has(e.target) &&
              !existingEdgeKeys.has(`${e.source}::${e.target}`),
          )
          .map((e) => ({ ...e }));
        return {
          ...prev,
          nodes: nextNodes,
          edges: [...prev.edges, ...restoredEdges],
        };
      }, `Restore ${removedNode.name}`);
      setSelectedNodeId(removedNode.id);
      notify(`Restored ${removedNode.name} from baseline`);
    },
    [commitBlueprint, effectiveBaseline],
  );

  const handleAddCatalogComponent = (
    item: ComponentCatalogItem,
    customX?: number,
    customY?: number,
  ) => {
    const newId = `n-${Date.now().toString(36).slice(-5)}`;
    const defaultStage: EnvironmentStage =
      tenancySnapshot?.activeProject?.environment ?? 'production';
    const nowIso = new Date().toISOString();

    let resolvedX = customX ?? 90 + item.tier * 255;
    let resolvedY = customY ?? 90;
    if (customX === undefined && customY === undefined) {
      for (let slot = 0; slot < 12; slot++) {
        const candidateX = 90 + item.tier * 255 + (slot >= 5 ? 40 : 0);
        const candidateY = 90 + (slot % 5) * 112;
        const collides = blueprint.nodes.some(
          (n) => Math.abs(n.x - candidateX) < 204 && Math.abs(n.y - candidateY) < 94,
        );
        if (!collides) {
          resolvedX = candidateX;
          resolvedY = candidateY;
          break;
        }
      }
    }

    const newNode: ArchNode = {
      id: newId,
      name: item.name,
      provider: item.provider,
      category: item.category,
      serviceType: item.serviceType,
      runtime: item.runtime,
      libraries: [...item.libraries],
      region: item.defaultRegion,
      replicas: item.replicas,
      cpuCores: item.cpuCores,
      memoryGb: item.memoryGb,
      baseLatencyMs: item.baseLatencyMs,
      maxRpsPerReplica: item.maxRpsPerReplica,
      monthlyCostPerReplica: item.monthlyCostPerReplica,
      x: resolvedX,
      y: resolvedY,
      tier: item.tier,
      environmentStage: defaultStage,
      created_at: nowIso,
      last_updated: nowIso,
    };

    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: [...prev.nodes, newNode],
      }),
      `Add ${item.name}`,
    );
    setSelectedNodeId(newId);
    notify(`Added ${item.name} (${item.provider.toUpperCase()})`);
  };

  const handleAddSuggestedResource = (
    item: ComponentCatalogItem,
    customX: number,
    customY: number,
    autoLink?: SuggestedNeighborLink | null,
  ) => {
    const newId = `n-${Date.now().toString(36).slice(-5)}`;
    const defaultStage: EnvironmentStage =
      tenancySnapshot?.activeProject?.environment ?? 'production';
    const nowIso = new Date().toISOString();

    const newNode: ArchNode = {
      id: newId,
      name: item.name,
      provider: item.provider,
      category: item.category,
      serviceType: item.serviceType,
      runtime: item.runtime,
      libraries: [...item.libraries],
      region: item.defaultRegion,
      replicas: item.replicas,
      cpuCores: item.cpuCores,
      memoryGb: item.memoryGb,
      baseLatencyMs: item.baseLatencyMs,
      maxRpsPerReplica: item.maxRpsPerReplica,
      monthlyCostPerReplica: item.monthlyCostPerReplica,
      x: customX,
      y: customY,
      tier: item.tier,
      environmentStage: defaultStage,
      created_at: nowIso,
      last_updated: nowIso,
    };

    commitBlueprint((prev) => {
      const nextNodes = [...prev.nodes, newNode];
      if (!autoLink || !prev.nodes.some((n) => n.id === autoLink.neighborNodeId)) {
        return { ...prev, nodes: nextNodes };
      }
      const source =
        autoLink.direction === 'from-neighbor' ? autoLink.neighborNodeId : newId;
      const target =
        autoLink.direction === 'from-neighbor' ? newId : autoLink.neighborNodeId;
      const newEdge = {
        id: `e-${Date.now().toString(36).slice(-4)}`,
        source,
        target,
        protocol: autoLink.protocol,
        sync: autoLink.protocol !== 'EventStream' && autoLink.protocol !== 'OTLP',
        trafficWeight: 0.7,
        latencyOverheadMs: autoLink.protocol === 'HTTP/2' ? 3 : 2,
      };
      return {
        ...prev,
        nodes: nextNodes,
        edges: [...prev.edges, newEdge],
      };
    }, `Add suggested ${item.name}`);

    setSelectedNodeId(newId);
    if (autoLink) {
      notify(
        `Added ${item.name} (${item.provider.toUpperCase()}) linked with ${autoLink.neighborNodeName} via ${autoLink.protocol}`,
      );
    } else {
      notify(`Added ${item.name} (${item.provider.toUpperCase()})`);
    }
  };

  const handleMoveNode = (
    nodeId: string,
    x: number,
    y: number,
    dragSessionKey?: string,
  ) => {
    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, x, y } : n)),
      }),
      'Move component',
      dragSessionKey ? { coalesceKey: dragSessionKey } : undefined,
    );
  };

  const handleMoveNodes = (
    updates: Array<{ id: string; x: number; y: number }>,
    dragSessionKey?: string,
  ) => {
    if (updates.length === 0) return;
    const posById = new Map(updates.map((u) => [u.id, u]));
    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => {
          const hit = posById.get(n.id);
          return hit ? { ...n, x: hit.x, y: hit.y } : n;
        }),
      }),
      `Move ${updates.length} components`,
      dragSessionKey ? { coalesceKey: dragSessionKey } : undefined,
    );
  };

  const handleCanvasBulkConfigure = (nodeIds: string[], patch: CanvasBulkNodePatch) => {
    if (nodeIds.length === 0) return;
    commitBlueprint(
      (prev) => applyCanvasBulkNodePatch(prev, nodeIds, patch),
      `Bulk configure ${nodeIds.length} canvas nodes`,
    );
    const details: string[] = [];
    if (patch.replicas !== undefined) details.push(`${patch.replicas}x replicas`);
    if (patch.environmentStage) details.push(patch.environmentStage);
    if (patch.tier !== undefined) details.push(`Tier ${patch.tier}`);
    if (patch.region) details.push(patch.region);
    if (patch.metadataTag?.key) {
      details.push(`${patch.metadataTag.key}=${patch.metadataTag.value}`);
    }
    notify(
      `Bulk-configured ${nodeIds.length} nodes${details.length > 0 ? ` (${details.join(' · ')})` : ''}`,
    );
  };

  const handleUpdateNode = (
    nodeId: string,
    patch: Partial<ArchNode>,
    fieldKey?: string,
  ) => {
    const targetName = blueprint.nodes.find((n) => n.id === nodeId)?.name ?? 'component';
    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: prev.nodes.map((n) => (n.id === nodeId ? { ...n, ...patch } : n)),
      }),
      `Update ${targetName}`,
      fieldKey
        ? { coalesceKey: `field-${nodeId}-${fieldKey}`, coalesceWindowMs: 800 }
        : undefined,
    );
  };

  const handleApplyBulkInventoryUpdate = (nodeIds: string[], patch: BulkInventoryPatch) => {
    commitBlueprint(
      (prev) => applyBulkInventoryUpdate(prev, nodeIds, patch),
      `Bulk update ${nodeIds.length} components`,
    );
    notify(
      `Updated ${nodeIds.length} component${nodeIds.length === 1 ? '' : 's'} in Inventory`,
    );
  };

  const handleRemediateViolation = (violation: ComplianceViolation) => {
    commitBlueprint(
      (prev) => remediateComplianceViolation(prev, violation),
      `Remediate ${violation.ruleCode}`,
    );
    notify(`Remediated ${violation.ruleCode}: ${violation.title}`);
  };

  const handleHardenDataCompliance = () => {
    commitBlueprint(
      (prev) => hardenDataComplianceBlueprint(prev),
      'Harden data residency & encryption compliance',
    );
    notify(
      'Hardened Data Compliance: bound KMS/CMK keys, SQL/TLS & WireGuard tunnels, and tokenized cross-border transfers',
    );
  };

  const handleConnectNodes = (sourceId: string, targetId: string, protocol: EdgeProtocol) => {
    const exists = blueprint.edges.some((e) => e.source === sourceId && e.target === targetId);
    if (exists) return;
    commitBlueprint(
      (prev) => ({
        ...prev,
        edges: [
          ...prev.edges,
          {
            id: `e-${Date.now().toString(36).slice(-5)}`,
            source: sourceId,
            target: targetId,
            protocol,
            sync: protocol !== 'EventStream' && protocol !== 'OTLP',
            trafficWeight: 0.85,
            latencyOverheadMs: 2,
          },
        ],
      }),
      `Connect ${protocol} link`,
    );
    notify(`Connected link via ${protocol}`);
  };

  const handleDeleteNode = (nodeId: string) => {
    const removedName = blueprint.nodes.find((n) => n.id === nodeId)?.name ?? 'component';
    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => n.id !== nodeId),
        edges: prev.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
      }),
      `Delete ${removedName}`,
    );
    if (selectedNodeId === nodeId) {
      setSelectedNodeId(null);
    }
  };

  const handleDeleteNodes = (nodeIds: string[]) => {
    if (nodeIds.length === 0) return;
    const removeSet = new Set(nodeIds);
    commitBlueprint(
      (prev) => ({
        ...prev,
        nodes: prev.nodes.filter((n) => !removeSet.has(n.id)),
        edges: prev.edges.filter((e) => !removeSet.has(e.source) && !removeSet.has(e.target)),
      }),
      `Delete ${nodeIds.length} selected nodes`,
    );
    if (selectedNodeId && removeSet.has(selectedNodeId)) {
      setSelectedNodeId(null);
    }
    notify(`Deleted ${nodeIds.length} selected nodes`);
  };

  const handleDeleteEdge = (edgeId: string) => {
    commitBlueprint(
      (prev) => ({
        ...prev,
        edges: prev.edges.filter((e) => e.id !== edgeId),
      }),
      'Remove link',
    );
  };

  const handleSmartLayout = () => {
    const result = runSmartForceLayout(blueprint);
    commitBlueprint(
      () => result.blueprint,
      'Smart Layout topology',
    );
    const crossingNote =
      result.crossingsBefore > result.crossingsAfter
        ? ` · crossings ${result.crossingsBefore} → ${result.crossingsAfter}`
        : result.crossingsAfter === 0
          ? ' · 0 edge crossings'
          : '';
    notify(
      `Smart Layout organized ${result.blueprint.nodes.length} components by tier${crossingNote}`,
    );
  };

  const handleAutoLayout = handleSmartLayout;

  const handleHardenHotspot = (hotspot: SecurityHotspot) => {
    commitBlueprint(
      (prev) => hardenSecurityHotspot(prev, hotspot),
      `Harden ${hotspot.code}`,
    );
    notify(`Hardened ${hotspot.code}: ${hotspot.remediationLabel}`);
  };

  const handleHardenAllHotspots = () => {
    const result = hardenAllSecurityHotspots(blueprint);
    if (result.resolvedCount === 0) return;
    commitBlueprint(
      () => result.blueprint,
      `Harden ${result.resolvedCount} security hotspots`,
    );
    notify(
      `Hardened ${result.resolvedCount} security hotspot${result.resolvedCount === 1 ? '' : 's'} across blueprint`,
    );
  };

  const handleApplyOptimization = (suggestion: OptimizationSuggestion) => {
    commitBlueprint(
      (prev) => applyOptimizationToBlueprint(prev, suggestion),
      suggestion.title,
    );
    notify(`Applied optimization: ${suggestion.title}`);
  };

  const handleRunHealthAnalysis = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const report = await analyzeArchitectureHealth({
        blueprint,
        targetRps,
        regionalBudgets,
      });
      setHealthReport(report);
      setAppliedHealthBulletIds([]);
      notify(`Well-Architected Health Score: ${report.overallScore}/100 (${report.postureLabel})`);
    } catch (err) {
      setHealthError(
        err instanceof Error ? err.message : 'Architecture Health Score analysis failed.',
      );
    } finally {
      setHealthLoading(false);
    }
  }, [blueprint, regionalBudgets, targetRps]);

  const handleApplyWellArchitectedBullet = useCallback(
    (bullet: WellArchitectedBullet) => {
      if (!bullet.patch) return;
      commitBlueprint(
        (prev) => applyWellArchitectedAction(prev, bullet),
        `Well-Architected fix: ${bullet.title}`,
      );
      setAppliedHealthBulletIds((prev) =>
        prev.includes(bullet.id) ? prev : [...prev, bullet.id],
      );
      notify(`Applied Well-Architected remediation: ${bullet.title}`);
    },
    [commitBlueprint],
  );

  const handleImportCloudBlueprint = useCallback(
    (result: CloudImportResult, mode: 'merge' | 'replace') => {
      commitBlueprint(
        result.blueprint,
        `${mode === 'replace' ? 'Import' : 'Merge'} ${result.importedNodesCount} ${result.provider.toUpperCase()} cloud resources`,
      );
      if (result.blueprint.nodes[0]) {
        setSelectedNodeId(result.blueprint.nodes[0].id);
      }
      notify(
        `Synced ${result.importedNodesCount} live ${result.provider.toUpperCase()} resources (${result.scopeLabel})`,
      );
    },
    [commitBlueprint],
  );

  const handleRunNetworkScan = useCallback(
    async (
      providerFilter: CloudOAuthProvider | 'all' = 'all',
      scopeOverrides?: Partial<Record<CloudOAuthProvider, string>>,
    ) => {
      setNetworkScanLoading(true);
      setNetworkScanError(null);
      try {
        const res = await runCloudNetworkScan({
          blueprint,
          provider: providerFilter,
          scopeOverrides,
        });
        setNetworkScanReport(res.report);
        setConnectedCloudProviders(res.connectedProviders);
        setAppliedScanFindingIds([]);
        notify(
          `Network Scan found ${res.report.orphanedResourceCount} orphaned & ${res.report.unlinkedDependencyCount} unlinked dependencies`,
        );
      } catch (err: unknown) {
        setNetworkScanError(err instanceof Error ? err.message : 'Network Scan failed.');
      } finally {
        setNetworkScanLoading(false);
      }
    },
    [blueprint],
  );

  const handleApplyNetworkScanFinding = useCallback(
    (finding: NetworkScanFinding) => {
      const applied = applyNetworkScanFinding(blueprint, finding);
      if (applied.addedNodesCount === 0 && applied.addedEdgesCount === 0) {
        setAppliedScanFindingIds((prev) =>
          prev.includes(finding.id) ? prev : [...prev, finding.id],
        );
        return;
      }
      commitBlueprint(
        (prev) => applyNetworkScanFinding(prev, finding).blueprint,
        `Network Scan: ${finding.suggestionLabel}`,
      );
      if (finding.action.type === 'add-node') {
        setSelectedNodeId(finding.action.node.id);
      }
      setAppliedScanFindingIds((prev) =>
        prev.includes(finding.id) ? prev : [...prev, finding.id],
      );
      notify(
        `Added ${applied.addedNodesCount > 0 ? `${applied.addedNodesCount} node` : ''}${
          applied.addedNodesCount > 0 && applied.addedEdgesCount > 0 ? ' + ' : ''
        }${applied.addedEdgesCount > 0 ? `${applied.addedEdgesCount} link${applied.addedEdgesCount === 1 ? '' : 's'}` : ''} from Network Scan`,
      );
    },
    [blueprint, commitBlueprint],
  );

  const handleApplyAllNetworkScanFindings = useCallback(
    (findings: NetworkScanFinding[]) => {
      if (findings.length === 0) return;
      const preview = applyAllNetworkScanFindings(blueprint, findings);
      commitBlueprint(
        (prev) => applyAllNetworkScanFindings(prev, findings).blueprint,
        `Apply ${findings.length} Network Scan suggestions`,
      );
      setAppliedScanFindingIds((prev) => {
        const next = new Set(prev);
        for (const f of findings) next.add(f.id);
        return Array.from(next);
      });
      notify(
        `Applied ${findings.length} Network Scan additions (+${preview.addedNodesCount} nodes, +${preview.addedEdgesCount} links)`,
      );
    },
    [blueprint, commitBlueprint],
  );

  const navItems: Array<{ id: ActiveSection; label: string }> = [
    { id: 'studio', label: 'Studio' },
    { id: 'inventory', label: 'Inventory' },
    { id: 'repo', label: 'Code & Repo' },
    { id: 'telemetry', label: 'Telemetry' },
    { id: 'cli-mcp', label: 'CLI & MCP' },
  ];

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="flex items-center justify-between gap-2 sm:gap-6 px-3 sm:px-6 py-2.5 sm:py-3.5 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0 min-w-0">
        {/* Zone 1: Single text element wordmark */}
        <a
          href="#studio"
          onClick={(e) => {
            e.preventDefault();
            setActiveSection('studio');
          }}
          className="text-base sm:text-lg font-bold tracking-tight font-display text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0"
        >
          StrataArch
        </a>

        {/* Zone 2: 5 concise single-line text navigation links */}
        <nav
          aria-label="Primary Workspace Sections"
          className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-400"
        >
          {navItems.map((item) => {
            const isActive = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`py-1 border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  isActive
                    ? 'border-sky-500 text-slate-900 dark:text-slate-100'
                    : 'border-transparent hover:text-slate-900 dark:hover:text-slate-200 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Global Blueprint Search + Primary Action */}
        <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink">
          <div className="min-w-0 max-w-[140px] sm:max-w-none">
            <GlobalSearchBar
              blueprint={blueprint}
              perfReport={perfReport}
              complianceReport={complianceReport}
              costSummary={costSummary}
              selectedNodeId={selectedNodeId}
              onSelectMatch={(match: GlobalSearchMatch) => {
                setSelectedNodeId(match.node.id);
                setActiveSection('studio');
                setCanvasExpanded(false);
                setRightPanelTab('inspector');
                notify(
                  `Located ${match.node.name} (${match.node.provider.toUpperCase()} · ${match.node.region})`,
                );
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => setExportModalOpen(true)}
            className="px-2.5 sm:px-4 py-1.5 sm:py-2 text-xs font-medium text-white bg-sky-600 hover:bg-sky-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <span className="sm:hidden">Export</span>
            <span className="hidden sm:inline">Export Blueprint</span>
          </button>
        </div>
      </header>

      {/* Mobile Navigation Strip (visible only < md, compact height) */}
      <nav
        aria-label="Mobile Workspace Sections"
        className="flex md:hidden items-center gap-2 px-4 py-2 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-x-auto shrink-0"
      >
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setActiveSection(item.id)}
            className={`px-2.5 py-1 rounded text-xs font-medium whitespace-nowrap shrink-0 ${
              activeSection === item.id
                ? 'bg-sky-600 text-white'
                : 'text-slate-600 dark:text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {/* Contextual Workspace Toolbar below Header */}
      <div className="flex flex-wrap items-center justify-between gap-1.5 px-4 py-1.5 border-b border-slate-200 dark:border-slate-800 bg-slate-100/70 dark:bg-slate-900/60 text-xs shrink-0">
        <div className="flex flex-wrap items-center gap-1.5 min-w-0">
          {/* Multi-Tenant Project & Session Switcher */}
          <button
            type="button"
            data-testid="open-tenancy-modal-btn"
            onClick={() => setTenancyModalOpen(true)}
            className="inline-flex items-center gap-1.5 px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 hover:border-sky-500/60 transition-colors font-medium max-w-[116px] truncate shrink-0"
          >
            <Building2 className="w-3.5 h-3.5 text-sky-500 shrink-0" />
            <span className="truncate">
              {activeTenant ? activeTenant.name : 'Workspace'} /{' '}
              {tenancySnapshot?.activeProject?.name ?? 'Default Project'}
            </span>
          </button>

          <label htmlFor="active-blueprint-select" className="sr-only">
            Switch Reference Architecture Blueprint
          </label>
          <select
            id="active-blueprint-select"
            value={
              ARCHITECTURE_TEMPLATES.some((t) => t.id === blueprint.id) ? blueprint.id : 'custom'
            }
            onChange={(e) => {
              const found = ARCHITECTURE_TEMPLATES.find((t) => t.id === e.target.value);
              if (found) {
                const clone = structuredClone(found);
                commitBlueprint(clone, `Load ${clone.name}`);
                setSelectedNodeId(clone.nodes[0]?.id ?? null);
                notify(`Loaded blueprint: ${clone.name}`);
              }
            }}
            className="px-2 py-1 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-900 dark:text-slate-100 font-medium max-w-[120px] truncate"
          >
            {ARCHITECTURE_TEMPLATES.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
            {!ARCHITECTURE_TEMPLATES.some((t) => t.id === blueprint.id) && (
              <option value="custom">{blueprint.name}</option>
            )}
          </select>

          <button
            type="button"
            data-testid="open-spec-architect-btn"
            onClick={() =>
              setActiveSection((prev) =>
                prev === 'spec-architect' ? 'studio' : 'spec-architect',
              )
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'spec-architect'
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Wand2 className="w-3.5 h-3.5" />
            <span>From Spec</span>
          </button>

          <button
            type="button"
            onClick={() =>
              setActiveSection((prev) => (prev === 'patterns' ? 'studio' : 'patterns'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'patterns'
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <LayoutTemplate className="w-3.5 h-3.5" />
            <span>Patterns</span>
          </button>

          <button
            type="button"
            data-testid="open-timeline-btn"
            aria-label="Deployment Timeline"
            onClick={() =>
              setActiveSection((prev) => (prev === 'timeline' ? 'studio' : 'timeline'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'timeline'
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>Timeline</span>
          </button>

          <button
            type="button"
            data-testid="toolbar-diff-btn"
            aria-pressed={diffModeActive}
            onClick={() => {
              const next = !diffModeActive;
              setDiffModeActive(next);
              if (next) {
                setActiveSection('studio');
                if (viewportMode === '3d') {
                  setViewportMode('split');
                }
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap shrink-0 ${
              diffModeActive
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Diff</span>
          </button>

          <button
            type="button"
            data-testid="open-health-score-btn"
            onClick={() =>
              setActiveSection((prev) => (prev === 'health' ? 'studio' : 'health'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'health'
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <Activity className="w-3.5 h-3.5" />
            <span>
              {healthReport && healthReport.blueprintId === blueprint.id
                ? `Health ${healthReport.overallScore}`
                : 'Health'}
            </span>
          </button>

          <button
            type="button"
            data-testid="open-cloud-sync-btn"
            onClick={() =>
              setActiveSection((prev) => (prev === 'cloud-sync' ? 'studio' : 'cloud-sync'))
            }
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-medium transition-colors whitespace-nowrap shrink-0 ${
              activeSection === 'cloud-sync'
                ? 'bg-sky-600 border-sky-600 text-white'
                : 'bg-white dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-700'
            }`}
          >
            <CloudCog className="w-3.5 h-3.5" />
            <span>Cloud Sync</span>
          </button>

          <div className="flex items-center gap-0.5 rounded bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 px-1 py-0.5 shrink-0">
            <button
              type="button"
              aria-label="Undo architectural change"
              title={
                canUndo
                  ? `Undo: ${undoLabel ?? 'previous change'} (Ctrl+Z)`
                  : 'Nothing to undo'
              }
              disabled={!canUndo}
              onClick={() => {
                const reverted = undoLabel;
                undo();
                if (reverted) notify(`Undid: ${reverted}`);
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
              {undoCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                  ({undoCount})
                </span>
              )}
            </button>
            <span aria-hidden="true" className="text-slate-200 dark:text-slate-700">
              |
            </span>
            <button
              type="button"
              aria-label="Redo architectural change"
              title={
                canRedo
                  ? `Redo: ${redoLabel ?? 'next change'} (Ctrl+Shift+Z)`
                  : 'Nothing to redo'
              }
              disabled={!canRedo}
              onClick={() => {
                const reapplied = redoLabel;
                redo();
                if (reapplied) notify(`Redid: ${reapplied}`);
              }}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-40 disabled:pointer-events-none transition-colors whitespace-nowrap shrink-0"
            >
              <Redo2 className="w-3.5 h-3.5" />
              <span>Redo</span>
              {redoCount > 0 && (
                <span className="font-mono tabular-nums text-[10px] text-slate-500 dark:text-slate-400">
                  ({redoCount})
                </span>
              )}
            </button>
          </div>

          <div className="hidden 2xl:flex items-center gap-1.5 text-slate-500 dark:text-slate-400 font-mono tabular-nums whitespace-nowrap shrink-0">
            <span
              className={
                perfReport.bottleneckCount > 0
                  ? 'text-red-600 dark:text-red-400 font-semibold'
                  : 'text-emerald-600 dark:text-emerald-400'
              }
            >
              P99 {perfReport.endToEndP99Ms}ms
            </span>
            <span aria-hidden="true">·</span>
            <span
              className={
                costSummary.budgetAlerts.length > 0
                  ? 'text-red-600 dark:text-red-400 font-semibold'
                  : 'text-slate-700 dark:text-slate-300 font-medium'
              }
            >
              {formatUsd(costSummary.totalMonthlyCostUsd)}/mo
              {costSummary.budgetAlerts.length > 0 ? ' !' : ''}
            </span>
          </div>

          <button
            type="button"
            data-testid="toolbar-compliance-status-btn"
            onClick={() => {
              setActiveSection('studio');
              setCanvasExpanded(false);
              setRightPanelTab('compliance');
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded border font-mono tabular-nums transition-colors whitespace-nowrap shrink-0 ${
              complianceReport.violations.length > 0
                ? 'bg-rose-500/10 border-rose-500/40 text-rose-600 dark:text-rose-300 hover:bg-rose-500/15'
                : 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/15'
            }`}
          >
            {complianceReport.violations.length > 0 ? (
              <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
            ) : (
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
            )}
            <span>
              {complianceReport.violations.length > 0
                ? `Policy: ${complianceReport.violations.length} flag${
                    complianceReport.violations.length === 1 ? '' : 's'
                  }`
                : 'Policy: Compliant'}
            </span>
          </button>

          {statusBanner && (
            <span className="hidden 2xl:inline text-sky-600 dark:text-sky-400 font-medium max-w-[180px] truncate">
              · {statusBanner}
            </span>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {activeSection === 'studio' && (
            <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-slate-200/80 dark:bg-slate-800 border border-slate-300/60 dark:border-slate-700">
              {(
                [
                  { id: '2d', label: '2D' },
                  { id: 'split', label: 'Split 2D + 3D' },
                  { id: '3d', label: '3D' },
                ] as const
              ).map((mode) => (
                <button
                  key={mode.id}
                  type="button"
                  onClick={() => setViewportMode(mode.id)}
                  className={`px-2 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    viewportMode === mode.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {mode.label}
                </button>
              ))}
            </div>
          )}

          <button
            type="button"
            data-testid="strataarch-calm-toggle"
            aria-pressed={calmMode}
            onClick={() => setCalmMode((c) => !c)}
            className={`px-2 py-1 rounded text-xs font-medium border transition-colors whitespace-nowrap shrink-0 ${
              calmMode
                ? 'bg-emerald-600/20 border-emerald-500/50 text-emerald-300'
                : 'bg-slate-200/70 dark:bg-slate-800 border-slate-300/60 dark:border-slate-700 text-slate-700 dark:text-slate-300'
            }`}
          >
            {calmMode ? 'Calm: On' : 'Calm'}
          </button>

          <NightModeControl
            config={nightModeConfig}
            resolved={resolvedThemeSchedule}
            onChangeConfig={(next) => {
              setNightModeConfig(next);
              setScheduleClockMs(Date.now());
            }}
          />
        </div>
      </div>

      {/* Primary Workspace Viewport */}
      <main className="flex-1 overflow-hidden">
        {activeSection === 'studio' && (
          <div className="flex flex-col lg:flex-row h-full w-full overflow-hidden">
            {!canvasExpanded && (
              <CatalogSidebar onAddComponent={(item) => handleAddCatalogComponent(item)} />
            )}

            <div className="flex-1 flex flex-col h-full min-w-0 overflow-hidden">
              {(viewportMode === '2d' || viewportMode === 'split') && (
                <div
                  className={`${
                    viewportMode === 'split'
                      ? 'h-[54%] border-b border-slate-200 dark:border-slate-800'
                      : 'w-full h-full'
                  } w-full min-w-0 min-h-0`}
                >
                  <Canvas2DEditor
                    blueprint={blueprint}
                    perfReport={perfReport}
                    complianceReport={complianceReport}
                    costSummary={costSummary}
                    constraintsReport={constraintsReport}
                    constraintMode={constraintMode}
                    onChangeConstraintMode={setConstraintMode}
                    simulatedPayloadKb={simulatedPayloadKb}
                    onChangeSimulatedPayloadKb={setSimulatedPayloadKb}
                    simulatedTransitionsPerSec={simulatedTransitionsPerSec}
                    onChangeSimulatedTransitionsPerSec={setSimulatedTransitionsPerSec}
                    onApplyConstraintMitigation={handleApplyConstraintMitigation}
                    onWaiveConstraint={handleWaiveConstraint}
                    diffModeActive={diffModeActive}
                    onToggleDiffMode={() => setDiffModeActive((d) => !d)}
                    diffReport={diffReport}
                    comparableVersions={comparableVersions}
                    selectedBaselineId={effectiveBaseline?.id ?? ''}
                    onSelectBaselineId={setSelectedBaselineId}
                    onSaveCheckpoint={handleSaveCheckpoint}
                    onQuickSnapshot={handleQuickSnapshot}
                    savedCheckpointsCount={savedCheckpoints.length}
                    onRestoreRemovedNode={handleRestoreRemovedNode}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                    onMoveNode={handleMoveNode}
                    onMoveNodes={handleMoveNodes}
                    onBulkConfigureNodes={handleCanvasBulkConfigure}
                    onDeleteNodes={handleDeleteNodes}
                    onDropCatalogItem={handleAddCatalogComponent}
                    onAddSuggestedResource={handleAddSuggestedResource}
                    onConnectNodes={handleConnectNodes}
                    onDeleteNode={handleDeleteNode}
                    onDeleteEdge={handleDeleteEdge}
                    onAutoLayout={handleAutoLayout}
                    onSmartLayout={handleSmartLayout}
                    onHardenHotspot={handleHardenHotspot}
                    onHardenAllHotspots={handleHardenAllHotspots}
                    onHardenDataCompliance={handleHardenDataCompliance}
                    onOpenCompliancePanel={() => {
                      setCanvasExpanded(false);
                      setRightPanelTab('compliance');
                    }}
                    canvasExpanded={canvasExpanded}
                    onToggleCanvasExpanded={() => setCanvasExpanded((v) => !v)}
                    networkScanOpen={networkScanDrawerOpen}
                    onToggleNetworkScan={() => {
                      setNetworkScanDrawerOpen((prev) => {
                        const next = !prev;
                        if (next && !networkScanReport && !networkScanLoading) {
                          void handleRunNetworkScan('all');
                        }
                        return next;
                      });
                    }}
                  />
                </div>
              )}

              {(viewportMode === '3d' || viewportMode === 'split') && (
                <div
                  className={`${
                    viewportMode === 'split' ? 'h-[46%]' : 'w-full h-full'
                  } w-full min-w-0 min-h-0`}
                >
                  <Spatial3DView
                    blueprint={blueprint}
                    perfReport={perfReport}
                    complianceReport={complianceReport}
                    constraintsReport={constraintsReport}
                    selectedNodeId={selectedNodeId}
                    onSelectNode={setSelectedNodeId}
                  />
                </div>
              )}
            </div>

            {networkScanDrawerOpen && (
              <aside
                data-testid="canvas-network-scan-drawer"
                aria-label="Network Scan Drawer"
                className="w-full lg:w-[410px] shrink-0 h-full overflow-y-auto border-l border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-col"
              >
                <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-900 shrink-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-900 dark:text-slate-100">
                    <Radar className="w-3.5 h-3.5 text-sky-500" />
                    <span>Live Network Scan</span>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setNetworkScanDrawerOpen(false);
                        setActiveSection('cloud-sync');
                      }}
                      className="text-[11px] font-medium text-sky-600 dark:text-sky-400 hover:underline whitespace-nowrap"
                    >
                      Cloud Auth
                    </button>
                    <button
                      type="button"
                      aria-label="Close Network Scan drawer"
                      onClick={() => setNetworkScanDrawerOpen(false)}
                      className="p-1 rounded text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-200/70 dark:hover:bg-slate-800"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
                <div className="flex-1 overflow-y-auto">
                  <NetworkScanPanel
                    compact
                    report={networkScanReport}
                    loading={networkScanLoading}
                    error={networkScanError}
                    connectedProviders={connectedCloudProviders}
                    appliedFindingIds={appliedScanFindingIds}
                    onRunScan={(prov) => void handleRunNetworkScan(prov)}
                    onApplyFinding={handleApplyNetworkScanFinding}
                    onApplyAllFindings={handleApplyAllNetworkScanFindings}
                  />
                </div>
              </aside>
            )}

            {!canvasExpanded && !networkScanDrawerOpen && (
              <NodeAndCodePanel
                blueprint={blueprint}
                perfReport={perfReport}
                complianceReport={complianceReport}
                costSummary={costSummary}
                autoScaleReport={autoScaleReport}
                onApplyNodeAutoScale={handleApplySingleNodeAutoScale}
                selectedNodeDiff={selectedNodeDiff}
                onRestoreRemovedNode={handleRestoreRemovedNode}
                regionalBudgets={regionalBudgets}
                onUpdateRegionalBudget={handleUpdateRegionalBudget}
                onResetRegionalBudgets={handleResetRegionalBudgets}
                selectedNodeId={selectedNodeId}
                activeTab={rightPanelTab}
                onChangeTab={setRightPanelTab}
                onSelectNode={setSelectedNodeId}
                onUpdateNode={handleUpdateNode}
                onRemediateViolation={handleRemediateViolation}
                onSyncFromCode={(nextBp, msg) => {
                  commitBlueprint(nextBp, 'Sync architecture from code');
                  notify(msg);
                }}
              />
            )}
          </div>
        )}

        {activeSection === 'inventory' && (
          <InventoryPanelView
            blueprint={blueprint}
            complianceReport={complianceReport}
            onUpdateNode={handleUpdateNode}
            onApplyBulkUpdate={handleApplyBulkInventoryUpdate}
            onInspectNodeInStudio={(nodeId) => {
              setSelectedNodeId(nodeId);
              setActiveSection('studio');
              setCanvasExpanded(false);
              const hasViol = (complianceReport.violationsByNodeId[nodeId]?.length ?? 0) > 0;
              setRightPanelTab(hasViol ? 'compliance' : 'inspector');
            }}
          />
        )}

        {activeSection === 'timeline' && (
          <DeploymentTimelineView
            blueprint={blueprint}
            selectedNodeId={selectedNodeId}
            onInspectNodeInStudio={(nodeId) => {
              setSelectedNodeId(nodeId);
              setActiveSection('studio');
              setCanvasExpanded(false);
              setRightPanelTab('inspector');
            }}
          />
        )}

        {activeSection === 'health' && (
          <WellArchitectedHealthView
            blueprint={blueprint}
            perfReport={perfReport}
            complianceReport={complianceReport}
            costSummary={costSummary}
            report={healthReport}
            loading={healthLoading}
            error={healthError}
            appliedBulletIds={appliedHealthBulletIds}
            onRunAnalysis={handleRunHealthAnalysis}
            onApplyBulletFix={handleApplyWellArchitectedBullet}
            onInspectNodeInStudio={(nodeId) => {
              setSelectedNodeId(nodeId);
              setActiveSection('studio');
              setCanvasExpanded(false);
              setRightPanelTab('inspector');
            }}
          />
        )}

        {activeSection === 'cloud-sync' && (
          <CloudProviderSyncView
            blueprint={blueprint}
            onImportBlueprint={handleImportCloudBlueprint}
            onAddDiscoveredSuggestions={(suggestions: CloudResourceSuggestion[], provider) => {
              const applied = applyCloudDiscoverySuggestions(blueprint, suggestions);
              if (applied.addedNodesCount === 0) {
                notify(`Selected ${provider.toUpperCase()} resources are already present in the blueprint.`);
                return;
              }
              commitBlueprint(
                applied.blueprint,
                `Add ${applied.addedNodesCount} discovered ${provider.toUpperCase()} resource${applied.addedNodesCount === 1 ? '' : 's'}`,
              );
              const firstAdded = suggestions[0]?.proposedNode.id;
              if (firstAdded) setSelectedNodeId(firstAdded);
              notify(
                `Added ${applied.addedNodesCount} discovered ${provider.toUpperCase()} resource${applied.addedNodesCount === 1 ? '' : 's'} (+${applied.addedEdgesCount} inferred link${applied.addedEdgesCount === 1 ? '' : 's'})`,
              );
            }}
            onInspectInStudio={() => setActiveSection('studio')}
            networkScanReport={networkScanReport}
            networkScanLoading={networkScanLoading}
            networkScanError={networkScanError}
            appliedScanFindingIds={appliedScanFindingIds}
            onRunNetworkScan={(prov, scopes) => void handleRunNetworkScan(prov, scopes)}
            onApplyScanFinding={handleApplyNetworkScanFinding}
            onApplyAllScanFindings={handleApplyAllNetworkScanFindings}
          />
        )}

        {activeSection === 'repo' && (
          <RepoAndArchifyView
            blueprint={blueprint}
            onLoadScannedBlueprint={(scannedBp) => {
              commitBlueprint(scannedBp, `Scan ${scannedBp.name}`);
              setSelectedNodeId(scannedBp.nodes[0]?.id ?? null);
              setActiveSection('studio');
              notify(`Synthesized ${scannedBp.nodes.length} components from codebase scan`);
            }}
          />
        )}

        {activeSection === 'telemetry' && (
          <TelemetryLabView
            blueprint={blueprint}
            perfReport={perfReport}
            costSummary={costSummary}
            latencySimReport={latencySimReport}
            onChangeEdgeFault={handleChangeEdgeFault}
            onApplyChaosPreset={handleApplyChaosPreset}
            onResetEdgeFaults={handleResetEdgeFaults}
            targetRps={targetRps}
            onChangeRps={handleChangeTargetRps}
            onApplyOptimization={handleApplyOptimization}
            autoScaleReport={autoScaleReport}
            autoScaleTargetUtilPct={autoScaleTargetUtilPct}
            onChangeAutoScaleTargetUtilPct={handleChangeAutoScaleTargetUtilPct}
            liveAutoScaleEnabled={liveAutoScaleEnabled}
            onToggleLiveAutoScale={handleToggleLiveAutoScale}
            onApplyAllAutoScaling={handleApplyAllAutoScaling}
            onApplySingleNodeAutoScale={handleApplySingleNodeAutoScale}
          />
        )}

        {activeSection === 'patterns' && (
          <TemplatesLibraryView
            activeBlueprintId={blueprint.id}
            onSelectTemplate={(tpl) => {
              commitBlueprint(tpl, `Load pattern: ${tpl.name}`);
              setSelectedNodeId(tpl.nodes[0]?.id ?? null);
              setActiveSection('studio');
              notify(`Loaded pattern: ${tpl.name}`);
            }}
          />
        )}

        {activeSection === 'spec-architect' && (
          <SpecArchitectView
            currentBlueprint={blueprint}
            onLoadCandidate={(candidateBp, nextRps) => {
              setDiffModeActive(false);
              setTargetRps(nextRps);
              commitBlueprint(candidateBp, `Load spec architecture: ${candidateBp.name}`);
              setSelectedNodeId(candidateBp.nodes[0]?.id ?? null);
              setActiveSection('studio');
              notify(`Loaded generated architecture: ${candidateBp.name}`);
            }}
            onCompareCandidateInDiff={(candidateBp, nextRps) => {
              const { snapshot } = createQuickCheckpointSnapshot(blueprint, savedCheckpoints);
              setSavedCheckpoints((prev) => [snapshot, ...prev]);
              setSelectedBaselineId(snapshot.id);
              setTargetRps(nextRps);
              commitBlueprint(candidateBp, `Compare spec architecture: ${candidateBp.name}`);
              setSelectedNodeId(candidateBp.nodes[0]?.id ?? null);
              setDiffModeActive(true);
              if (viewportMode === '3d') {
                setViewportMode('split');
              }
              setActiveSection('studio');
              notify(`Comparing ${candidateBp.name} against previous baseline`);
            }}
          />
        )}

        {activeSection === 'cli-mcp' && (
          <CliAndMcpView
            blueprint={blueprint}
            perfReport={perfReport}
            targetRps={targetRps}
            onUpdateBlueprint={(nextBp) => {
              commitBlueprint(nextBp, 'CLI / MCP architecture update');
              notify('Updated live architecture from CLI / MCP');
            }}
            onUpdateRps={handleChangeTargetRps}
          />
        )}
      </main>

      {/* Multi-Project Tenancy & Session Modal */}
      <TenancyWorkspaceModal
        open={tenancyModalOpen}
        onClose={() => setTenancyModalOpen(false)}
        session={tenancySnapshot?.session ?? null}
        tenants={tenancySnapshot?.tenants ?? []}
        projects={tenancySnapshot?.projects ?? []}
        activeSessions={tenancySnapshot?.activeSessions ?? []}
        onSwitchTenant={async (tenantId) => {
          const snap = await switchTenancyContext({ tenantId });
          applyTenancySnapshot(snap);
          notify(`Switched tenant to ${snap.tenants.find((t) => t.id === tenantId)?.name ?? 'organization'}`);
        }}
        onSwitchProject={async (projectId) => {
          const snap = await switchTenancyContext({ projectId });
          applyTenancySnapshot(snap);
          notify(`Opened project: ${snap.activeProject?.name ?? 'project'}`);
        }}
        onCreateTenant={async (name, complianceTier) => {
          const snap = await createTenantOrganization({ name, complianceTier });
          applyTenancySnapshot(snap);
          notify(`Provisioned tenant workspace: ${name}`);
        }}
        onCreateProject={async (name, environment, templateId) => {
          const snap = await createTenantProject({ name, environment, templateId });
          applyTenancySnapshot(snap);
          notify(`Created project: ${name} (${environment})`);
        }}
        onRegisterAccount={async (email, displayName, password) => {
          const snap = await registerWorkspaceAccount({ email, displayName, password });
          applyTenancySnapshot(snap);
          notify(`Signed in as ${displayName}`);
        }}
        onLoginAccount={async (email, password) => {
          const snap = await loginWorkspaceAccount({ email, password });
          applyTenancySnapshot(snap);
          notify(`Signed in as ${snap.session.displayName}`);
        }}
        onLogoutSession={async () => {
          const snap = await logoutAndStartFreshSession();
          applyTenancySnapshot(snap);
          notify('Revoked previous session and initialized a fresh isolated session');
        }}
      />

      {/* Export Blueprint Modal Dialog with Provider Preset, Artifact Preview, Executive PDF & Visual PDF Comparison */}
      <ExportBlueprintModal
        open={exportModalOpen}
        blueprint={blueprint}
        perfReport={perfReport}
        complianceReport={complianceReport}
        constraintsReport={constraintsReport}
        onWaiveConstraint={handleWaiveConstraint}
        costSummary={costSummary}
        healthReport={healthReport}
        comparableVersions={comparableVersions}
        selectedBaselineId={effectiveBaseline?.id ?? ''}
        onSelectBaselineId={setSelectedBaselineId}
        targetRps={targetRps}
        regionalBudgets={regionalBudgets}
        onClose={() => setExportModalOpen(false)}
        onDownloaded={({ filename, artifactCount, presetLabel }) => {
          const isPdf = presetLabel.startsWith('PDF ');
          const isCsv = presetLabel === 'CSV Inventory';
          const isDot = presetLabel === 'DOT / Graphviz';
          const unit = isPdf
            ? artifactCount === 1
              ? 'page'
              : 'pages'
            : isCsv
              ? artifactCount === 1
                ? 'row'
                : 'rows'
              : isDot
                ? artifactCount === 1
                  ? 'node'
                  : 'nodes'
                : artifactCount === 1
                  ? 'artifact'
                  : 'artifacts';
          notify(`Downloaded ${filename} (${artifactCount} ${unit} · ${presetLabel})`);
        }}
      />
    </div>
  );
}
