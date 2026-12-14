import test from 'node:test';
import assert from 'node:assert/strict';
import { ARCHITECTURE_TEMPLATES } from './catalogAndTemplates';
import { applyOptimizationToBlueprint, evaluatePerformance } from './performanceModel';
import {
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  parseCodeIntoBlueprint,
} from './diagramsSync';
import { generateRepositoryLayout, reverseScanCodebaseToBlueprint, SAMPLE_REPO_SCANS } from './repoGenerator';
import { executeCliCommand } from './cliProcessor';
import { calculateBlueprintCostSummary } from './costCalculator';
import {
  commitBlueprintChange,
  createBlueprintHistory,
  redoBlueprint,
  undoBlueprint,
} from './blueprintHistory';
import {
  applyBulkInventoryUpdate,
  evaluateCompliance,
  remediateComplianceViolation,
} from './complianceEngine';
import {
  buildDotExportFilename,
  escapeDotString,
  generateGraphvizDotExport,
  sanitizeDotNodeId,
} from './dotGraphvizExport';
import {
  analyzeDiscoveredCloudResources,
  applyCloudDiscoverySuggestions,
} from './cloudResourceDiscovery';
import {
  clampPopoverScreenPosition,
  computeCanvasSuggestedResources,
  createQuickCheckpointSnapshot,
} from './canvasResourceSuggestions';
import {
  normalizeGeneratedCandidates,
  SPEC_REQUIREMENT_PRESETS,
  validateArchitectureSpecInput,
} from './specArchitectureGenerator';
import type { DiscoveredCloudResource } from '../types/architecture';

test('evaluatePerformance identifies bottlenecks under high load and optimization lowers P99', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const stressed = evaluatePerformance(base, 6500);
  assert.ok(stressed.bottleneckCount >= 1, 'Expected at least 1 bottleneck at 6500 RPS');
  assert.ok(stressed.suggestions.length >= 1, 'Expected optimization suggestions');

  const topSuggestion = stressed.suggestions[0];
  const optimizedBp = applyOptimizationToBlueprint(base, topSuggestion);
  const after = evaluatePerformance(optimizedBp, 6500);
  assert.ok(
    after.endToEndP99Ms <= stressed.endToEndP99Ms,
    `Expected P99 (${after.endToEndP99Ms}) <= stressed P99 (${stressed.endToEndP99Ms})`,
  );
});

test('Python diagrams and Graphviz DOT bi-directional sync preserves and adds components', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[1]);
  const pyCode = generatePythonDiagramsCode(base);
  assert.ok(pyCode.includes('from diagrams import Cluster, Diagram, Edge'));

  // Append a new Redis node and edge in Python diagrams syntax
  const modifiedPy = `${pyCode}\n    valkey_cache = Aurora("Valkey Session Cache [rust]")\n    public_cloud_ingress >> valkey_cache`;
  const synced = parseCodeIntoBlueprint(modifiedPy, 'python-diagrams', base);
  assert.equal(synced.parsedNodes, base.nodes.length + 1);
  assert.ok(synced.blueprint.nodes.some((n) => n.name === 'Valkey Session Cache'));

  const dotCode = generateGraphvizDotCode(synced.blueprint);
  assert.ok(dotCode.includes('digraph'));
  const dotSynced = parseCodeIntoBlueprint(dotCode, 'graphviz-dot', synced.blueprint);
  assert.equal(dotSynced.parsedNodes, synced.blueprint.nodes.length);
});

test('Repo generator scaffolds Rust, Go, Python, Terraform, and Archify docs', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const files = generateRepositoryLayout(base);
  assert.ok(files.some((f) => f.path === 'ARCHIFY.md'));
  assert.ok(files.some((f) => f.path === 'infra/terraform/main.tf'));
  assert.ok(files.some((f) => f.path.endsWith('Cargo.toml')));
  assert.ok(files.some((f) => f.path.endsWith('go.mod')));
  assert.ok(files.some((f) => f.path.endsWith('pyproject.toml')));
});

test('Archify reverse codebase scanner reconstructs multi-cloud graph from manifest', () => {
  const scanned = reverseScanCodebaseToBlueprint(SAMPLE_REPO_SCANS[0].manifest, 'FinTech Scanned');
  assert.equal(scanned.nodes.length, 5);
  assert.equal(scanned.edges.length, 4);
  assert.ok(scanned.nodes.some((n) => n.runtime === 'rust'));
  assert.ok(scanned.nodes.some((n) => n.provider === 'on-prem'));
});

test('CLI processor executes add, scale, and perf commands accurately', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const addRes = executeCliCommand('archgrid add gcp compute AnalyticsWorker --runtime=rust', base, 2500);
  assert.ok(addRes.updatedBlueprint);
  assert.equal(addRes.updatedBlueprint.nodes.length, base.nodes.length + 1);

  const scaleRes = executeCliCommand('archgrid scale AnalyticsWorker 5', addRes.updatedBlueprint, 2500);
  assert.ok(scaleRes.updatedBlueprint);
  const scaledNode = scaleRes.updatedBlueprint.nodes.find((n) => n.name === 'AnalyticsWorker');
  assert.equal(scaledNode?.replicas, 5);
});

test('calculateBlueprintCostSummary aggregates replicas * monthlyCostPerReplica accurately', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const expectedMonthly = base.nodes.reduce(
    (sum, n) => sum + n.replicas * n.monthlyCostPerReplica,
    0,
  );
  const summary = calculateBlueprintCostSummary(base);
  assert.equal(summary.totalMonthlyCostUsd, expectedMonthly);
  assert.equal(summary.projectedAnnualCostUsd, expectedMonthly * 12);
  assert.equal(
    summary.totalReplicas,
    base.nodes.reduce((sum, n) => sum + n.replicas, 0),
  );

  // Update first node replicas and unit cost and verify live recalculation
  const edited = structuredClone(base);
  const oldFirstSubtotal = edited.nodes[0].replicas * edited.nodes[0].monthlyCostPerReplica;
  edited.nodes[0].replicas = 4;
  edited.nodes[0].monthlyCostPerReplica = 125.5;
  const updatedSummary = calculateBlueprintCostSummary(edited);
  assert.equal(
    updatedSummary.totalMonthlyCostUsd,
    Number((expectedMonthly - oldFirstSubtotal + 4 * 125.5).toFixed(2)),
  );

  // Empty node list produces $0 cleanly
  const emptySummary = calculateBlueprintCostSummary({ ...base, nodes: [], edges: [] });
  assert.equal(emptySummary.totalMonthlyCostUsd, 0);
  assert.equal(emptySummary.nodeLineItems.length, 0);
});

test('blueprintHistory supports undo, redo, branch clearing, and gesture coalescing', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  let history = createBlueprintHistory(base, 10, 1000);
  assert.equal(history.past.length, 0);
  assert.equal(history.future.length, 0);

  // No-op commit is ignored
  history = commitBlueprintChange(history, structuredClone(base), 'No-op', { now: 1050 });
  assert.equal(history.past.length, 0);

  // Step 1: Scale first node to 5 replicas
  const step1 = structuredClone(base);
  step1.nodes[0].replicas = 5;
  history = commitBlueprintChange(history, step1, 'Scale edge router', { now: 1100 });
  assert.equal(history.past.length, 1);
  assert.equal(history.present.blueprint.nodes[0].replicas, 5);

  // Step 2: Coalesced drag moves on node[1] record as a single undo step
  const dragTick1 = structuredClone(step1);
  dragTick1.nodes[1].x = 310;
  history = commitBlueprintChange(history, dragTick1, 'Move gateway', {
    coalesceKey: 'drag-n2-1',
    now: 1200,
  });
  const dragTick2 = structuredClone(dragTick1);
  dragTick2.nodes[1].x = 420;
  history = commitBlueprintChange(history, dragTick2, 'Move gateway', {
    coalesceKey: 'drag-n2-1',
    now: 1240,
  });
  assert.equal(history.past.length, 2, 'Drag ticks with same coalesceKey should coalesce');
  assert.equal(history.present.blueprint.nodes[1].x, 420);

  // Undo once -> reverts full drag gesture back to step1
  history = undoBlueprint(history);
  assert.equal(history.past.length, 1);
  assert.equal(history.future.length, 1);
  assert.equal(history.present.blueprint.nodes[1].x, base.nodes[1].x);
  assert.equal(history.present.blueprint.nodes[0].replicas, 5);

  // Undo again -> back to initial base blueprint
  history = undoBlueprint(history);
  assert.equal(history.past.length, 0);
  assert.equal(history.future.length, 2);
  assert.equal(history.present.blueprint.nodes[0].replicas, base.nodes[0].replicas);

  // Redo once -> forward to step1
  history = redoBlueprint(history);
  assert.equal(history.past.length, 1);
  assert.equal(history.future.length, 1);
  assert.equal(history.present.blueprint.nodes[0].replicas, 5);

  // New divergent change clears future redo stack
  const branched = structuredClone(history.present.blueprint);
  branched.nodes = branched.nodes.slice(1);
  history = commitBlueprintChange(history, branched, 'Delete first node', { now: 1500 });
  assert.equal(history.future.length, 0);
  assert.equal(history.past.length, 2);
});

test('evaluateCompliance flags mixed staging/production tiers, tier bypass, and SPOF, and remediateComplianceViolation resolves them', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const initialReport = evaluateCompliance(base);

  // Default template 0 has n-risk-py marked as staging while peers are production -> ENV-001
  const envViol = initialReport.violations.find((v) => v.ruleCode === 'ENV-001');
  assert.ok(envViol, 'Expected ENV-001 mixed staging/production violation on initial template');
  assert.ok(envViol.affectedNodeIds.includes('n-risk-py'));
  assert.ok((initialReport.violationsByNodeId['n-risk-py'] ?? []).length >= 1);

  // Remediating ENV-001 promotes n-risk-py to production and clears the violation
  const remediatedBp = remediateComplianceViolation(base, envViol);
  const cleanReport = evaluateCompliance(remediatedBp);
  assert.equal(cleanReport.violations.filter((v) => v.ruleCode === 'ENV-001').length, 0);

  // Inject direct Tier 0 ingress -> Tier 3 database edge and single-replica production SPOF
  const brokenBp = structuredClone(remediatedBp);
  brokenBp.nodes[0].replicas = 1;
  const ingressNode = brokenBp.nodes.find((n) => n.tier === 0)!;
  const dbNode = brokenBp.nodes.find((n) => n.tier === 3)!;
  brokenBp.edges.push({
    id: 'e-bypass-test',
    source: ingressNode.id,
    target: dbNode.id,
    protocol: 'SQL/TLS',
    sync: true,
    trafficWeight: 0.5,
    latencyOverheadMs: 2,
  });

  const brokenReport = evaluateCompliance(brokenBp);
  const netViol = brokenReport.violations.find((v) => v.ruleCode === 'NET-002');
  const haViol = brokenReport.violations.find((v) => v.ruleCode === 'HA-003');
  assert.ok(netViol, 'Expected NET-002 ingress-to-data bypass violation');
  assert.ok(haViol, 'Expected HA-003 single-replica SPOF violation');

  const afterNetFix = remediateComplianceViolation(brokenBp, netViol);
  const afterBothFix = remediateComplianceViolation(afterNetFix, haViol);
  assert.equal(evaluateCompliance(afterBothFix).violations.length, 0);
});

test('applyBulkInventoryUpdate batch-updates replicas, tier, region, and environmentStage on selected nodes only', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const targetIds = [base.nodes[0].id, base.nodes[2].id];
  const untouchedId = base.nodes[1].id;

  const updated = applyBulkInventoryUpdate(base, targetIds, {
    replicas: 6,
    tier: 1,
    region: 'eu-central-1',
    environmentStage: 'staging',
  });

  for (const id of targetIds) {
    const node = updated.nodes.find((n) => n.id === id)!;
    assert.equal(node.replicas, 6);
    assert.equal(node.tier, 1);
    assert.equal(node.region, 'eu-central-1');
    assert.equal(node.environmentStage, 'staging');
  }

  const untouched = updated.nodes.find((n) => n.id === untouchedId)!;
  const origUntouched = base.nodes.find((n) => n.id === untouchedId)!;
  assert.equal(untouched.replicas, origUntouched.replicas);
  assert.equal(untouched.tier, origUntouched.tier);
  assert.equal(untouched.region, origUntouched.region);
});

test('deploymentTimeline tracks created_at and last_updated across mutations and time-scrub horizons', async () => {
  const { evaluateDeploymentTimeline, stampBlueprintNodeTimestamps } = await import(
    './deploymentTimeline'
  );

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const initialTimeline = evaluateDeploymentTimeline(base);

  assert.equal(initialTimeline.totalProvisionedAtCutoff, base.nodes.length);
  assert.ok(initialTimeline.totalUpdatedAtCutoff >= 1, 'Expected seeded nodes with updates');
  assert.ok(initialTimeline.milestones.length >= 4, 'Expected multiple chronological milestones');

  // Scrubbing to the earliest timestamp should only include the first provisioned node(s)
  const earliestCutoff = evaluateDeploymentTimeline(base, initialTimeline.minTimestampMs);
  assert.ok(earliestCutoff.totalProvisionedAtCutoff >= 1);
  assert.ok(earliestCutoff.totalProvisionedAtCutoff < base.nodes.length);
  assert.equal(
    earliestCutoff.totalProvisionedAtCutoff + earliestCutoff.pendingFutureNodesCount,
    base.nodes.length,
  );

  // Pure 2D canvas coordinate moves preserve last_updated without spurious mutation events
  const movedOnly = structuredClone(base);
  movedOnly.nodes[0].x += 120;
  movedOnly.nodes[0].y += 45;
  const afterMove = stampBlueprintNodeTimestamps(
    base,
    movedOnly,
    '2026-12-10T10:00:00.000Z',
  );
  assert.equal(afterMove.nodes[0].created_at, base.nodes[0].created_at);
  assert.equal(afterMove.nodes[0].last_updated, base.nodes[0].last_updated);

  // Modifying replicas/region updates last_updated while preserving created_at; adding a node stamps both
  const mutated = structuredClone(base);
  const originalAuroraCreated = mutated.nodes.find((n) => n.id === 'n-aurora')!.created_at;
  mutated.nodes = mutated.nodes.map((n) =>
    n.id === 'n-aurora' ? { ...n, replicas: 4 } : n,
  );
  mutated.nodes.push({
    ...structuredClone(mutated.nodes[0]),
    id: 'n-new-cache',
    name: 'Global Valkey Cache',
    created_at: undefined,
    last_updated: undefined,
  });

  const stampIso = '2026-12-12T15:30:00.000Z';
  const stamped = stampBlueprintNodeTimestamps(base, mutated, stampIso);

  const updatedAurora = stamped.nodes.find((n) => n.id === 'n-aurora')!;
  assert.equal(updatedAurora.created_at, originalAuroraCreated);
  assert.equal(updatedAurora.last_updated, stampIso);

  const addedCache = stamped.nodes.find((n) => n.id === 'n-new-cache')!;
  assert.equal(addedCache.created_at, stampIso);
  assert.equal(addedCache.last_updated, stampIso);

  const postMutationTimeline = evaluateDeploymentTimeline(stamped);
  assert.equal(postMutationTimeline.maxTimestampMs, Date.parse(stampIso));
  assert.equal(postMutationTimeline.totalProvisionedAtCutoff, base.nodes.length + 1);
});

test('evaluateCanvasHeatmap classifies latency and throughput thermal bands and identifies peak bottlenecks', async () => {
  const { evaluateCanvasHeatmap } = await import('./heatmapEngine');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perfAt3200 = evaluatePerformance(base, 3200);

  const offReport = evaluateCanvasHeatmap(base, perfAt3200, 'off');
  assert.equal(offReport.active, false);
  assert.equal(Object.keys(offReport.nodesById).length, 0);

  // Latency mode at 3200 RPS: n-risk-py has P99 >= 65ms -> hot bottleneck
  const latencyReport = evaluateCanvasHeatmap(base, perfAt3200, 'latency');
  assert.equal(latencyReport.active, true);
  assert.equal(latencyReport.nodesById['n-risk-py'].band, 'hot');
  assert.equal(latencyReport.nodesById['n-aurora'].band, 'moderate');
  assert.equal(latencyReport.nodesById['n-otel'].band, 'cool');
  assert.equal(latencyReport.peakNode?.nodeId, 'n-risk-py');
  assert.ok(latencyReport.hotNodeCount >= 1);
  assert.equal(Object.keys(latencyReport.edgesById).length, base.edges.length);

  // Throughput mode at 3200 RPS: n-risk-py (~71%) and n-aurora (~64%) are warm, n-otel is cool; at 6500 RPS they become hot
  const throughputNormal = evaluateCanvasHeatmap(base, perfAt3200, 'throughput');
  assert.equal(throughputNormal.active, true);
  assert.equal(throughputNormal.nodesById['n-risk-py'].band, 'warm');
  assert.equal(throughputNormal.nodesById['n-aurora'].band, 'warm');
  assert.equal(throughputNormal.nodesById['n-otel'].band, 'cool');
  assert.equal(throughputNormal.peakNode?.nodeId, 'n-risk-py');

  const perfAt6500 = evaluatePerformance(base, 6500);
  const throughputStressed = evaluateCanvasHeatmap(base, perfAt6500, 'throughput');
  assert.equal(throughputStressed.nodesById['n-aurora'].band, 'hot');
  assert.ok(throughputStressed.hotNodeCount >= 1);
});

test('calculateBlueprintCostSummary triggers automated regional budget alerts and highlights exceeding nodes', () => {
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // Default us-east-1 cap is $1,000/mo while us-east-1 spend on template 0 is $1,215/mo (n-aurora $780 + n-order-rust $435)
  const defaultCost = calculateBlueprintCostSummary(base);
  assert.equal(defaultCost.budgetAlerts.length, 1);
  assert.equal(defaultCost.budgetAlerts[0].region, 'us-east-1');
  assert.equal(defaultCost.budgetAlerts[0].overageUsd, 215);
  assert.ok(defaultCost.overBudgetNodeIds.includes('n-aurora'));
  assert.ok(defaultCost.overBudgetNodeIds.includes('n-order-rust'));
  assert.equal(defaultCost.overBudgetNodeIds.includes('n-risk-py'), false);

  const auroraLine = defaultCost.nodeLineItems.find((i) => i.nodeId === 'n-aurora')!;
  assert.equal(auroraLine.exceedsRegionalBudget, true);

  // Raising us-east-1 cap to $1,500 clears its alert; lowering eastus2 cap to $200 flags n-risk-py ($270/mo)
  const customCost = calculateBlueprintCostSummary(base, {
    'us-east-1': 1500,
    eastus2: 200,
  });
  assert.equal(customCost.budgetAlerts.length, 1);
  assert.equal(customCost.budgetAlerts[0].region, 'eastus2');
  assert.equal(customCost.budgetAlerts[0].overageUsd, 70);
  assert.deepEqual(customCost.overBudgetNodeIds, ['n-risk-py']);
});

test('computeBlueprintDiff and buildComparableVersions classify added, removed, modified, and unchanged nodes and edges', async () => {
  const { buildComparableVersions, computeBlueprintDiff } = await import('./blueprintDiff');

  const baseline = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // Out-of-the-box comparable versions reconstruct historic milestones from created_at / last_updated
  const versions = buildComparableVersions(baseline, []);
  assert.ok(versions.length >= 2, 'Expected historic deployment timeline milestones');
  const milestoneDiff = computeBlueprintDiff(versions[0].blueprint, baseline);
  assert.equal(milestoneDiff.hasDifferences, true);
  assert.ok(milestoneDiff.addedCount >= 1, 'Expected nodes provisioned after milestone to show as added');

  // Construct target with 1 removed node (n-otel), 1 modified node (n-risk-py), and 1 added node (n-redis-edge)
  const target = structuredClone(baseline);
  target.nodes = target.nodes
    .filter((n) => n.id !== 'n-otel')
    .map((n) =>
      n.id === 'n-risk-py'
        ? { ...n, replicas: 5, region: 'eu-west-1', environmentStage: 'production' }
        : n,
    );
  target.edges = target.edges.filter((e) => e.source !== 'n-otel' && e.target !== 'n-otel');

  target.nodes.push({
    ...structuredClone(baseline.nodes[0]),
    id: 'n-redis-edge',
    name: 'Global Redis Session Store',
    replicas: 2,
    monthlyCostPerReplica: 95,
    region: 'us-east-1',
  });
  target.edges.push({
    id: 'e-edge-redis',
    source: 'n-edge',
    target: 'n-redis-edge',
    protocol: 'gRPC',
    sync: true,
    trafficWeight: 0.5,
    latencyOverheadMs: 1,
  });

  const diff = computeBlueprintDiff(baseline, target, 'Baseline v1', 'Current Working');
  assert.equal(diff.hasDifferences, true);
  assert.equal(diff.addedCount, 1);
  assert.equal(diff.removedCount, 1);
  assert.equal(diff.modifiedCount, 1);
  assert.equal(diff.unchangedCount, baseline.nodes.length - 2);

  assert.equal(diff.nodesById['n-redis-edge'].status, 'added');
  assert.equal(diff.nodesById['n-otel'].status, 'removed');
  assert.equal(diff.nodesById['n-risk-py'].status, 'modified');
  assert.equal(diff.nodesById['n-aurora'].status, 'unchanged');

  const modifiedFields = diff.nodesById['n-risk-py'].changes.map((c) => c.field);
  assert.deepEqual(modifiedFields, ['replicas', 'region', 'environmentStage']);
  assert.equal(diff.addedEdgesCount, 1);
  assert.ok(diff.removedEdgesCount >= 1);
});

test('simulateAutoScaling dynamically adjusts replicas from targetRps and maxRpsPerReplica and generates scaling policies', async () => {
  const { applyAutoScalingToBlueprint, simulateAutoScaling } = await import('./autoScaler');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // High load (8000 RPS): scales out saturated services and reduces end-to-end P99 latency
  const highLoadSim = simulateAutoScaling(base, 8000, { targetUtilization: 0.65 });
  assert.ok(highLoadSim.scaleOutCount >= 3, 'Expected multiple services to scale out at 8000 RPS');
  assert.ok(highLoadSim.recommendedTotalReplicas > highLoadSim.currentTotalReplicas);
  assert.ok(
    highLoadSim.projectedEndToEndP99Ms < highLoadSim.currentEndToEndP99Ms,
    `Expected projected P99 (${highLoadSim.projectedEndToEndP99Ms}ms) < current P99 (${highLoadSim.currentEndToEndP99Ms}ms)`,
  );

  // Verify category-aware suggested scaling policies
  assert.equal(highLoadSim.recommendationsByNodeId['n-edge'].policy.policyKind, 'Predictive-Edge');
  assert.equal(
    highLoadSim.recommendationsByNodeId['n-order-rust'].policy.policyKind,
    'HPA-TargetTracking',
  );
  assert.equal(
    highLoadSim.recommendationsByNodeId['n-pubsub'].policy.policyKind,
    'KEDA-EventDriven',
  );
  assert.equal(
    highLoadSim.recommendationsByNodeId['n-aurora'].policy.policyKind,
    'StepScaling-ReadReplicas',
  );

  // Single-node apply updates only the requested node
  const singleApplied = applyAutoScalingToBlueprint(base, highLoadSim, 'n-risk-py');
  assert.equal(
    singleApplied.nodes.find((n) => n.id === 'n-risk-py')!.replicas,
    highLoadSim.recommendationsByNodeId['n-risk-py'].recommendedReplicas,
  );
  assert.equal(
    singleApplied.nodes.find((n) => n.id === 'n-aurora')!.replicas,
    base.nodes.find((n) => n.id === 'n-aurora')!.replicas,
  );

  // Full apply updates all nodes to their recommended replica counts
  const fullApplied = applyAutoScalingToBlueprint(base, highLoadSim);
  const totalAfterApply = fullApplied.nodes.reduce((sum, n) => sum + n.replicas, 0);
  assert.equal(totalAfterApply, highLoadSim.recommendedTotalReplicas);

  // Low load (400 RPS): scales in over-provisioned nodes while respecting HA floor (minReplicas >= 2 on prod critical tiers)
  const lowLoadSim = simulateAutoScaling(base, 400, { targetUtilization: 0.65 });
  assert.ok(lowLoadSim.scaleInCount >= 1, 'Expected over-provisioned nodes to scale in at 400 RPS');
  assert.ok(lowLoadSim.recommendationsByNodeId['n-edge'].recommendedReplicas >= 2);
  assert.ok(lowLoadSim.recommendationsByNodeId['n-order-rust'].recommendedReplicas >= 2);
  assert.ok(lowLoadSim.recommendationsByNodeId['n-aurora'].recommendedReplicas >= 2);
});

test('wellArchitectedParser builds audit digest, normalizes LLM health score output, and applies remediation patches', async () => {
  const {
    applyWellArchitectedAction,
    buildBlueprintAuditDigest,
    derivePostureLabel,
    normalizeHealthScorePayload,
  } = await import('./wellArchitectedParser');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf = evaluatePerformance(base, 3200);
  const comp = evaluateCompliance(base);
  const cost = calculateBlueprintCostSummary(base);

  const digest = buildBlueprintAuditDigest(base, perf, comp, cost);
  assert.equal(digest.nodeCount, base.nodes.length);
  assert.equal(digest.edgeCount, base.edges.length);
  assert.ok(digest.complianceViolations.some((v) => v.ruleCode === 'ENV-001'));
  assert.ok(digest.regionalBudgetAlerts.some((b) => b.region === 'us-east-1'));

  assert.equal(derivePostureLabel(86), 'Well-Architected');
  assert.equal(derivePostureLabel(68), 'Needs Hardening');
  assert.equal(derivePostureLabel(45), 'Critical Risk');

  const rawLlmJson = {
    overallScore: 74,
    executiveSummary: 'Multi-cloud topology exhibits strong edge redundancy but mixes staging and production tiers.',
    security: {
      score: 68,
      summary: 'Mixed staging/production environment detected on Risk Scoring Engine.',
      bullets: [
        {
          priority: 'critical',
          title: 'Promote Risk Scoring Engine to production stage',
          recommendation: 'Eliminate cross-stage coupling between production order mesh and staging risk engine.',
          affectedNodeIds: ['n-risk-py', 'non-existent-node'],
          estimatedImpact: 'Resolves ENV-001 policy violation',
          patch: {
            targetNodeId: 'n-risk-py',
            setEnvironmentStage: 'production',
            setReplicas: 4,
          },
        },
      ],
    },
    reliability: {
      score: 82,
      summary: 'Multi-replica compute mesh maintains sub-100ms P99 latency.',
      bullets: [
        {
          priority: 'medium',
          title: 'Add read replica headroom on Aurora',
          recommendation: 'Increase database replicas before peak settlement windows.',
          affectedNodeIds: ['n-aurora'],
          estimatedImpact: '-14ms P99 tail latency',
        },
      ],
    },
    costOptimization: {
      score: 72,
      summary: 'Regional us-east-1 spend exceeds $1,000/mo threshold.',
      bullets: [
        {
          priority: 'high',
          title: 'Rebalance order compute replicas across regions',
          recommendation: 'Shift excess us-east-1 capacity or right-size idle replicas.',
          affectedNodeIds: ['n-order-rust'],
          estimatedImpact: '-$215/mo overage',
        },
      ],
    },
  };

  const report = normalizeHealthScorePayload(
    rawLlmJson,
    base,
    'gemini-4-hydrogen',
    '2026-12-05T12:00:00.000Z',
  );
  assert.equal(report.overallScore, 74);
  assert.equal(report.postureLabel, 'Needs Hardening');
  assert.equal(report.pillars.security.score, 68);
  assert.deepEqual(
    report.pillars.security.bullets[0].affectedNodeIds,
    ['n-risk-py'],
    'Unknown node IDs must be stripped during normalization',
  );

  const patched = applyWellArchitectedAction(base, report.pillars.security.bullets[0]);
  const updatedRisk = patched.nodes.find((n) => n.id === 'n-risk-py')!;
  assert.equal(updatedRisk.environmentStage, 'production');
  assert.equal(updatedRisk.replicas, 4);
});

test('cloudResourceMapper classifies live AWS/Azure/GCP resources, deduplicates merges, and supports replace mode', async () => {
  const { classifyCloudResource, mapCloudResourcesToBlueprint } = await import(
    './cloudResourceMapper'
  );
  type CloudRes = import('../types/architecture').DiscoveredCloudResource;

  const liveGcpResources: CloudRes[] = [
    {
      externalId: 'projects/acme-prod/locations/us-central1/services/edge-gateway',
      name: 'edge-gateway',
      provider: 'gcp',
      nativeType: 'run.googleapis.com/ForwardingRule',
      region: 'us-central1',
      replicaCount: 2,
      tags: { env: 'production' },
    },
    {
      externalId: 'projects/acme-prod/locations/us-central1/services/ledger-worker-rust',
      name: 'ledger-worker-rust',
      provider: 'gcp',
      nativeType: 'run.googleapis.com/Service',
      region: 'us-central1',
      replicaCount: 3,
      tags: { runtime: 'rust', env: 'production' },
    },
    {
      externalId: 'cloudsql-ledger-pg',
      name: 'ledger-pg-primary',
      provider: 'gcp',
      nativeType: 'sqladmin.googleapis.com/POSTGRES_16',
      region: 'us-central1',
      replicaCount: 2,
      tags: { env: 'staging' },
    },
  ];

  assert.equal(classifyCloudResource(liveGcpResources[0]).category, 'ingress');
  assert.equal(classifyCloudResource(liveGcpResources[1]).runtime, 'rust');
  assert.equal(classifyCloudResource(liveGcpResources[2]).category, 'database');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const merged = mapCloudResourcesToBlueprint(liveGcpResources, base, {
    provider: 'gcp',
    scopeLabel: 'acme-prod',
    importMode: 'merge',
    nowIso: '2026-12-05T12:00:00.000Z',
  });
  assert.equal(merged.importedNodesCount, 3);
  assert.equal(merged.blueprint.nodes.length, base.nodes.length + 3);
  assert.ok(merged.inferredEdgesCount >= 2, 'Expected inferred links across imported tiers');

  // Re-importing the same resources in merge mode updates in-place without duplicating nodes
  const reMerged = mapCloudResourcesToBlueprint(
    liveGcpResources.map((r) => ({ ...r, replicaCount: 4 })),
    merged.blueprint,
    {
      provider: 'gcp',
      scopeLabel: 'acme-prod',
      importMode: 'merge',
      nowIso: '2026-12-05T12:05:00.000Z',
    },
  );
  assert.equal(reMerged.blueprint.nodes.length, merged.blueprint.nodes.length);
  const updatedDb = reMerged.blueprint.nodes.find((n) => n.name === 'ledger-pg-primary')!;
  assert.equal(updatedDb.replicas, 4);
  assert.equal(updatedDb.environmentStage, 'staging');

  // Replace mode produces a clean standalone blueprint containing only the live cloud resources
  const replaced = mapCloudResourcesToBlueprint(liveGcpResources, base, {
    provider: 'gcp',
    scopeLabel: 'acme-prod',
    importMode: 'replace',
    nowIso: '2026-12-05T12:10:00.000Z',
  });
  assert.equal(replaced.blueprint.nodes.length, 3);
  assert.ok(replaced.blueprint.edges.length >= 2);
});

test('nightModeSchedule computes accurate local sunrise/sunset times and toggles dark/light theme automatically', async () => {
  const {
    computeSunTimes,
    estimateCoordinatesFromTimezone,
    resolveThemeSchedule,
  } = await import('./nightModeSchedule');

  const laCoords = estimateCoordinatesFromTimezone('America/Los_Angeles');
  assert.ok(Math.abs(laCoords.latitude - 34.05) < 1);
  assert.ok(Math.abs(laCoords.longitude - -118.24) < 1);

  // June 21 solstice in London (51.5074, -0.1278): long daylight (~16.5h), sunrise ~04:43 BST (03:43 UTC), sunset ~21:21 BST (20:21 UTC)
  const londonNoon = new Date('2026-06-21T12:00:00Z');
  const londonSun = computeSunTimes(londonNoon, 51.5074, -0.1278, 'UTC');
  assert.equal(londonSun.polarState, 'normal');
  assert.ok(londonSun.daylightMinutes > 960 && londonSun.daylightMinutes < 1030);
  assert.ok(londonSun.sunriseMs < londonNoon.getTime());
  assert.ok(londonSun.sunsetMs > londonNoon.getTime());

  const autoConfig = {
    mode: 'auto' as const,
    latitude: 51.5074,
    longitude: -0.1278,
    locationLabel: 'London',
    locationSource: 'manual' as const,
    useCustomTimes: false,
    customSunriseTime: '06:30',
    customSunsetTime: '18:30',
  };

  // At 12:00 UTC in London -> Daylight -> light mode (darkMode: false), next transition is sunset
  const middayResolved = resolveThemeSchedule(autoConfig, new Date('2026-06-21T12:00:00Z'), 'UTC');
  assert.equal(middayResolved.phase, 'day');
  assert.equal(middayResolved.darkMode, false);
  assert.equal(middayResolved.nextTransitionKind, 'sunset');

  // At 22:30 UTC in London -> After sunset -> night mode (darkMode: true), next transition is tomorrow's sunrise
  const lateNightResolved = resolveThemeSchedule(autoConfig, new Date('2026-06-21T22:30:00Z'), 'UTC');
  assert.equal(lateNightResolved.phase, 'night');
  assert.equal(lateNightResolved.darkMode, true);
  assert.equal(lateNightResolved.nextTransitionKind, 'sunrise');
  assert.ok(lateNightResolved.nextTransitionMs > Date.parse('2026-06-21T22:30:00Z'));

  // Manual light/dark overrides respect user selection regardless of solar phase
  const forcedLight = resolveThemeSchedule(
    { ...autoConfig, mode: 'light' },
    new Date('2026-06-21T22:30:00Z'),
    'UTC',
  );
  assert.equal(forcedLight.darkMode, false);
  const forcedDark = resolveThemeSchedule(
    { ...autoConfig, mode: 'dark' },
    new Date('2026-06-21T12:00:00Z'),
    'UTC',
  );
  assert.equal(forcedDark.darkMode, true);
});

test('searchBlueprintNodes finds and ranks services by name, serviceType, provider, runtime, and library', async () => {
  const { searchBlueprintNodes } = await import('./globalBlueprintSearch');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf = evaluatePerformance(base, 3200);
  const comp = evaluateCompliance(base);
  const cost = calculateBlueprintCostSummary(base);

  // Empty query returns all blueprint nodes ordered cleanly
  const allMatches = searchBlueprintNodes(base, '', perf, comp, cost);
  assert.equal(allMatches.length, base.nodes.length);

  // Exact/substring name match ranks Ledger Aurora Cluster first and carries budget/telemetry metadata
  const auroraMatches = searchBlueprintNodes(base, 'Aurora', perf, comp, cost);
  assert.equal(auroraMatches.length, 1);
  assert.equal(auroraMatches[0].node.id, 'n-aurora');
  assert.equal(auroraMatches[0].exceedsBudget, true);

  // Runtime & library search locates Rust/Tokio Order Matching Core
  const rustMatches = searchBlueprintNodes(base, 'tokio', perf, comp, cost);
  assert.equal(rustMatches.length, 1);
  assert.equal(rustMatches[0].node.id, 'n-order-rust');
  assert.equal(rustMatches[0].matchedField, 'library');

  // Multi-token search (provider + stage) locates staging Azure node
  const stagingAzure = searchBlueprintNodes(base, 'azure staging', perf, comp, cost);
  assert.equal(stagingAzure.length, 1);
  assert.equal(stagingAzure[0].node.id, 'n-risk-py');
  assert.equal(stagingAzure[0].hasComplianceFlag, true);

  // Unmatched query returns empty array
  const none = searchBlueprintNodes(base, 'nonexistent-service-xyz', perf, comp, cost);
  assert.equal(none.length, 0);
});

test('exportBundle filters Terraform HCL by Provider Preset and toggles generated artifacts cleanly', async () => {
  const { buildExportBundle, DEFAULT_EXPORT_ARTIFACT_VISIBILITY } = await import('./exportBundle');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf = evaluatePerformance(base, 3200);

  // Full bundle with 'all' preset includes all 4 artifacts and all 4 provider blocks
  const full = buildExportBundle(base, perf, 'all', DEFAULT_EXPORT_ARTIFACT_VISIBILITY);
  assert.equal(full.visibleArtifacts.length, 4);
  assert.equal(full.matchedTerraformNodes.length, base.nodes.length);
  const fullTf = full.artifacts.find((a) => a.id === 'terraform')!.content;
  assert.ok(fullTf.includes('hashicorp/aws'));
  assert.ok(fullTf.includes('hashicorp/google'));
  assert.ok(fullTf.includes('hashicorp/azurerm'));
  assert.ok(fullTf.includes('hashicorp/kubernetes'));

  // 'aws-gcp' dual-cloud preset emits ONLY AWS + GCP providers & resources
  const awsGcp = buildExportBundle(base, perf, 'aws-gcp', DEFAULT_EXPORT_ARTIFACT_VISIBILITY);
  assert.equal(awsGcp.matchedTerraformNodes.length, 4); // 2 AWS + 2 GCP
  assert.equal(awsGcp.excludedTerraformNodes.length, 3); // 2 Azure + 1 Hybrid
  const awsGcpTf = awsGcp.artifacts.find((a) => a.id === 'terraform')!.content;
  assert.ok(awsGcpTf.includes('hashicorp/aws'));
  assert.ok(awsGcpTf.includes('hashicorp/google'));
  assert.equal(awsGcpTf.includes('hashicorp/azurerm'), false);
  assert.equal(awsGcpTf.includes('hashicorp/kubernetes'), false);
  assert.ok(awsGcp.downloadFilename.includes('aws-gcp'));

  // 'on-prem' preset has 0 matches in template 0 -> emits safe empty-match notice without empty terraform block
  const emptyPreset = buildExportBundle(base, perf, 'on-prem', DEFAULT_EXPORT_ARTIFACT_VISIBILITY);
  assert.equal(emptyPreset.matchedTerraformNodes.length, 0);
  const emptyTf = emptyPreset.artifacts.find((a) => a.id === 'terraform')!.content;
  assert.ok(emptyTf.includes('No resources'));
  assert.equal(emptyTf.includes('required_providers'), false);

  // Visibility toggles exclude disabled artifacts from preview and combined Markdown bundle
  const selective = buildExportBundle(base, perf, 'aws-gcp', {
    archify: false,
    terraform: true,
    diagrams: true,
    graphviz: false,
  });
  assert.deepEqual(
    selective.visibleArtifacts.map((a) => a.id),
    ['terraform', 'diagrams'],
  );
  assert.ok(selective.combinedMarkdown.includes('infra/terraform/main.tf'));
  assert.ok(selective.combinedMarkdown.includes('docs/architecture_diagram.py'));
  assert.equal(selective.combinedMarkdown.includes('docs/topology.dot'), false);
  assert.equal(selective.combinedMarkdown.includes('Executive Architecture Summary'), false);
});

test('canvasGeometry computes provider cluster zones, orthogonal/curved connectors, smart alignment guides, and fit transform', async () => {
  const {
    buildConnectorPath,
    chooseBestPorts,
    computeAlignmentGuides,
    computeFitTransform,
    computeProviderClusters,
    getPortPosition,
    snapToGrid,
  } = await import('./canvasGeometry');

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  assert.equal(snapToGrid(25, true, 16), 32);
  assert.equal(snapToGrid(25, false, 16), 25);

  // Provider cluster zones group template 0 into 4 distinct cloud boundaries (aws, gcp, azure, hybrid)
  const clusters = computeProviderClusters(base.nodes);
  assert.equal(clusters.length, 4);
  const awsCluster = clusters.find((c) => c.provider === 'aws')!;
  assert.equal(awsCluster.nodeCount, 2);
  assert.ok(awsCluster.width > 400);

  // Port selection picks right->left for horizontal neighbors and bottom->top for vertical neighbors
  const horiz = chooseBestPorts({ x: 64, y: 128 }, { x: 384, y: 128 });
  assert.deepEqual(horiz, { sourceSide: 'right', targetSide: 'left' });
  const vert = chooseBestPorts({ x: 64, y: 128 }, { x: 64, y: 320 });
  assert.deepEqual(vert, { sourceSide: 'bottom', targetSide: 'top' });

  // Both orthogonal and curved connectors produce valid SVG paths and sensible midpoints
  const p1 = getPortPosition({ x: 64, y: 128 }, 'right');
  const p2 = getPortPosition({ x: 384, y: 320 }, 'left');
  const ortho = buildConnectorPath(p1, p2, 'right', 'left', 'orthogonal');
  assert.ok(ortho.pathD.startsWith('M ') && ortho.pathD.includes('Q '));
  assert.ok(ortho.labelX > p1.x && ortho.labelX < p2.x);

  const curved = buildConnectorPath(p1, p2, 'right', 'left', 'curved');
  assert.ok(curved.pathD.includes(' C '));
  assert.ok(curved.labelX > p1.x && curved.labelX < p2.x);

  // Magnetic alignment snaps within threshold and emits visual guide line
  const align = computeAlignmentGuides('n-order-rust', 704, 132, base.nodes);
  assert.equal(align.snappedY, 128);
  assert.ok(align.guides.some((g) => g.axis === 'y' && g.position === 128));

  // Fit transform centers all nodes cleanly within a 1000x640 viewport
  const fit = computeFitTransform(base.nodes, 1000, 640);
  assert.ok(fit.zoom >= 0.45 && fit.zoom <= 1.15);
  assert.ok(Number.isFinite(fit.panX) && Number.isFinite(fit.panY));
});

test('pdfExecutiveReport builds complete health & cost executive model and valid standalone SVG visual canvas snapshot', async () => {
  const { buildExecutiveSummaryModel, renderArchitectureSnapshotSvg } = await import(
    './pdfExecutiveReport'
  );

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf = evaluatePerformance(base, 3200);
  const comp = evaluateCompliance(base);
  const cost = calculateBlueprintCostSummary(base);

  // 1. Deterministic baseline fallback when no LLM health audit has run yet
  const baselineModel = buildExecutiveSummaryModel(
    base,
    perf,
    comp,
    cost,
    null,
    '2026-12-05T15:00:00.000Z',
  );
  assert.equal(baselineModel.healthSource, 'deterministic-baseline');
  assert.ok(baselineModel.overallHealthScore >= 0 && baselineModel.overallHealthScore <= 100);
  assert.equal(baselineModel.kpis.totalMonthlyCostUsd, cost.totalMonthlyCostUsd);
  assert.equal(baselineModel.kpis.projectedAnnualCostUsd, cost.projectedAnnualCostUsd);
  assert.equal(baselineModel.kpis.nodeCount, base.nodes.length);
  assert.equal(baselineModel.providerBreakdown.length, cost.providerBreakdown.length);
  assert.ok(baselineModel.pillars.security.bullets.length >= 1);
  assert.ok(baselineModel.pillars.reliability.bullets.length >= 1);
  assert.ok(baselineModel.pillars.costOptimization.bullets.length >= 1);

  // 2. Uses matching LLM healthReport directly when present for the blueprint
  const llmReport = {
    evaluatedAt: '2026-12-05T14:55:00.000Z',
    modelUsed: 'gemini-2.5-flash',
    blueprintId: base.id,
    blueprintName: base.name,
    overallScore: 88,
    postureLabel: 'Well-Architected' as const,
    executiveSummary: 'LLM-audited multi-cloud posture is strong with minor cost tweaks.',
    pillars: {
      security: {
        pillar: 'security' as const,
        label: 'Security',
        score: 90,
        summary: 'Strong mTLS boundaries.',
        bullets: [
          {
            id: 'b-sec-1',
            pillar: 'security' as const,
            priority: 'high' as const,
            title: 'Isolate staging service',
            recommendation: 'Move staging worker out of production tier.',
            affectedNodeIds: ['n-risk-py'],
            estimatedImpact: 'Eliminates cross-stage boundary risk',
          },
        ],
      },
      reliability: {
        pillar: 'reliability' as const,
        label: 'Reliability',
        score: 89,
        summary: 'Active-active failover ready.',
        bullets: [],
      },
      costOptimization: {
        pillar: 'cost-optimization' as const,
        label: 'Cost Optimization',
        score: 85,
        summary: 'One regional cap exceeded.',
        bullets: [],
      },
    },
  };
  const auditedModel = buildExecutiveSummaryModel(base, perf, comp, cost, llmReport);
  assert.equal(auditedModel.healthSource, 'llm-audit');
  assert.equal(auditedModel.overallHealthScore, 88);
  assert.equal(auditedModel.postureLabel, 'Well-Architected');
  assert.equal(auditedModel.healthModelLabel, 'gemini-2.5-flash');
  assert.ok(auditedModel.pillars.security.bullets[0].includes('Isolate staging service'));

  // 3. Standalone SVG snapshot renders all nodes, provider zones, and protocol connectors
  const svg = renderArchitectureSnapshotSvg(base, perf, comp, cost);
  assert.ok(svg.startsWith('<svg ') && svg.trim().endsWith('</svg>'));
  assert.ok(svg.includes('AWS'));
  assert.ok(svg.includes('GCP'));
  assert.ok(svg.includes('Order Matching Core'));
  assert.ok(svg.includes('OVER BUDGET'));
});

test('networkScanEngine identifies orphaned cloud resources, isolated nodes, and unlinked dependencies and applies additions cleanly', async () => {
  const {
    applyAllNetworkScanFindings,
    applyNetworkScanFinding,
    runNetworkScanAnalysis,
  } = await import('./networkScanEngine');
  type CloudRes = import('../types/architecture').DiscoveredCloudResource;

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  // Add an isolated/orphaned node inside the blueprint with zero edges
  base.nodes.push({
    ...structuredClone(base.nodes[0]),
    id: 'n-isolated-cache',
    name: 'Orphaned Redis Cache',
    category: 'database',
    provider: 'aws',
    tier: 3,
    x: 920,
    y: 440,
  });

  // Simulate live discovered AWS resource not yet present in the blueprint
  const liveResources: CloudRes[] = [
    {
      externalId: 'arn:aws:sqs:us-east-1:123456789012:settlement-dlq',
      name: 'settlement-dlq',
      provider: 'aws',
      nativeType: 'arn:aws:sqs',
      region: 'us-east-1',
      replicaCount: 2,
    },
  ];

  const report = runNetworkScanAnalysis(base, liveResources, {
    crawledProviders: ['aws'],
    nowIso: '2026-12-05T15:30:00.000Z',
  });

  assert.equal(report.scanSource, 'hybrid-crawl');
  assert.equal(report.liveDiscoveredCount, 1);
  assert.ok(
    report.findings.some(
      (f) => f.kind === 'orphaned-cloud-resource' && f.title.includes('settlement-dlq'),
    ),
    'Expected orphaned live AWS SQS resource to be flagged',
  );
  assert.ok(
    report.findings.some(
      (f) => f.kind === 'orphaned-blueprint-node' && f.title.includes('Orphaned Redis Cache'),
    ),
    'Expected isolated blueprint node with 0 edges to be flagged',
  );
  assert.ok(
    report.unlinkedDependencyCount >= 1,
    'Expected unlinked network dependencies (e.g., WAF / OTLP / interconnect) to be surfaced',
  );

  // Applying a single orphaned cloud resource finding adds the node + auto-wired edge cleanly
  const cloudFinding = report.findings.find((f) => f.kind === 'orphaned-cloud-resource')!;
  const afterOne = applyNetworkScanFinding(base, cloudFinding);
  assert.equal(afterOne.addedNodesCount, 1);
  assert.ok(afterOne.addedEdgesCount >= 1);
  assert.equal(afterOne.blueprint.nodes.length, base.nodes.length + 1);
  assert.ok(afterOne.blueprint.nodes.some((n) => n.name === 'settlement-dlq'));

  // Applying all remaining findings adds nodes & edges idempotently without duplicating IDs
  const afterAll = applyAllNetworkScanFindings(base, report.findings);
  assert.ok(afterAll.addedNodesCount >= 1);
  assert.ok(afterAll.addedEdgesCount >= 2);
  const uniqueIds = new Set(afterAll.blueprint.nodes.map((n) => n.id));
  assert.equal(uniqueIds.size, afterAll.blueprint.nodes.length);

  // Re-scanning after applying all findings resolves the orphaned cloud & isolated node findings
  const reScan = runNetworkScanAnalysis(afterAll.blueprint, liveResources, {
    crawledProviders: ['aws'],
  });
  assert.equal(reScan.orphanedResourceCount, 0);
});

test('markupLayer computes smooth freehand arrow paths, oriented arrowheads, normalized highlight bounds, and safe storage serialization', async () => {
  const {
    buildSmoothSvgPath,
    computeArrowheadGeometry,
    computeStrokeMidpoint,
    deserializeMarkupItems,
    normalizeRectBounds,
    serializeMarkupItems,
    simplifyStrokePoints,
  } = await import('./markupLayer');

  // 1. Point simplification removes dense jitter while retaining endpoints
  const rawStroke = [
    { x: 10, y: 20 },
    { x: 11, y: 21 },
    { x: 12, y: 21.5 },
    { x: 40, y: 35 },
    { x: 95, y: 70 },
    { x: 150, y: 95 },
  ];
  const simplified = simplifyStrokePoints(rawStroke, 5);
  assert.equal(simplified[0].x, 10);
  assert.equal(simplified[simplified.length - 1].x, 150);
  assert.ok(simplified.length < rawStroke.length);

  // 2. Quadratic Bezier path & oriented arrowhead geometry
  const pathD = buildSmoothSvgPath(simplified);
  assert.ok(pathD.startsWith('M 10 20'));
  assert.ok(pathD.includes(' Q '));
  const head = computeArrowheadGeometry(simplified, 14);
  assert.ok(head !== null);
  assert.equal(head!.tip.x, 150);
  assert.ok(head!.pathD.startsWith('M ') && head!.pathD.includes(' L 150 95 L '));

  const mid = computeStrokeMidpoint(simplified);
  assert.ok(mid.x > 10 && mid.x < 150);

  // 3. Reverse-drag highlight rectangle normalization enforces positive dimensions and minimums
  const normalized = normalizeRectBounds({ x: 300, y: 240 }, { x: 120, y: 110 });
  assert.deepEqual(normalized, { x: 120, y: 110, width: 180, height: 130 });
  const minRect = normalizeRectBounds({ x: 50, y: 50 }, { x: 60, y: 55 }, 110, 68);
  assert.equal(minRect.width, 110);
  assert.equal(minRect.height, 68);

  // 4. Safe serialization/deserialization round-trip & malformed payload resilience
  const sampleItems = [
    {
      id: 'mk-1',
      kind: 'arrow' as const,
      points: simplified,
      color: 'amber' as const,
      strokeWidth: 3,
      label: 'Check hot path',
      author: 'Design Review',
      createdAt: '2026-12-05T16:00:00.000Z',
    },
    {
      id: 'mk-2',
      kind: 'sticky' as const,
      x: 180,
      y: 220,
      width: 204,
      height: 126,
      text: 'Add regional failover before launch',
      color: 'sky' as const,
      author: 'Design Review',
      createdAt: '2026-12-05T16:01:00.000Z',
    },
    {
      id: 'mk-3',
      kind: 'highlight' as const,
      x: 90,
      y: 80,
      width: 320,
      height: 210,
      label: 'PCI Scope Cluster',
      color: 'rose' as const,
      author: 'Design Review',
      createdAt: '2026-12-05T16:02:00.000Z',
    },
  ];
  const serialized = serializeMarkupItems(sampleItems);
  const restored = deserializeMarkupItems(serialized);
  assert.equal(restored.length, 3);
  assert.equal(restored[0].kind, 'arrow');
  assert.equal(restored[1].kind, 'sticky');
  assert.equal(restored[2].kind, 'highlight');
  assert.deepEqual(deserializeMarkupItems('{corrupt json'), []);
  assert.deepEqual(deserializeMarkupItems(JSON.stringify([{ id: 'bad', kind: 'unknown' }])), []);
});

test('networkLatencySimulator injects per-edge latency and packet loss and propagates real-time downstream P99, retry load, and availability impact', async () => {
  const { buildChaosPresetFaults, simulateNetworkLatency } = await import(
    './networkLatencySimulator'
  );

  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const rps = 3200;

  // 1. Zero-fault baseline parity
  const cleanSim = simulateNetworkLatency(base, rps, {});
  const directBaseline = evaluatePerformance(base, rps);
  assert.equal(cleanSim.activeFaultCount, 0);
  assert.equal(cleanSim.p99DeltaMs, 0);
  assert.equal(cleanSim.simulatedReport.endToEndP99Ms, directBaseline.endToEndP99Ms);
  assert.equal(cleanSim.simulatedReport.availabilityPct, directBaseline.availabilityPct);
  assert.equal(cleanSim.affectedDownstreamNodeIds.length, 0);

  // 2. Injecting +140ms latency on a critical-path edge directly spikes End-to-End Tail P99
  const criticalEdge = cleanSim.edgeSummaries.find((e) => e.onCriticalPath)!;
  assert.ok(criticalEdge, 'Expected at least one edge on critical path');
  const latencySim = simulateNetworkLatency(base, rps, {
    [criticalEdge.edgeId]: {
      edgeId: criticalEdge.edgeId,
      addedLatencyMs: 140,
      packetLossPct: 0,
    },
  });
  assert.equal(latencySim.activeFaultCount, 1);
  assert.ok(
    latencySim.p99DeltaMs >= 139,
    `Expected P99 delta >= 139ms, got ${latencySim.p99DeltaMs}ms`,
  );
  assert.ok(
    latencySim.affectedDownstreamNodeIds.includes(criticalEdge.targetId),
    'Expected target node of faulted edge to be flagged as downstream impacted',
  );

  // 3. Injecting 10% packet loss amplifies downstream retry RPS, raises error rate, lowers availability, and adds RTO P99 tail latency
  const lossSim = simulateNetworkLatency(base, rps, {
    [criticalEdge.edgeId]: {
      edgeId: criticalEdge.edgeId,
      addedLatencyMs: 40,
      packetLossPct: 10,
    },
  });
  assert.ok(
    lossSim.p99DeltaMs > 60,
    `Expected packet loss RTO + latency to increase P99 substantially, got +${lossSim.p99DeltaMs}ms`,
  );
  assert.ok(
    lossSim.simulatedReport.availabilityPct < lossSim.baselineReport.availabilityPct,
    'Expected packet loss to degrade end-to-end availability',
  );
  const targetImpact = lossSim.downstreamImpacts.find((n) => n.nodeId === criticalEdge.targetId)!;
  assert.ok(targetImpact.retryExtraRps > 0, 'Expected retry amplification to increase downstream arrival RPS');
  assert.ok(targetImpact.errorRateDelta > 0, 'Expected residual packet drops to raise downstream error rate');

  // 4. Chaos presets target valid edges and clearing restores exact baseline
  const presetFaults = buildChaosPresetFaults(base, cleanSim.baselineReport, 'wan-brownout');
  assert.ok(Object.keys(presetFaults).length >= 1);
  const presetSim = simulateNetworkLatency(base, rps, presetFaults);
  assert.ok(presetSim.p99DeltaMs > 100);
  const resetSim = simulateNetworkLatency(base, rps, {});
  assert.equal(resetSim.simulatedReport.endToEndP99Ms, cleanSim.baselineReport.endToEndP99Ms);
});

test('getTopCostConsumingNodes ranks strictly by replicas * monthlyCostPerReplica descending even when regional budget alerts exist', async () => {
  const { getTopCostConsumingNodes } = await import('./costCalculator');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  // Give a low-cost region a tiny budget cap so its cheap node triggers exceedsRegionalBudget,
  // verifying Top 5 still sorts purely by monthlySubtotalUsd descending.
  const lowestCostNode = [...bp.nodes].sort(
    (a, b) => a.replicas * a.monthlyCostPerReplica - b.replicas * b.monthlyCostPerReplica,
  )[0];
  const costSummary = calculateBlueprintCostSummary(bp, {
    [lowestCostNode.region]: 1,
  });

  const top5 = getTopCostConsumingNodes(costSummary, 5);
  assert.equal(top5.topNodes.length, Math.min(5, bp.nodes.length));
  assert.equal(top5.topNodes[0].rank, 1);
  assert.equal(top5.topNodes[0].relativeToLeaderPct, 100);

  for (let i = 1; i < top5.topNodes.length; i += 1) {
    assert.ok(
      top5.topNodes[i - 1].monthlySubtotalUsd >= top5.topNodes[i].monthlySubtotalUsd,
      `Expected rank #${i} ($${top5.topNodes[i - 1].monthlySubtotalUsd}) >= rank #${i + 1} ($${top5.topNodes[i].monthlySubtotalUsd})`,
    );
    assert.equal(top5.topNodes[i].rank, i + 1);
    assert.equal(
      top5.topNodes[i].monthlySubtotalUsd,
      top5.topNodes[i].replicas * top5.topNodes[i].monthlyCostPerReplica,
    );
    assert.equal(top5.topNodes[i].annualSubtotalUsd, top5.topNodes[i].monthlySubtotalUsd * 12);
  }

  const expectedTopSum = top5.topNodes.reduce((sum, e) => sum + e.monthlySubtotalUsd, 0);
  assert.equal(top5.topTotalMonthlyUsd, Number(expectedTopSum.toFixed(2)));
  assert.equal(
    Number((top5.topTotalMonthlyUsd + top5.remainingMonthlyUsd).toFixed(2)),
    costSummary.totalMonthlyCostUsd,
  );
  assert.equal(top5.topNodes.length + top5.remainingNodeCount, bp.nodes.length);

  // Scaling up a lower-cost node's replicas promotes it to #1
  lowestCostNode.replicas = 25;
  const scaledCost = calculateBlueprintCostSummary(bp);
  const scaledTop5 = getTopCostConsumingNodes(scaledCost, 5);
  assert.equal(scaledTop5.topNodes[0].nodeId, lowestCostNode.id);
  assert.equal(
    scaledTop5.topNodes[0].monthlySubtotalUsd,
    25 * lowestCostNode.monthlyCostPerReplica,
  );
});

test('pdfComparisonReport builds accurate side-by-side comparison model and diff-annotated SVG snapshot', async () => {
  const {
    buildComparisonPdfFilename,
    buildVisualComparisonModel,
    renderSideBySideComparisonSvg,
  } = await import('./pdfComparisonReport');

  const baselineBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const currentBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // 1. Modify an existing node (scale replicas up)
  const modNode = currentBp.nodes[1];
  const origReplicas = modNode.replicas;
  modNode.replicas = origReplicas + 3;

  // 2. Remove the last node + any incident edges
  const removedNode = currentBp.nodes.pop()!;
  currentBp.edges = currentBp.edges.filter(
    (e) => e.source !== removedNode.id && e.target !== removedNode.id,
  );

  // 3. Add a brand new node + connecting edge
  const addedNode = {
    ...structuredClone(baselineBp.nodes[0]),
    id: 'n-added-cache',
    name: 'Global Redis Mesh',
    serviceType: 'ElastiCache Redis',
    provider: 'gcp' as const,
    region: 'us-central1',
    replicas: 2,
    monthlyCostPerReplica: 190,
    x: 920,
    y: 420,
  };
  currentBp.nodes.push(addedNode);
  currentBp.edges.push({
    id: 'e-added-cache',
    source: currentBp.nodes[0].id,
    target: addedNode.id,
    protocol: 'gRPC',
    sync: true,
    trafficWeight: 0.45,
    latencyOverheadMs: 2,
  });

  const baselineSnapshot = {
    id: 'snap-v1',
    label: 'Release v1.0 Baseline',
    category: 'checkpoint' as const,
    timestampMs: Date.parse('2026-11-01T10:00:00.000Z'),
    blueprint: baselineBp,
  };

  const model = buildVisualComparisonModel(
    baselineSnapshot,
    currentBp,
    3200,
    undefined,
    '2026-12-05T14:00:00.000Z',
  );

  assert.equal(model.diff.addedCount, 1);
  assert.equal(model.diff.removedCount, 1);
  assert.equal(model.diff.modifiedCount, 1);
  assert.equal(model.changedNodes.length, 3);

  const expectedCostDelta =
    3 * modNode.monthlyCostPerReplica +
    addedNode.replicas * addedNode.monthlyCostPerReplica -
    removedNode.replicas * removedNode.monthlyCostPerReplica;
  assert.equal(model.deltas.monthlyCostDeltaUsd, Number(expectedCostDelta.toFixed(2)));
  assert.equal(model.deltas.annualCostDeltaUsd, Number((expectedCostDelta * 12).toFixed(2)));
  assert.ok(model.providerComparison.length >= 1);
  assert.ok(model.narrative.includes('Release v1.0 Baseline'));

  const svg = renderSideBySideComparisonSvg(model, 1280, 560);
  assert.ok(svg.startsWith('<svg ') && svg.endsWith('</svg>'));
  assert.ok(svg.includes('BASELINE'));
  assert.ok(svg.includes('CURRENT'));
  assert.ok(svg.includes('+ ADDED'));
  assert.ok(svg.includes('- REMOVED'));
  assert.ok(svg.includes('~ BEFORE'));
  assert.ok(svg.includes('~ AFTER'));
  assert.ok(svg.includes('Global Redis Mesh'));
  assert.ok(svg.includes(removedNode.name.slice(0, 12)));

  assert.equal(
    buildComparisonPdfFilename('Multi Cloud FinTech!'),
    'multi-cloud-fintech-comparison-report.pdf',
  );
});

test('nodeMetadata validates tags and propagates them into cost reports, Archify docs, Terraform HCL, and blueprint diffs', async () => {
  const {
    aggregateCostByMetadataTags,
    removeNodeMetadataTag,
    upsertNodeMetadataTag,
  } = await import('./nodeMetadata');
  const { computeBlueprintDiff } = await import('./blueprintDiff');
  const { generateArchifyDocumentation, generateTerraformMultiCloudHcl } = await import(
    './diagramsSync'
  );

  const baselineBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const taggedBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // Rejects invalid key syntax and empty value
  const invalidKey = upsertNodeMetadataTag(undefined, 'bad key!!', 'FIN-402');
  assert.ok(invalidKey.error);
  const emptyVal = upsertNodeMetadataTag(undefined, 'cost-center', '   ');
  assert.ok(emptyVal.error);

  // Upserts valid tags on AWS, GCP, and Hybrid nodes
  const awsNode = taggedBp.nodes.find((n) => n.provider === 'aws')!;
  const gcpNode = taggedBp.nodes.find((n) => n.provider === 'gcp')!;
  const up1 = upsertNodeMetadataTag(awsNode.metadataTags, 'cost-center', 'FIN-402');
  assert.equal(up1.error, undefined);
  const up2 = upsertNodeMetadataTag(up1.tags, 'owner', 'payments-core');
  awsNode.metadataTags = up2.tags;
  gcpNode.metadataTags = upsertNodeMetadataTag(gcpNode.metadataTags, 'cost-center', 'FIN-402').tags;

  // Cost summary carries metadataTags on line items and aggregates spend by tag
  const cost = calculateBlueprintCostSummary(taggedBp);
  const awsCostRow = cost.nodeLineItems.find((c) => c.nodeId === awsNode.id)!;
  assert.equal(awsCostRow.metadataTags?.['cost-center'], 'FIN-402');
  assert.equal(awsCostRow.metadataTags?.owner, 'payments-core');

  const tagAlloc = aggregateCostByMetadataTags(taggedBp.nodes);
  const finAlloc = tagAlloc.find((r) => r.tagKey === 'cost-center' && r.tagValue === 'FIN-402')!;
  assert.equal(finAlloc.nodeCount, 2);
  assert.equal(
    finAlloc.monthlyCostUsd,
    Number(
      (
        awsNode.replicas * awsNode.monthlyCostPerReplica +
        gcpNode.replicas * gcpNode.monthlyCostPerReplica
      ).toFixed(2),
    ),
  );

  // Archify documentation includes Metadata Tags column and FinOps allocation table
  const perf = evaluatePerformance(taggedBp, 3200);
  const docs = generateArchifyDocumentation(taggedBp, perf);
  assert.ok(docs.includes('Metadata Tags'));
  assert.ok(docs.includes('cost-center=FIN-402'));
  assert.ok(docs.includes('### Custom Metadata Tag Cost Allocation'));

  // Terraform HCL emits tags for AWS and labels for GCP
  const tf = generateTerraformMultiCloudHcl(taggedBp);
  assert.ok(tf.includes('"cost-center" = "FIN-402"'));
  assert.ok(tf.includes('"owner" = "payments-core"'));

  // Blueprint diff detects metadata tag changes
  const diff = computeBlueprintDiff(baselineBp, taggedBp);
  const awsDiff = diff.nodes.find((d) => d.nodeId === awsNode.id)!;
  assert.equal(awsDiff.status, 'modified');
  assert.ok(awsDiff.changes.some((c) => c.field === 'metadataTags'));

  // Removing a tag returns empty record when no tags remain
  const afterRemove = removeNodeMetadataTag(gcpNode.metadataTags, 'cost-center');
  assert.deepEqual(afterRemove, {});
});

test('csvInventoryExport generates RFC 4180 accounting spreadsheet with dynamic tag columns and formula-injection neutralization', async () => {
  const { escapeCsvCell, generateCsvInventory } = await import('./csvInventoryExport');

  // Formula-injection prefixes are neutralized with a leading apostrophe
  assert.equal(escapeCsvCell('=SUM(A1:A9)'), "'=SUM(A1:A9)");
  assert.equal(escapeCsvCell('+cmd|calc'), "'+cmd|calc");
  assert.equal(escapeCsvCell('normal, "quoted"'), '"normal, ""quoted"""');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  bp.nodes[0].metadataTags = {
    'cost-center': 'FIN-402',
    'formula-test': '=HYPERLINK("http://evil")',
  };

  const cost = calculateBlueprintCostSummary(bp);
  const perf = evaluatePerformance(bp, 3200);
  const compliance = evaluateCompliance(bp);
  const exported = generateCsvInventory(bp, cost, perf, compliance);

  assert.equal(exported.rowCount, bp.nodes.length);
  assert.deepEqual(exported.dynamicTagKeys, ['cost-center', 'formula-test']);
  assert.equal(exported.totalMonthlyCostUsd, cost.totalMonthlyCostUsd);
  assert.equal(exported.totalAnnualCostUsd, cost.projectedAnnualCostUsd);
  assert.ok(exported.filename.endsWith('-inventory-costs.csv'));

  // Starts with UTF-8 BOM and uses CRLF line endings
  assert.ok(exported.csvContent.startsWith('\uFEFF'));
  const lines = exported.csvContent.slice(1).trimEnd().split('\r\n');
  // Header + N node rows + TOTAL summary row
  assert.equal(lines.length, bp.nodes.length + 2);
  assert.ok(lines[0].includes('Tag: cost-center'));
  assert.ok(lines[0].includes('Tag: formula-test'));
  assert.ok(lines[1].includes('FIN-402'));
  assert.ok(lines[1].includes(`"'=HYPERLINK(`));
  assert.ok(lines[lines.length - 1].startsWith('TOTAL,'));
  assert.ok(lines[lines.length - 1].includes(cost.totalMonthlyCostUsd.toFixed(2)));
});

test('mcpServer handles MCP 2025-06-18 lifecycle, tools, resources, prompts, and metadata tag mutations', async () => {
  const { handleMcpJsonRpcRequest, MCP_PROTOCOL_VERSION, MCP_TOOLS_CATALOG } = await import(
    '../server/mcpServer'
  );

  let liveBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const makeCtx = () => ({
    blueprint: liveBp,
    targetRps: 3600,
    projectId: liveBp.id,
    tenantName: 'FinTech Core Platform',
    onMutateBlueprint: (next: typeof liveBp) => {
      liveBp = next;
    },
  });

  // 1. initialize handshake
  const initRes = handleMcpJsonRpcRequest({ jsonrpc: '2.0', id: 1, method: 'initialize' }, makeCtx());
  assert.ok(initRes && 'result' in initRes);
  assert.equal(initRes.result.protocolVersion, MCP_PROTOCOL_VERSION);

  // 2. notifications/initialized without id returns null (HTTP 202)
  const notifRes = handleMcpJsonRpcRequest(
    { jsonrpc: '2.0', method: 'notifications/initialized' },
    makeCtx(),
  );
  assert.equal(notifRes, null);

  // 3. tools/list returns full 7-tool catalog
  const toolsList = handleMcpJsonRpcRequest({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, makeCtx());
  assert.ok(toolsList && 'result' in toolsList);
  assert.equal((toolsList.result.tools as unknown[]).length, MCP_TOOLS_CATALOG.length);

  // 4. tools/call: update_node_metadata_tags mutates blueprint & flows into calculate_cost_report and export_inventory_csv
  const targetNodeId = liveBp.nodes[0].id;
  const tagCall = handleMcpJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 3,
      method: 'tools/call',
      params: {
        name: 'update_node_metadata_tags',
        arguments: { nodeId: targetNodeId, key: 'cost-center', value: 'FIN-999' },
      },
    },
    makeCtx(),
  );
  assert.ok(tagCall && 'result' in tagCall);
  assert.equal(liveBp.nodes[0].metadataTags?.['cost-center'], 'FIN-999');

  // Validation error on invalid key returns isError: true tool payload
  const badTagCall = handleMcpJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 4,
      method: 'tools/call',
      params: {
        name: 'update_node_metadata_tags',
        arguments: { nodeId: targetNodeId, key: 'invalid key!', value: 'X' },
      },
    },
    makeCtx(),
  );
  assert.ok(badTagCall && 'result' in badTagCall && badTagCall.result.isError === true);

  // 5. tools/call: calculate_cost_report & export_inventory_csv reflect the new tag
  const costCall = handleMcpJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 5,
      method: 'tools/call',
      params: { name: 'calculate_cost_report', arguments: { topLimit: 5 } },
    },
    makeCtx(),
  );
  assert.ok(costCall && 'result' in costCall);
  const costPayload = costCall.result.structuredContent as {
    totalMonthlyCostUsd: number;
    metadataTagAllocation: Array<{ tagKey: string; tagValue: string }>;
  };
  assert.ok(costPayload.totalMonthlyCostUsd > 0);
  assert.ok(
    costPayload.metadataTagAllocation.some(
      (t) => t.tagKey === 'cost-center' && t.tagValue === 'FIN-999',
    ),
  );

  // 6. resources/read for strataarch://inventory/csv returns text/csv containing FIN-999
  const csvResource = handleMcpJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 6,
      method: 'resources/read',
      params: { uri: 'strataarch://inventory/csv' },
    },
    makeCtx(),
  );
  assert.ok(csvResource && 'result' in csvResource);
  const contents = csvResource.result.contents as Array<{ mimeType: string; text: string }>;
  assert.equal(contents[0].mimeType, 'text/csv');
  assert.ok(contents[0].text.includes('FIN-999'));

  // 7. prompts/get hydrates live metrics into well-architected-review prompt
  const promptRes = handleMcpJsonRpcRequest(
    {
      jsonrpc: '2.0',
      id: 7,
      method: 'prompts/get',
      params: { name: 'well-architected-review', arguments: { focusPillar: 'cost-optimization' } },
    },
    makeCtx(),
  );
  assert.ok(promptRes && 'result' in promptRes);
  const messages = promptRes.result.messages as Array<{ content: { text: string } }>;
  assert.ok(messages[0].content.text.includes('cost-optimization'));
});

test('generateGraphvizDotExport builds valid DOT topology with options, escaping, clusters, telemetry, and tags', () => {
  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  bp.nodes[0].name = 'API "Edge" \\ Ingress\nGateway';
  bp.nodes[0].metadataTags = {
    'cost-center': 'FIN-404',
    owner: 'platform-"core"',
  };

  const perf = evaluatePerformance(bp, 2500);
  const cost = calculateBlueprintCostSummary(bp);

  // Default clustered LR/ortho export
  const lrResult = generateGraphvizDotExport(bp, undefined, perf, cost);
  assert.ok(lrResult.dotContent.includes('digraph '));
  assert.ok(lrResult.dotContent.includes('rankdir=LR,'));
  assert.ok(lrResult.dotContent.includes('splines=ortho,'));
  assert.ok(lrResult.dotContent.includes('subgraph "cluster_'));
  assert.ok(lrResult.dotContent.includes('->'));
  assert.equal(lrResult.nodeCount, bp.nodes.length);
  assert.equal(lrResult.edgeCount, bp.edges.length);
  assert.ok(lrResult.clusterCount >= 1);
  assert.ok(lrResult.byteSize > 0 && lrResult.lineCount > 10);

  // Escaping protects DOT string literals from quotes, backslashes, and raw newlines
  assert.equal(escapeDotString('A "B" \\ C\nD'), 'A \\"B\\" \\\\ C\\nD');
  assert.ok(lrResult.dotContent.includes('API \\"Edge\\" \\\\ Ingress\\nGateway'));
  assert.ok(lrResult.dotContent.includes('cost-center=FIN-404'));
  assert.ok(lrResult.dotContent.includes('owner=platform-\\"core\\"'));
  assert.ok(lrResult.dotContent.includes('/mo'));

  // Flat TB/curved export with telemetry and metadata tags disabled
  const flatResult = generateGraphvizDotExport(
    bp,
    {
      rankdir: 'TB',
      splines: 'curved',
      groupByProvider: false,
      includeTelemetryAndCost: false,
      includeMetadataTags: false,
    },
    perf,
    cost,
  );
  assert.ok(flatResult.dotContent.includes('rankdir=TB,'));
  assert.ok(flatResult.dotContent.includes('splines=curved,'));
  assert.equal(flatResult.clusterCount, 0);
  assert.ok(!flatResult.dotContent.includes('subgraph "cluster_'));
  assert.ok(!flatResult.dotContent.includes('cost-center=FIN-404'));

  // Identifier deduplication and filename sanitization
  const used = new Set<string>();
  const id1 = sanitizeDotNodeId('123-bad id!', used);
  const id2 = sanitizeDotNodeId('123-bad id!', used);
  assert.match(id1, /^[A-Za-z_][A-Za-z0-9_]*$/);
  assert.notEqual(id1, id2);
  assert.equal(buildDotExportFilename('FinTech Core / Prod!'), 'fintech-core-prod-topology.dot');
});

test('analyzeDiscoveredCloudResources filters existing blueprint nodes and applies new suggestions idempotently', () => {
  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const existingAwsNode = bp.nodes.find((n) => n.provider === 'aws') ?? bp.nodes[0];
  const provider = existingAwsNode.provider === 'aws' ? 'aws' : 'gcp';

  const liveResources: DiscoveredCloudResource[] = [
    // Matches existing node by provider + normalized name
    {
      externalId: 'arn:aws:ecs:us-east-1:123456789012:service/existing-match',
      name: existingAwsNode.name,
      provider,
      nativeType: 'ecs:service',
      region: existingAwsNode.region,
      replicaCount: existingAwsNode.replicas,
      tags: { env: 'prod' },
    },
    // Net-new running cache resource
    {
      externalId: 'arn:aws:elasticache:us-east-1:123456789012:cluster:settlement-redis-cache',
      name: 'settlement-redis-cache',
      provider,
      nativeType: 'elasticache:cluster',
      region: 'us-east-1',
      replicaCount: 2,
      tags: { 'cost-center': 'FIN-202', 'invalid key!': 'dropped', team: 'payments' },
    },
    // Net-new running messaging resource
    {
      externalId: 'arn:aws:sqs:us-east-1:123456789012:audit-event-queue',
      name: 'audit-event-queue',
      provider,
      nativeType: 'sqs:queue',
      region: 'us-east-1',
      replicaCount: 3,
      tags: { env: 'staging' },
    },
  ];

  const report = analyzeDiscoveredCloudResources(liveResources, bp, {
    provider,
    scopeLabel: 'us-east-1',
  });

  assert.equal(report.readOnly, true);
  assert.equal(report.totalRunningResources, 3);
  assert.equal(report.alreadyInBlueprintCount, 1);
  assert.equal(report.suggestedAdditionsCount, 2);
  assert.equal(report.matchedExisting[0].matchedNodeId, existingAwsNode.id);
  assert.ok(report.estimatedAddedMonthlyCostUsd > 0);

  const redisSuggestion = report.suggestedAdditions.find(
    (s) => s.proposedNode.name === 'settlement-redis-cache',
  );
  assert.ok(redisSuggestion, 'Expected settlement-redis-cache suggestion');
  assert.equal(redisSuggestion.proposedNode.metadataTags?.['cost-center'], 'FIN-202');
  assert.equal(redisSuggestion.proposedNode.metadataTags?.['team'], 'payments');
  assert.equal(redisSuggestion.proposedNode.metadataTags?.['invalid key!'], undefined);
  assert.ok(redisSuggestion.suggestedEdges.length >= 1, 'Expected inferred edges to existing blueprint');

  // Applying suggestions adds nodes & edges cleanly
  const applied = applyCloudDiscoverySuggestions(bp, report.suggestedAdditions);
  assert.equal(applied.addedNodesCount, 2);
  assert.equal(applied.blueprint.nodes.length, bp.nodes.length + 2);
  assert.ok(applied.addedEdgesCount >= 1);

  // Re-applying the same suggestions is completely idempotent
  const appliedAgain = applyCloudDiscoverySuggestions(applied.blueprint, report.suggestedAdditions);
  assert.equal(appliedAgain.addedNodesCount, 0);
  assert.equal(appliedAgain.addedEdgesCount, 0);
  assert.equal(appliedAgain.blueprint.nodes.length, applied.blueprint.nodes.length);

  // Re-running discovery after adding them now reports 0 net-new suggestions
  const postReport = analyzeDiscoveredCloudResources(liveResources, applied.blueprint, {
    provider,
    scopeLabel: 'us-east-1',
  });
  assert.equal(postReport.alreadyInBlueprintCount, 3);
  assert.equal(postReport.suggestedAdditionsCount, 0);
});

test('Quick Snapshot creates immutable numbered checkpoints and prepends to history', () => {
  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const first = createQuickCheckpointSnapshot(bp, [], 1_733_440_000_000);
  assert.equal(first.checkpointNumber, 1);
  assert.equal(first.nextCheckpoints.length, 1);
  assert.equal(first.snapshot.category, 'checkpoint');
  assert.ok(first.snapshot.label.includes('Snapshot #1'));
  assert.ok(first.snapshot.label.includes(`${bp.nodes.length} nodes`));

  // Mutating original blueprint must not mutate saved snapshot
  const originalFirstNodeName = bp.nodes[0].name;
  bp.nodes[0].name = 'Mutated Live Node';
  assert.equal(first.snapshot.blueprint.nodes[0].name, originalFirstNodeName);

  const second = createQuickCheckpointSnapshot(bp, first.nextCheckpoints, 1_733_440_060_000);
  assert.equal(second.checkpointNumber, 2);
  assert.equal(second.nextCheckpoints.length, 2);
  assert.equal(second.nextCheckpoints[0].id, second.snapshot.id);
  assert.equal(second.nextCheckpoints[1].id, first.snapshot.id);
});

test('Suggested Resources popover scores neighboring node categories, avoids overlap, and clamps bounds', () => {
  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const ingressNode = bp.nodes.find((n) => n.category === 'ingress')!;
  const nearIngress = computeCanvasSuggestedResources(bp, {
    x: ingressNode.x - 80,
    y: ingressNode.y + 44,
  });

  assert.equal(nearIngress.suggestions.length, 4);
  assert.ok(nearIngress.neighborNodes.length >= 1);
  assert.equal(nearIngress.neighborNodes[0].node.id, ingressNode.id);
  assert.ok(
    nearIngress.suggestions.some(
      (s) => s.catalogItem.category === 'compute' || s.catalogItem.category === 'security',
    ),
    'Expected compute or security suggestions near ingress node',
  );
  for (const suggestion of nearIngress.suggestions) {
    assert.ok(suggestion.suggestedLink !== null, 'Expected suggestedLink on non-empty canvas');
    assert.ok(Number.isFinite(suggestion.placementX) && Number.isFinite(suggestion.placementY));
  }

  // Clicking near a Tier 3 database node prioritizes compute/storage/observability
  const dbNode = bp.nodes.find((n) => n.category === 'database')!;
  const nearDb = computeCanvasSuggestedResources(bp, {
    x: dbNode.x + 280,
    y: dbNode.y + 44,
  });
  assert.equal(nearDb.neighborNodes[0].node.id, dbNode.id);
  assert.ok(
    nearDb.suggestions.some(
      (s) => s.catalogItem.category === 'compute' || s.catalogItem.category === 'storage',
    ),
    'Expected compute or storage suggestions near database node',
  );

  // Empty blueprint returns starter suggestions without neighbor links
  const emptyBp = { ...structuredClone(bp), nodes: [], edges: [] };
  const emptyResult = computeCanvasSuggestedResources(emptyBp, { x: 400, y: 300 });
  assert.equal(emptyResult.neighborNodes.length, 0);
  assert.equal(emptyResult.suggestions.length, 4);
  assert.equal(emptyResult.suggestions[0].suggestedLink, null);

  // Viewport clamping keeps popover inside margins
  const clampedRightBottom = clampPopoverScreenPosition(1390, 860, 1440, 900, 328, 310, 12);
  assert.ok(clampedRightBottom.left + 328 <= 1440 - 12);
  assert.ok(clampedRightBottom.top + 310 <= 900 - 12);
  const clampedTopLeft = clampPopoverScreenPosition(-40, -20, 1440, 900, 328, 310, 12);
  assert.equal(clampedTopLeft.left, 12);
  assert.equal(clampedTopLeft.top, 12);
});

test('Architecture-from-Spec validates inputs and normalizes candidate topologies with SLA scoring', () => {
  const invalidShort = validateArchitectureSpecInput({ specification: 'too short' });
  assert.equal(invalidShort.valid, false);
  assert.ok(invalidShort.error && invalidShort.error.includes('15 characters'));

  const validPreset = validateArchitectureSpecInput({
    ...SPEC_REQUIREMENT_PRESETS[0].input,
    targetRps: 500000, // should clamp to 100000
    preferredProviders: ['aws', 'on-prem', 'invalid-cloud'],
  });
  assert.equal(validPreset.valid, true);
  assert.ok(validPreset.sanitized);
  assert.equal(validPreset.sanitized.targetRps, 100000);
  assert.deepEqual(validPreset.sanitized.preferredProviders, ['aws', 'on-prem']);

  const spec = SPEC_REQUIREMENT_PRESETS[0].input;
  const rawLlmPayload = {
    candidates: [
      {
        strategyLabel: 'Option A: Low-Latency Rust Edge + Aurora',
        name: 'Clearing Fast-Path Mesh',
        subtitle: 'Active-active Rust clearing workers',
        paradigm: 'microservices',
        deploymentStrategy: 'Active-Active Multi-Cloud',
        description: 'High-throughput synchronous clearing path.',
        rationale: 'Minimizes serialization overhead via gRPC and Rust workers.',
        strengths: ['Sub-25ms P99 latency', 'Multi-AZ quorum'],
        constraints: ['Higher baseline replica cost'],
        nodes: [
          { id: 'gw', name: 'Edge ALB', provider: 'aws', category: 'ingress', runtime: 'managed', replicas: 2 },
          { id: 'svc', name: 'Clearing Engine', provider: 'aws', category: 'compute', runtime: 'rust', replicas: 3 },
          { id: 'bus', name: 'Audit Kafka', provider: 'gcp', category: 'messaging', runtime: 'managed', replicas: 2 },
          { id: 'vault', name: 'Sovereign Ledger DB', provider: 'on-prem', category: 'database', runtime: 'managed', replicas: 2 },
          { id: 'orphan', name: 'OTel Collector', provider: 'hybrid', category: 'observability', runtime: 'go', replicas: 2 },
        ],
        edges: [
          { source: 'gw', target: 'svc', protocol: 'HTTP/2', trafficWeight: 0.9 },
          // Direct Tier 0 -> Tier 3 bypass should be filtered out automatically
          { source: 'gw', target: 'vault', protocol: 'SQL/TLS', trafficWeight: 0.5 },
          // HTTP/2 to on-prem should upgrade to WireGuard
          { source: 'svc', target: 'vault', protocol: 'HTTP/2', trafficWeight: 0.8 },
          { source: 'svc', target: 'bus', protocol: 'EventStream', trafficWeight: 0.5 },
        ],
      },
    ],
  };

  const normalized = normalizeGeneratedCandidates(rawLlmPayload, spec, '2026-12-05T15:00:00.000Z');
  assert.equal(normalized.length, 1);
  const cand = normalized[0];
  assert.equal(cand.blueprint.nodes.length, 5);

  // Verify direct Tier 0 -> Tier 3 edge was dropped
  const gwNode = cand.blueprint.nodes.find((n) => n.name === 'Edge ALB')!;
  const vaultNode = cand.blueprint.nodes.find((n) => n.name === 'Sovereign Ledger DB')!;
  const svcNode = cand.blueprint.nodes.find((n) => n.name === 'Clearing Engine')!;
  const orphanNode = cand.blueprint.nodes.find((n) => n.name === 'OTel Collector')!;

  assert.equal(
    cand.blueprint.edges.some((e) => e.source === gwNode.id && e.target === vaultNode.id),
    false,
    'Tier 0 -> Tier 3 bypass edge must be stripped',
  );
  const onPremEdge = cand.blueprint.edges.find(
    (e) => e.source === svcNode.id && e.target === vaultNode.id,
  );
  assert.ok(onPremEdge);
  assert.equal(onPremEdge.protocol, 'WireGuard', 'Cross on-prem HTTP/2 must upgrade to WireGuard');

  // Orphan node was auto-wired into topology
  assert.equal(
    cand.blueprint.edges.some((e) => e.source === orphanNode.id || e.target === orphanNode.id),
    true,
    'Disconnected node must be auto-wired into candidate topology',
  );

  assert.ok(cand.estimatedMonthlyCostUsd > 0);
  assert.ok(cand.estimatedP99Ms > 0);
  assert.ok(cand.requirementFitScore >= 35 && cand.requirementFitScore <= 99);
});

test('Compliance Heatmap classifies red policy/budget violations, yellow best-practice warnings, and green compliant nodes', async () => {
  const { evaluateComplianceHeatmap } = await import('./complianceAndSecurityEngine');
  const { evaluateCanvasHeatmap } = await import('./heatmapEngine');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf = evaluatePerformance(bp, 3200);
  const comp = evaluateCompliance(bp);
  const cost = calculateBlueprintCostSummary(bp);

  const report = evaluateComplianceHeatmap(bp, comp, cost);
  assert.equal(report.active, true);

  // Red ('violation'): n-risk-py (ENV-001 staging contamination), n-order-rust & n-aurora (us-east-1 budget cap exceeded)
  assert.equal(report.nodesById['n-risk-py'].band, 'violation');
  assert.equal(report.nodesById['n-risk-py'].fillHex, '#ef4444');
  assert.equal(report.nodesById['n-order-rust'].band, 'violation');
  assert.equal(report.nodesById['n-aurora'].band, 'violation');
  assert.equal(report.violationNodeCount, 3);

  // Yellow ('warning'): n-gateway-go & n-pubsub (europe-west1 at ~79% budget cap + missing OTLP link on gateway)
  assert.equal(report.nodesById['n-gateway-go'].band, 'warning');
  assert.equal(report.nodesById['n-gateway-go'].fillHex, '#eab308');
  assert.equal(report.nodesById['n-pubsub'].band, 'warning');
  assert.equal(report.warningNodeCount, 2);

  // Green ('compliant'): n-edge & n-otel
  assert.equal(report.nodesById['n-edge'].band, 'compliant');
  assert.equal(report.nodesById['n-edge'].fillHex, '#10b981');
  assert.equal(report.nodesById['n-otel'].band, 'compliant');
  assert.equal(report.compliantNodeCount, 2);

  // Unified evaluateCanvasHeatmap(..., 'compliance', ...) maps bands cleanly to hot/warm/cool
  const unified = evaluateCanvasHeatmap(bp, perf, 'compliance', comp, cost);
  assert.equal(unified.active, true);
  assert.equal(unified.mode, 'compliance');
  assert.equal(unified.hotNodeCount, 3);
  assert.equal(unified.warmNodeCount, 2);
  assert.equal(unified.coolNodeCount, 2);
  assert.equal(unified.nodesById['n-risk-py'].band, 'hot');
  assert.equal(unified.nodesById['n-gateway-go'].band, 'warm');
  assert.equal(unified.nodesById['n-edge'].band, 'cool');
});

test('Smart Layout Engine organizes nodes by functional tier, preserves intra-tier caller->callee order, and untangles edge crossings', async () => {
  const { countEdgeCrossings, runSmartForceLayout } = await import('./smartLayoutEngine');
  const { CANVAS_NODE_HEIGHT, CANVAS_NODE_WIDTH } = await import('./canvasGeometry');

  // 1. Default template layout: verify tier monotonicity + intra-tier ordering (n-gateway-go -> n-order-rust)
  const base = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const resBase = runSmartForceLayout(base);
  const byId = new Map(resBase.blueprint.nodes.map((n) => [n.id, n]));

  assert.ok(byId.get('n-edge')!.x < byId.get('n-gateway-go')!.x, 'Tier 0 precedes Tier 1');
  assert.ok(byId.get('n-edge')!.x < byId.get('n-risk-py')!.x, 'Tier 0 precedes all Tier 1 nodes');
  assert.ok(
    byId.get('n-gateway-go')!.x < byId.get('n-order-rust')!.x,
    'Intra-tier caller (gateway) precedes callee (order core)',
  );
  assert.ok(byId.get('n-order-rust')!.x < byId.get('n-pubsub')!.x, 'Tier 1 precedes Tier 2');
  assert.ok(byId.get('n-pubsub')!.x < byId.get('n-aurora')!.x, 'Tier 2 precedes Tier 3');
  assert.equal(resBase.crossingsAfter, 0, 'Solved template 0 topology should have 0 edge crossings');

  // Ensure zero bounding-box overlap among solved nodes
  const solvedNodes = resBase.blueprint.nodes;
  for (let i = 0; i < solvedNodes.length; i += 1) {
    for (let j = i + 1; j < solvedNodes.length; j += 1) {
      const a = solvedNodes[i];
      const b = solvedNodes[j];
      const overlapX = Math.abs(a.x - b.x) < CANVAS_NODE_WIDTH;
      const overlapY = Math.abs(a.y - b.y) < CANVAS_NODE_HEIGHT;
      assert.equal(overlapX && overlapY, false, `Nodes ${a.id} and ${b.id} must not overlap`);
    }
  }

  // 2. Tangled bipartite/multi-tier topology with deliberate crossed connectors & reversed X coordinates
  const tangled = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  tangled.nodes = [
    { ...tangled.nodes[0], id: 'ing-top', tier: 0, category: 'ingress', x: 920, y: 100 },
    { ...tangled.nodes[0], id: 'ing-bot', tier: 0, category: 'ingress', x: 920, y: 380 },
    { ...tangled.nodes[1], id: 'svc-a', tier: 1, category: 'compute', x: 500, y: 400 },
    { ...tangled.nodes[2], id: 'svc-b', tier: 1, category: 'compute', x: 500, y: 100 },
    { ...tangled.nodes[5], id: 'db-a', tier: 3, category: 'database', x: 80, y: 100 },
    { ...tangled.nodes[5], id: 'db-b', tier: 3, category: 'database', x: 80, y: 400 },
  ];
  // ing-top -> svc-a (starts bottom) -> db-a (starts top), while ing-bot -> svc-b (starts top) -> db-b (starts bottom) => 2 X-crossings!
  tangled.edges = [
    { id: 'x1', source: 'ing-top', target: 'svc-a', protocol: 'gRPC', sync: true, trafficWeight: 1, latencyOverheadMs: 1 },
    { id: 'x2', source: 'ing-bot', target: 'svc-b', protocol: 'gRPC', sync: true, trafficWeight: 1, latencyOverheadMs: 1 },
    { id: 'x3', source: 'svc-a', target: 'db-a', protocol: 'SQL/TLS', sync: true, trafficWeight: 1, latencyOverheadMs: 1 },
    { id: 'x4', source: 'svc-b', target: 'db-b', protocol: 'SQL/TLS', sync: true, trafficWeight: 1, latencyOverheadMs: 1 },
  ];

  const initialCrossings = countEdgeCrossings(tangled.nodes, tangled.edges);
  assert.equal(initialCrossings, 2, 'Tangled setup should start with 2 crossings');

  const untangled = runSmartForceLayout(tangled);
  assert.equal(untangled.crossingsBefore, 2);
  assert.equal(untangled.crossingsAfter, 0, 'Force-directed Smart Layout should untangle parallel lanes to 0 crossings');
  const uMap = new Map(untangled.blueprint.nodes.map((n) => [n.id, n]));
  assert.ok(uMap.get('ing-top')!.x < uMap.get('svc-a')!.x);
  assert.ok(uMap.get('svc-a')!.x < uMap.get('db-a')!.x);
});

test('Security Hotspots engine detects exposure vectors and 1-click hardening resolves all hotspots to 0', async () => {
  const {
    analyzeSecurityHotspots,
    hardenAllSecurityHotspots,
    hardenSecurityHotspot,
  } = await import('./complianceAndSecurityEngine');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  // Also strip WAF from n-edge so HS-WAF is exercised alongside ENV-001, HS-XCLOUD, HS-KMS, and HS-AUDIT
  const unshieldedBp = {
    ...bp,
    nodes: bp.nodes.map((n) =>
      n.id === 'n-edge'
        ? { ...n, name: 'Public Edge Router', serviceType: 'Public Ingress', libraries: ['anycast'] }
        : n,
    ),
  };

  const initial = analyzeSecurityHotspots(unshieldedBp);
  assert.ok(initial.totalCount >= 5, 'Expected multiple security hotspots across categories');
  assert.equal(initial.postureStatus, 'high-exposure');
  const codes = new Set(initial.hotspots.map((h) => h.code));
  assert.ok(codes.has('ENV-001'));
  assert.ok(codes.has('HS-WAF'));
  assert.ok(codes.has('HS-XCLOUD'));
  assert.ok(codes.has('HS-KMS'));
  assert.ok(codes.has('HS-AUDIT'));

  // Harden single top hotspot immutably
  const topHotspot = initial.hotspots[0];
  const afterOne = hardenSecurityHotspot(unshieldedBp, topHotspot);
  assert.equal(analyzeSecurityHotspots(unshieldedBp).totalCount, initial.totalCount, 'Input blueprint must not mutate');
  const afterOneReport = analyzeSecurityHotspots(afterOne);
  assert.ok(afterOneReport.totalCount < initial.totalCount, 'Hardening 1 hotspot must reduce hotspot count');

  // Harden all security hotspots to clean posture
  const hardenedAll = hardenAllSecurityHotspots(unshieldedBp);
  assert.ok(hardenedAll.resolvedCount >= 5);
  const finalReport = analyzeSecurityHotspots(hardenedAll.blueprint);
  assert.equal(finalReport.totalCount, 0);
  assert.equal(finalReport.postureStatus, 'hardened');
});

test('Selection-Box engine normalizes reverse-dragged rectangles, intersects/contains nodes, preserves group-drag relative offsets, and bulk-configures nodes simultaneously', async () => {
  const {
    applyCanvasBulkNodePatch,
    computeGroupMovePositions,
    computeGroupSelectionBounds,
    findNodesInSelectionBox,
    mergeSelectionIds,
    normalizeSelectionBox,
    toggleNodeInSelection,
  } = await import('./canvasSelectionAndTelemetry');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // 1. Reverse-diagonal marquee normalization (bottom-right -> top-left)
  const box = normalizeSelectionBox({ x: 640, y: 460 }, { x: 60, y: 70 });
  assert.equal(box.minX, 60);
  assert.equal(box.minY, 70);
  assert.equal(box.maxX, 640);
  assert.equal(box.maxY, 460);
  assert.equal(box.width, 580);
  assert.equal(box.height, 390);

  // 2. Intersect vs contain hit-testing
  const intersectedIds = findNodesInSelectionBox(bp.nodes, box, 224, 96, 'intersect');
  const containedIds = findNodesInSelectionBox(bp.nodes, box, 224, 96, 'contain');
  assert.ok(intersectedIds.length >= 3, 'Expected selection box to intersect multiple nodes');
  assert.ok(intersectedIds.includes('n-edge'));
  assert.ok(intersectedIds.includes('n-gateway-go'));
  assert.ok(
    containedIds.every((id) => intersectedIds.includes(id)),
    'Every contained node must also be intersected',
  );

  // Tiny click jitter (<2px) selects 0 nodes
  const tinyClickBox = normalizeSelectionBox({ x: 100, y: 100 }, { x: 101, y: 101 });
  assert.deepEqual(findNodesInSelectionBox(bp.nodes, tinyClickBox), []);

  // 3. Additive selection merge & Shift-click toggle
  const merged = mergeSelectionIds(['n-edge'], ['n-gateway-go', 'n-risk-py'], true);
  assert.deepEqual(merged, ['n-edge', 'n-gateway-go', 'n-risk-py']);
  const replaced = mergeSelectionIds(['n-edge'], ['n-gateway-go', 'n-risk-py'], false);
  assert.deepEqual(replaced, ['n-gateway-go', 'n-risk-py']);
  assert.deepEqual(toggleNodeInSelection(['n-edge', 'n-gateway-go'], 'n-edge'), ['n-gateway-go']);
  assert.deepEqual(toggleNodeInSelection(['n-gateway-go'], 'n-risk-py'), [
    'n-gateway-go',
    'n-risk-py',
  ]);

  // 4. Group selection bounds & simultaneous group drag preserving exact pairwise offsets
  const selectedIds = ['n-edge', 'n-gateway-go', 'n-risk-py'];
  const groupBounds = computeGroupSelectionBounds(bp.nodes, selectedIds, 224, 96, 14);
  assert.ok(groupBounds !== null);
  assert.ok(groupBounds.width > 224 && groupBounds.height > 96);
  assert.equal(computeGroupSelectionBounds(bp.nodes, ['n-edge']), null);

  const initialMap = new Map(
    bp.nodes.filter((n) => selectedIds.includes(n.id)).map((n) => [n.id, { x: n.x, y: n.y }]),
  );
  const edgeStart = initialMap.get('n-edge')!;
  const gwStart = initialMap.get('n-gateway-go')!;
  const riskStart = initialMap.get('n-risk-py')!;

  const movedUpdates = computeGroupMovePositions(
    initialMap,
    selectedIds,
    'n-gateway-go',
    gwStart.x + 96,
    gwStart.y - 48,
  );
  assert.equal(movedUpdates.length, 3);
  const movedById = new Map(movedUpdates.map((u) => [u.id, u]));
  assert.equal(movedById.get('n-edge')!.x - edgeStart.x, 96);
  assert.equal(movedById.get('n-edge')!.y - edgeStart.y, -48);
  assert.equal(movedById.get('n-risk-py')!.x - riskStart.x, 96);
  assert.equal(movedById.get('n-risk-py')!.y - riskStart.y, -48);
  // Relative vector between any two selected nodes stays invariant
  assert.equal(
    movedById.get('n-gateway-go')!.x - movedById.get('n-edge')!.x,
    gwStart.x - edgeStart.x,
  );
  assert.equal(
    movedById.get('n-risk-py')!.y - movedById.get('n-gateway-go')!.y,
    riskStart.y - gwStart.y,
  );

  // 5. Simultaneous bulk configuration updates selected nodes without mutating unselected peers
  const patchedBp = applyCanvasBulkNodePatch(bp, selectedIds, {
    replicas: 6,
    environmentStage: 'production',
    tier: 1,
    region: 'eu-central-1',
    metadataTag: { key: 'owner', value: 'core-infra' },
  });
  for (const node of patchedBp.nodes) {
    if (selectedIds.includes(node.id)) {
      assert.equal(node.replicas, 6);
      assert.equal(node.environmentStage, 'production');
      assert.equal(node.tier, 1);
      assert.equal(node.region, 'eu-central-1');
      assert.equal(node.metadataTags?.owner, 'core-infra');
    } else {
      const orig = bp.nodes.find((o) => o.id === node.id)!;
      assert.equal(node.replicas, orig.replicas);
      assert.equal(node.region, orig.region);
    }
  }
});

test('Dynamic Node Telemetry Status Badges classify Healthy, Degraded, and Critical states and respond to live replica & fault changes', async () => {
  const { applyCanvasBulkNodePatch, evaluateBlueprintTelemetryBadges } = await import(
    './canvasSelectionAndTelemetry'
  );
  const { simulateNetworkLatency } = await import('./networkLatencySimulator');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  // 1. Baseline @ 3,200 RPS: Risk Scoring Service is Degraded (elevated P99), peers are Healthy
  const basePerf = evaluatePerformance(bp, 3200);
  const baseBadges = evaluateBlueprintTelemetryBadges(basePerf);
  assert.equal(baseBadges.badgesByNodeId['n-edge'].label, 'Healthy');
  assert.equal(baseBadges.badgesByNodeId['n-gateway-go'].label, 'Healthy');
  assert.equal(baseBadges.badgesByNodeId['n-risk-py'].label, 'Degraded');
  assert.equal(baseBadges.criticalCount, 0);
  assert.ok(baseBadges.degradedCount >= 1);
  assert.ok(baseBadges.healthyCount >= 5);

  // 2. Scaling compute replicas down to 1 saturates capacity -> flips badges to 'Critical'
  const underProvisioned = applyCanvasBulkNodePatch(
    bp,
    ['n-gateway-go', 'n-risk-py'],
    { replicas: 1 },
  );
  const criticalPerf = evaluatePerformance(underProvisioned, 3200);
  const criticalBadges = evaluateBlueprintTelemetryBadges(criticalPerf);
  assert.equal(criticalBadges.badgesByNodeId['n-gateway-go'].label, 'Critical');
  assert.equal(criticalBadges.badgesByNodeId['n-risk-py'].label, 'Critical');
  assert.ok(criticalBadges.criticalCount >= 2);

  // 3. Scaling replicas up to 6 restores headroom -> flips gateway badge back to 'Healthy'
  const wellProvisioned = applyCanvasBulkNodePatch(
    underProvisioned,
    ['n-gateway-go', 'n-risk-py'],
    { replicas: 6 },
  );
  const healthyPerf = evaluatePerformance(wellProvisioned, 3200);
  const healthyBadges = evaluateBlueprintTelemetryBadges(healthyPerf);
  assert.equal(healthyBadges.badgesByNodeId['n-gateway-go'].label, 'Healthy');

  // 4. Injecting severe network latency/packet loss on an edge dynamically degrades/criticalizes downstream node badge
  const targetEdge = bp.edges.find((e) => e.target === 'n-order-rust')!;
  const faultSim = simulateNetworkLatency(bp, 3200, {
    [targetEdge.id]: {
      edgeId: targetEdge.id,
      addedLatencyMs: 140,
      packetLossPct: 6,
    },
  });
  const faultBadges = evaluateBlueprintTelemetryBadges(faultSim.simulatedReport);
  assert.equal(faultBadges.badgesByNodeId['n-order-rust'].label, 'Critical');
});

test('Telemetry Performance Heatmap computes real-time CPU % and Memory % and reacts to load & mode switches', async () => {
  const { evaluateTelemetryResourceHeatmap } = await import('./telemetryHeatmap');
  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);

  const lowLoadPerf = evaluatePerformance(bp, 1200);
  const highLoadPerf = evaluatePerformance(bp, 9600);

  const lowHeatmap = evaluateTelemetryResourceHeatmap(bp, lowLoadPerf, 'combined');
  const highHeatmap = evaluateTelemetryResourceHeatmap(bp, highLoadPerf, 'combined');

  assert.equal(lowHeatmap.entries.length, bp.nodes.length);
  assert.ok(highHeatmap.averageCpuPct > lowHeatmap.averageCpuPct);
  assert.ok(highHeatmap.averageMemoryPct > lowHeatmap.averageMemoryPct);
  assert.ok(highHeatmap.hotCount >= lowHeatmap.hotCount);

  const cpuMode = evaluateTelemetryResourceHeatmap(bp, highLoadPerf, 'cpu');
  const memMode = evaluateTelemetryResourceHeatmap(bp, highLoadPerf, 'memory');
  for (const entry of cpuMode.entries) {
    assert.equal(entry.activeMetricPct, entry.cpuUtilizationPct);
    assert.ok(entry.cpuUtilizationPct >= 2 && entry.cpuUtilizationPct <= 99.5);
  }
  for (const entry of memMode.entries) {
    assert.equal(entry.activeMetricPct, entry.memoryUtilizationPct);
    assert.ok(entry.memoryUtilizationPct >= 2 && entry.memoryUtilizationPct <= 99.5);
  }
});

test('Regional World Map clusters deployed nodes by cloud region, projects coordinates within bounds, and computes cross-region arcs', async () => {
  const {
    buildRegionalWorldMapModel,
    projectLatLonToSvg,
    WORLD_MAP_HEIGHT,
    WORLD_MAP_WIDTH,
  } = await import('./regionalWorldMap');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  // Add a custom sovereign region to verify deterministic fallback projection
  bp.nodes.push({
    ...bp.nodes[0],
    id: 'n-custom-zurich',
    name: 'Zurich Vault Node',
    provider: 'on-prem',
    region: 'dc-zurich-custom-09',
  });

  const model = buildRegionalWorldMapModel(bp, null, 'all');
  assert.equal(model.totalDeployedNodes, bp.nodes.length);
  assert.ok(model.activeRegionCount >= 3);
  assert.ok(model.crossRegionArcs.length >= 1);

  const summedClusterNodes = model.clusters.reduce((acc, c) => acc + c.nodeCount, 0);
  assert.equal(summedClusterNodes, bp.nodes.length);

  for (const cluster of model.clusters) {
    assert.ok(cluster.svgX >= 0 && cluster.svgX <= WORLD_MAP_WIDTH);
    assert.ok(cluster.svgY >= 0 && cluster.svgY <= WORLD_MAP_HEIGHT);
  }

  // Provider filtering isolates only matching provider nodes
  const awsOnly = buildRegionalWorldMapModel(bp, null, 'aws');
  assert.ok(awsOnly.clusters.every((c) => c.providers.length === 1 && c.providers[0] === 'aws'));

  const tokyoProj = projectLatLonToSvg(35.68, 139.77);
  const virginiaProj = projectLatLonToSvg(38.95, -77.45);
  assert.ok(tokyoProj.svgX > virginiaProj.svgX, 'Tokyo longitude projects east of Virginia');
});

test('Polyglot Source Code Scanner detects Python, Rust, TypeScript, JavaScript, HTML, CSS, Go, C/C++, Lean4, Java, and synthesizes valid blueprints', async () => {
  const {
    detectSourceLanguage,
    parseRawBundleIntoSourceFiles,
    POLYGLOT_SOURCE_SCAN_PRESETS,
    scanSourceCodeFilesToBlueprint,
  } = await import('./sourceCodeScanner');

  // Verify extension & syntax detection across all requested languages
  assert.equal(detectSourceLanguage('app/main.py', 'from fastapi import FastAPI').languageId, 'python');
  assert.equal(detectSourceLanguage('src/lib.rs', 'use axum::Router;').languageId, 'rust');
  assert.equal(detectSourceLanguage('web/App.tsx', 'export interface Props {}').languageId, 'typescript');
  assert.equal(detectSourceLanguage('worker/index.js', 'const x = 1;').languageId, 'javascript');
  assert.equal(detectSourceLanguage('public/index.html', '<!DOCTYPE html>').languageId, 'html');
  assert.equal(detectSourceLanguage('styles/theme.css', '@import "tailwindcss";').languageId, 'css');
  assert.equal(detectSourceLanguage('cmd/router/main.go', 'package main\nfunc main() {}').languageId, 'go');
  assert.equal(detectSourceLanguage('firmware/hal.c', '#include <stdint.h>').languageId, 'c');
  assert.equal(detectSourceLanguage('engine/book.cpp', '#include <vector>\nnamespace m {}').languageId, 'cpp');
  assert.equal(detectSourceLanguage('proofs/Spec.lean', 'theorem ok : True := by trivial').languageId, 'lean4');
  assert.equal(detectSourceLanguage('Settlement.java', '@RestController public class Settlement {}').languageId, 'java');

  // Scan the 10-language verified stack preset
  const preset = POLYGLOT_SOURCE_SCAN_PRESETS[0];
  const report = scanSourceCodeFilesToBlueprint(preset.files, 'Polyglot Test Blueprint');
  assert.equal(report.totalFiles, 10);
  assert.equal(report.languageBreakdown.length, 10);
  assert.ok(report.detectedSymbolsCount >= 8);
  assert.ok(report.blueprint.nodes.length >= 10);
  assert.ok(report.blueprint.edges.length >= 8);

  const runtimesPresent = new Set(report.blueprint.nodes.map((n) => n.runtime));
  for (const expectedRt of ['python', 'rust', 'typescript', 'javascript', 'html', 'css', 'go', 'cpp', 'lean4', 'java'] as const) {
    assert.ok(runtimesPresent.has(expectedRt), `Expected synthesized blueprint to include ${expectedRt} runtime`);
  }

  // Verify multi-file raw bundle parser
  const parsed = parseRawBundleIntoSourceFiles(
    '# === proofs/Check.lean ===\ntheorem t : True := trivial\n# === core/fast.cpp ===\n#include <iostream>\nint run() { return 0; }',
  );
  assert.equal(parsed.length, 2);
  const bundleScan = scanSourceCodeFilesToBlueprint(parsed, 'Bundle Scan');
  assert.equal(bundleScan.languageBreakdown.length, 2);
});

test('6-Month Monthly Cost Trend & Budget Burn Forecast models 6 historical months + 3 forecast months and scales with replica count', async () => {
  const { buildSixMonthCostTrendReport } = await import('./costTrendForecast');
  const { calculateBlueprintCostSummary } = await import('./costCalculator');
  const { simulateAutoScaling } = await import('./autoScaler');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const baseCost = calculateBlueprintCostSummary(bp);
  const autoScale = simulateAutoScaling(bp, 3200, { targetUtilization: 0.65 });

  const report = buildSixMonthCostTrendReport(
    bp,
    baseCost,
    autoScale,
    '2026-12-05T00:00:00.000Z',
  );

  assert.equal(report.historicalMonths.length, 6);
  assert.equal(report.forecastMonths.length, 3);
  assert.equal(report.allPoints.length, 9);
  assert.equal(report.currentMonthlyBurnUsd, baseCost.totalMonthlyCostUsd);
  assert.equal(report.historicalMonths[5].totalMonthlyUsd, baseCost.totalMonthlyCostUsd);
  assert.ok(report.sixMonthTotalSpendUsd > baseCost.totalMonthlyCostUsd);
  assert.ok(report.sixMonthGrowthPct > 0);
  assert.ok(report.projectedNextQuarterBurnUsd > 0);
  assert.equal(report.projectedAnnualRunRateUsd, Number((baseCost.totalMonthlyCostUsd * 12).toFixed(2)));

  // Scaling replicas up on compute/database nodes proportionally raises 6-month & forecast burn
  const scaledBp = structuredClone(bp);
  scaledBp.nodes = scaledBp.nodes.map((n) => ({ ...n, replicas: n.replicas * 2 }));
  const scaledCost = calculateBlueprintCostSummary(scaledBp);
  const scaledTrend = buildSixMonthCostTrendReport(
    scaledBp,
    scaledCost,
    null,
    '2026-12-05T00:00:00.000Z',
  );
  assert.ok(scaledTrend.currentMonthlyBurnUsd > report.currentMonthlyBurnUsd);
  assert.ok(scaledTrend.sixMonthTotalSpendUsd > report.sixMonthTotalSpendUsd);
  assert.ok(scaledTrend.projectedNextQuarterBurnUsd > report.projectedNextQuarterBurnUsd);
});

test('Data Compliance Heatmap detects cross-country transfers, sovereign egress, unencrypted transit/at-rest, and hardens cleanly', async () => {
  const {
    evaluateDataCompliance,
    hardenDataComplianceBlueprint,
    resolveRegionJurisdiction,
  } = await import('./dataComplianceEngine');
  const { evaluateCanvasHeatmap } = await import('./heatmapEngine');

  assert.equal(resolveRegionJurisdiction('europe-west1', 'gcp').countryCode, 'BE');
  assert.equal(resolveRegionJurisdiction('us-east-1', 'aws').countryCode, 'US');
  assert.equal(resolveRegionJurisdiction('dc-frankfurt-01', 'on-prem').countryCode, 'DE');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  // Explicitly mark Aurora database unencrypted at rest to verify DENC-004 critical trigger
  const auroraNode = bp.nodes.find((n) => n.id === 'n-aurora')!;
  auroraNode.metadataTags = { encryption_at_rest: 'none' };

  const dataReport = evaluateDataCompliance(bp);
  assert.ok(dataReport.crossBorderTransferCount >= 2, 'Expected BE<->US cross-country links');
  assert.ok(dataReport.unencryptedAtRestCount >= 1, 'Expected unencrypted at-rest finding');
  assert.ok(dataReport.unencryptedTransitCount >= 1, 'Expected cross-border EventStream transit finding');
  assert.ok(
    dataReport.findings.some((f) => f.ruleCode === 'DRES-001'),
    'Expected DRES-001 cross-country data residency violation',
  );
  assert.ok(
    dataReport.findings.some((f) => f.ruleCode === 'DENC-004' && f.severity === 'critical'),
    'Expected DENC-004 critical unencrypted store violation',
  );

  // Verify Canvas 2D Heatmap integration for mode === 'data-compliance'
  const perf = evaluatePerformance(bp, 3200);
  const canvasHeat = evaluateCanvasHeatmap(bp, perf, 'data-compliance');
  assert.equal(canvasHeat.active, true);
  assert.equal(canvasHeat.mode, 'data-compliance');
  assert.ok(canvasHeat.hotNodeCount >= 2);
  assert.equal(canvasHeat.nodesById['n-aurora'].band, 'hot');
  const crossBorderEdgeVisual = Object.values(canvasHeat.edgesById).find(
    (e) => e.routeBadge && e.routeBadge.includes('→'),
  );
  assert.ok(crossBorderEdgeVisual, 'Expected cross-border edge route badge (e.g. BE→US)');

  // Harden data compliance and verify 100% score & zero remaining findings
  const hardenedBp = hardenDataComplianceBlueprint(bp);
  const afterReport = evaluateDataCompliance(hardenedBp);
  assert.equal(afterReport.findings.length, 0);
  assert.equal(afterReport.scorePct, 100);
  assert.equal(afterReport.status, 'compliant');
});

test('Compliance Report PDF model aggregates policy & data violations, tracks remediated controls across history, and renders SVG', async () => {
  const {
    buildComplianceReportPdfModel,
    renderCompliancePostureHistorySvg,
  } = await import('./pdfComplianceReport');
  const { evaluateCompliance, remediateComplianceViolation } = await import('./complianceEngine');
  const { hardenDataComplianceBlueprint } = await import('./dataComplianceEngine');
  const { calculateBlueprintCostSummary } = await import('./costCalculator');

  const baselineBp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const baselineCompliance = evaluateCompliance(baselineBp);
  const baselineCost = calculateBlueprintCostSummary(baselineBp);

  const initialModel = buildComplianceReportPdfModel(
    baselineBp,
    baselineCompliance,
    baselineCost,
    [],
    {},
    '2026-12-05T12:00:00.000Z',
  );
  assert.ok(initialModel.totalActiveViolations >= 3);
  assert.ok(initialModel.postureHistory.length >= 3);
  assert.equal(initialModel.controlAuditMatrix.length, 10);

  const svg = renderCompliancePostureHistorySvg(initialModel, 1200, 380);
  assert.ok(svg.startsWith('<svg') && svg.includes('Compliance Posture History'));

  // Remediate ENV-001 + harden data compliance, passing baselineBp in comparableVersions
  let remediatedBp = baselineBp;
  for (const v of baselineCompliance.violations) {
    remediatedBp = remediateComplianceViolation(remediatedBp, v);
  }
  remediatedBp = hardenDataComplianceBlueprint(remediatedBp);

  const customBudgets = { 'us-east-1': 1600 };
  const nextCompliance = evaluateCompliance(remediatedBp);
  const nextCost = calculateBlueprintCostSummary(remediatedBp, customBudgets);
  const remediatedModel = buildComplianceReportPdfModel(
    remediatedBp,
    nextCompliance,
    nextCost,
    [
      {
        id: 'snap-baseline-1',
        label: 'Initial Baseline',
        category: 'checkpoint',
        timestampMs: Date.parse('2026-11-15T00:00:00.000Z'),
        blueprint: baselineBp,
      },
    ],
    customBudgets,
    '2026-12-05T12:00:00.000Z',
  );

  assert.equal(remediatedModel.totalActiveViolations, 0);
  assert.equal(remediatedModel.overallPostureScorePct, 100);
  assert.equal(remediatedModel.postureStatus, 'Audit-Ready');
  assert.ok(
    remediatedModel.remediatedControlsCount >= 2,
    'Expected previously violated controls to be marked Remediated',
  );
});

test('Performance Intensity Heatmap and Data Compliance Heatmap compute component and link marker badges from latency contribution, traffic volume, cross-border flows, and encryption status', async () => {
  const { evaluateCanvasHeatmap, formatCompactRps } = await import('./heatmapEngine');

  assert.equal(formatCompactRps(850), '850 RPS');
  assert.equal(formatCompactRps(2400), '2.4k RPS');

  const bp = structuredClone(ARCHITECTURE_TEMPLATES[0]);
  const perf3200 = evaluatePerformance(bp, 3200);
  const intensityReport = evaluateCanvasHeatmap(bp, perf3200, 'intensity');

  assert.equal(intensityReport.active, true);
  assert.equal(intensityReport.mode, 'intensity');
  assert.ok(intensityReport.peakNode, 'Expected top latency & traffic contributor');
  assert.equal(intensityReport.rankedNodes.length, bp.nodes.length);

  for (const node of bp.nodes) {
    const visual = intensityReport.nodesById[node.id];
    assert.ok(visual, `Expected intensity visual for ${node.id}`);
    assert.ok(
      typeof visual.latencyContributionPct === 'number' &&
        visual.latencyContributionPct >= 1 &&
        visual.latencyContributionPct <= 100,
    );
    assert.ok(typeof visual.trafficVolumeRps === 'number' && visual.trafficVolumeRps >= 0);
    assert.ok(
      visual.markerBadge &&
        visual.markerBadge.includes('% P99') &&
        visual.markerBadge.includes('RPS'),
    );
  }

  for (const edge of bp.edges) {
    const eVis = intensityReport.edgesById[edge.id];
    assert.ok(eVis, `Expected edge intensity visual for ${edge.id}`);
    assert.ok(eVis.routeBadge && eVis.routeBadge.includes('RPS') && eVis.routeBadge.includes('ms'));
  }

  // Increasing load to 6800 RPS elevates peak intensity and hot node count
  const perf6800 = evaluatePerformance(bp, 6800);
  const stressedIntensity = evaluateCanvasHeatmap(bp, perf6800, 'intensity');
  assert.ok(stressedIntensity.hotNodeCount >= intensityReport.hotNodeCount);

  // Verify Data Compliance Heatmap summary, node markers, and edge encryption labels
  const dataHeat = evaluateCanvasHeatmap(bp, perf3200, 'data-compliance');
  assert.ok(dataHeat.dataComplianceSummary);
  assert.ok(dataHeat.dataComplianceSummary!.crossBorderTransferCount >= 2);
  for (const node of bp.nodes) {
    const dNode = dataHeat.nodesById[node.id];
    assert.ok(dNode.markerBadge && dNode.jurisdictionCode && dNode.encryptionBadge);
  }
  const crossBorderEdge = Object.values(dataHeat.edgesById).find((e) => e.crossesCountryBorder);
  assert.ok(crossBorderEdge && crossBorderEdge.encryptionLabel && crossBorderEdge.routeBadge);
});



