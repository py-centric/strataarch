import { ArchitectureBlueprint, ArchNode } from '../types/architecture';
import { AutoScalingSimulationReport } from './autoScaler';
import { BlueprintCostSummary } from './costCalculator';

export interface MonthlyCostTrendPoint {
  index: number;
  /** Offset relative to current month (-5..0 for historical, +1..+3 for forecast) */
  monthOffset: number;
  monthKey: string;
  shortLabel: string;
  fullLabel: string;
  kind: 'historical' | 'current' | 'forecast';
  computeAndEdgeUsd: number;
  statefulAndDataUsd: number;
  observabilityAndSecurityUsd: number;
  totalMonthlyUsd: number;
  autoScaledScenarioUsd: number;
  activeReplicasEstimate: number;
  momDeltaUsd: number;
  momDeltaPct: number;
  exceedsBudgetCap: boolean;
}

export interface SixMonthCostTrendReport {
  referenceMonthIso: string;
  /** 6 monthly points covering M-5 through M0 (Current) */
  historicalMonths: MonthlyCostTrendPoint[];
  /** 3 projected monthly points covering M+1 through M+3 */
  forecastMonths: MonthlyCostTrendPoint[];
  /** Combined 9-point timeline (6 past + 3 forecast) */
  allPoints: MonthlyCostTrendPoint[];
  sixMonthTotalSpendUsd: number;
  sixMonthAverageMonthlyUsd: number;
  earliestMonthlyUsd: number;
  currentMonthlyBurnUsd: number;
  autoScaledMonthlyBurnUsd: number;
  sixMonthGrowthPct: number;
  latestMomDeltaPct: number;
  monthlyBurnVelocityPct: number;
  projectedNextMonthBurnUsd: number;
  projectedNextQuarterBurnUsd: number;
  projectedAnnualRunRateUsd: number;
  aggregateRegionalBudgetCapUsd: number;
  budgetVarianceUsd: number;
  monthsOverBudgetCount: number;
  burnStatus: 'within-budget' | 'approaching-cap' | 'exceeding-cap';
}

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

function roundCurrency(value: number): number {
  return Number((Number.isFinite(value) ? value : 0).toFixed(2));
}

function hashNodeId(id: string): number {
  let hash = 2166136261;
  for (let i = 0; i < id.length; i += 1) {
    hash ^= id.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return Math.abs(hash);
}

function resolveReferenceYearMonth(
  blueprint: ArchitectureBlueprint,
  referenceDateIso?: string,
): { year: number; monthIndex: number } {
  if (referenceDateIso) {
    const parsed = Date.parse(referenceDateIso);
    if (!Number.isNaN(parsed)) {
      const d = new Date(parsed);
      return { year: d.getUTCFullYear(), monthIndex: d.getUTCMonth() };
    }
  }

  let maxTs = 0;
  for (const node of blueprint.nodes) {
    for (const candidate of [node.last_updated, node.created_at]) {
      if (!candidate) continue;
      const parsed = Date.parse(candidate);
      if (!Number.isNaN(parsed) && parsed > maxTs) {
        maxTs = parsed;
      }
    }
  }

  const fallbackDate = maxTs > 0 ? new Date(maxTs) : new Date('2026-12-01T00:00:00.000Z');
  return {
    year: fallbackDate.getUTCFullYear(),
    monthIndex: fallbackDate.getUTCMonth(),
  };
}

function addMonthsUtc(
  baseYear: number,
  baseMonthIndex: number,
  offsetMonths: number,
): { year: number; monthIndex: number; monthKey: string; shortLabel: string; fullLabel: string } {
  const totalMonths = baseYear * 12 + baseMonthIndex + offsetMonths;
  const year = Math.floor(totalMonths / 12);
  const monthIndex = ((totalMonths % 12) + 12) % 12;
  const monthNum = String(monthIndex + 1).padStart(2, '0');
  const shortYear = String(year).slice(-2);
  const monthName = SHORT_MONTH_NAMES[monthIndex];
  return {
    year,
    monthIndex,
    monthKey: `${year}-${monthNum}`,
    shortLabel: `${monthName} '${shortYear}`,
    fullLabel: `${monthName} ${year}`,
  };
}

/**
 * Computes a deterministic historical scaling factor in (0, 1] for a node at `monthOffset` (-5..0),
 * anchored so `monthOffset === 0` is strictly 1.00 (100% of current `replicas * monthlyCostPerReplica`).
 * Stateful & edge foundations ramp earlier; elastic compute & event tiers exhibit steeper replica scaling.
 */
function computeHistoricalNodeScaleFactor(
  node: ArchNode,
  monthOffset: number,
  refYear: number,
  refMonthIndex: number,
): number {
  if (monthOffset >= 0) return 1;

  const stepsBack = Math.abs(monthOffset); // 1..5
  const seed = (hashNodeId(node.id) % 11) - 5; // -5..+5
  const jitter = seed * 0.008;

  const isStateful =
    node.category === 'database' || node.category === 'storage';
  const isObservabilityOrSec =
    node.category === 'observability' || node.category === 'security';

  // Base step-down per month prior to current scaling state
  let baseStepPerMonth = isStateful
    ? 0.052
    : isObservabilityOrSec
      ? 0.045
      : node.replicas >= 4
        ? 0.095
        : 0.076;

  // Check if node has explicit creation/update timestamps within the 6-month window
  if (node.created_at) {
    const createdMs = Date.parse(node.created_at);
    if (!Number.isNaN(createdMs)) {
      const createdDate = new Date(createdMs);
      const createdDiffMonths =
        (refYear - createdDate.getUTCFullYear()) * 12 +
        (refMonthIndex - createdDate.getUTCMonth());
      const updatedMs = node.last_updated ? Date.parse(node.last_updated) : NaN;
      const wasScaledAfterCreation =
        !Number.isNaN(updatedMs) && updatedMs - createdMs > 86_400_000 * 5;
      if (wasScaledAfterCreation) {
        baseStepPerMonth += 0.014;
      }
      // If created recently inside the 6-month window, earlier baseline workload ran at smaller footprint
      if (stepsBack > createdDiffMonths && createdDiffMonths >= 0) {
        const preCreationPenalty = Math.min(0.22, (stepsBack - createdDiffMonths) * 0.065);
        const factor = 1 - stepsBack * baseStepPerMonth - preCreationPenalty + jitter;
        return Math.max(0.38, Math.min(0.98, Number(factor.toFixed(4))));
      }
    }
  }

  const rawFactor = 1 - stepsBack * baseStepPerMonth + jitter;
  return Math.max(0.45, Math.min(0.98, Number(rawFactor.toFixed(4))));
}

/**
 * Builds a 6-month historical monthly cost trend + 3-month forward budget burn-rate forecast
 * directly coupled to each node's current replica count and unit cost.
 */
export function buildSixMonthCostTrendReport(
  blueprint: ArchitectureBlueprint,
  costSummary: BlueprintCostSummary,
  autoScaleReport?: AutoScalingSimulationReport | null,
  referenceDateIso?: string,
): SixMonthCostTrendReport {
  const { year: refYear, monthIndex: refMonthIndex } = resolveReferenceYearMonth(
    blueprint,
    referenceDateIso,
  );
  const refMeta = addMonthsUtc(refYear, refMonthIndex, 0);

  const aggregateRegionalBudgetCapUsd = roundCurrency(
    costSummary.regionalBreakdown.reduce((sum, r) => sum + r.budgetLimitUsd, 0),
  );

  const autoScaleRatio =
    autoScaleReport && costSummary.totalMonthlyCostUsd > 0
      ? autoScaleReport.projectedMonthlyCostUsd / costSummary.totalMonthlyCostUsd
      : 1;

  if (blueprint.nodes.length === 0) {
    const emptyHistorical: MonthlyCostTrendPoint[] = [-5, -4, -3, -2, -1, 0].map(
      (offset, idx) => {
        const meta = addMonthsUtc(refYear, refMonthIndex, offset);
        return {
          index: idx,
          monthOffset: offset,
          monthKey: meta.monthKey,
          shortLabel: meta.shortLabel,
          fullLabel: meta.fullLabel,
          kind: offset === 0 ? 'current' : 'historical',
          computeAndEdgeUsd: 0,
          statefulAndDataUsd: 0,
          observabilityAndSecurityUsd: 0,
          totalMonthlyUsd: 0,
          autoScaledScenarioUsd: 0,
          activeReplicasEstimate: 0,
          momDeltaUsd: 0,
          momDeltaPct: 0,
          exceedsBudgetCap: false,
        };
      },
    );
    const emptyForecast: MonthlyCostTrendPoint[] = [1, 2, 3].map((offset, idx) => {
      const meta = addMonthsUtc(refYear, refMonthIndex, offset);
      return {
        index: 6 + idx,
        monthOffset: offset,
        monthKey: meta.monthKey,
        shortLabel: meta.shortLabel,
        fullLabel: meta.fullLabel,
        kind: 'forecast',
        computeAndEdgeUsd: 0,
        statefulAndDataUsd: 0,
        observabilityAndSecurityUsd: 0,
        totalMonthlyUsd: 0,
        autoScaledScenarioUsd: 0,
        activeReplicasEstimate: 0,
        momDeltaUsd: 0,
        momDeltaPct: 0,
        exceedsBudgetCap: false,
      };
    });
    return {
      referenceMonthIso: `${refMeta.monthKey}-01T00:00:00.000Z`,
      historicalMonths: emptyHistorical,
      forecastMonths: emptyForecast,
      allPoints: [...emptyHistorical, ...emptyForecast],
      sixMonthTotalSpendUsd: 0,
      sixMonthAverageMonthlyUsd: 0,
      earliestMonthlyUsd: 0,
      currentMonthlyBurnUsd: 0,
      autoScaledMonthlyBurnUsd: 0,
      sixMonthGrowthPct: 0,
      latestMomDeltaPct: 0,
      monthlyBurnVelocityPct: 0,
      projectedNextMonthBurnUsd: 0,
      projectedNextQuarterBurnUsd: 0,
      projectedAnnualRunRateUsd: 0,
      aggregateRegionalBudgetCapUsd: 0,
      budgetVarianceUsd: 0,
      monthsOverBudgetCount: 0,
      burnStatus: 'within-budget',
    };
  }

  const rawHistorical = [-5, -4, -3, -2, -1, 0].map((offset, idx) => {
    const meta = addMonthsUtc(refYear, refMonthIndex, offset);
    let computeAndEdgeUsd = 0;
    let statefulAndDataUsd = 0;
    let observabilityAndSecurityUsd = 0;
    let replicaSum = 0;

    for (const node of blueprint.nodes) {
      const replicas = Math.max(0, Number.isFinite(node.replicas) ? node.replicas : 0);
      const unitCost = Math.max(
        0,
        Number.isFinite(node.monthlyCostPerReplica) ? node.monthlyCostPerReplica : 0,
      );
      const currentNodeCost = replicas * unitCost;
      const factor =
        offset === 0
          ? 1
          : computeHistoricalNodeScaleFactor(node, offset, refYear, refMonthIndex);

      const monthNodeCost = roundCurrency(currentNodeCost * factor);
      replicaSum += Math.max(1, Math.round(replicas * factor));

      if (
        node.category === 'database' ||
        node.category === 'storage' ||
        node.category === 'messaging'
      ) {
        statefulAndDataUsd += monthNodeCost;
      } else if (
        node.category === 'observability' ||
        node.category === 'security'
      ) {
        observabilityAndSecurityUsd += monthNodeCost;
      } else {
        computeAndEdgeUsd += monthNodeCost;
      }
    }

    computeAndEdgeUsd = roundCurrency(computeAndEdgeUsd);
    statefulAndDataUsd = roundCurrency(statefulAndDataUsd);
    observabilityAndSecurityUsd = roundCurrency(observabilityAndSecurityUsd);

    const totalMonthlyUsd =
      offset === 0
        ? costSummary.totalMonthlyCostUsd
        : roundCurrency(
            computeAndEdgeUsd + statefulAndDataUsd + observabilityAndSecurityUsd,
          );

    const autoScaledScenarioUsd =
      offset === 0 && autoScaleReport
        ? roundCurrency(autoScaleReport.projectedMonthlyCostUsd)
        : roundCurrency(totalMonthlyUsd * (offset === 0 ? autoScaleRatio : 1));

    return {
      index: idx,
      monthOffset: offset,
      monthKey: meta.monthKey,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      kind: (offset === 0 ? 'current' : 'historical') as 'historical' | 'current',
      computeAndEdgeUsd,
      statefulAndDataUsd,
      observabilityAndSecurityUsd,
      totalMonthlyUsd,
      autoScaledScenarioUsd,
      activeReplicasEstimate: offset === 0 ? costSummary.totalReplicas : replicaSum,
      exceedsBudgetCap:
        aggregateRegionalBudgetCapUsd > 0 &&
        totalMonthlyUsd > aggregateRegionalBudgetCapUsd,
    };
  });

  const historicalMonths: MonthlyCostTrendPoint[] = rawHistorical.map((pt, idx) => {
    const prev = idx > 0 ? rawHistorical[idx - 1] : null;
    const momDeltaUsd = prev ? roundCurrency(pt.totalMonthlyUsd - prev.totalMonthlyUsd) : 0;
    const momDeltaPct =
      prev && prev.totalMonthlyUsd > 0
        ? Number(((momDeltaUsd / prev.totalMonthlyUsd) * 100).toFixed(1))
        : 0;
    return {
      ...pt,
      momDeltaUsd,
      momDeltaPct,
    };
  });

  // Compute compound monthly burn velocity over the most recent 3 intervals (M-3 -> M0)
  const threeMonthsAgo = historicalMonths[2]?.totalMonthlyUsd ?? historicalMonths[0].totalMonthlyUsd;
  const currentMonthlyBurnUsd = historicalMonths[5].totalMonthlyUsd;
  const rawCagr =
    threeMonthsAgo > 0
      ? Math.pow(currentMonthlyBurnUsd / threeMonthsAgo, 1 / 3) - 1
      : 0;
  const clampedMonthlyGrowth = Math.max(-0.08, Math.min(0.14, rawCagr));
  const monthlyBurnVelocityPct = Number((clampedMonthlyGrowth * 100).toFixed(1));

  // Category shares at M0 for clean forecast decomposition
  const m0 = historicalMonths[5];
  const m0Sum =
    m0.computeAndEdgeUsd + m0.statefulAndDataUsd + m0.observabilityAndSecurityUsd || 1;
  const computeShare = m0.computeAndEdgeUsd / m0Sum;
  const statefulShare = m0.statefulAndDataUsd / m0Sum;

  const autoScaledMonthlyBurnUsd = autoScaleReport
    ? roundCurrency(autoScaleReport.projectedMonthlyCostUsd)
    : currentMonthlyBurnUsd;

  const forecastMonths: MonthlyCostTrendPoint[] = [];
  let prevTotal = currentMonthlyBurnUsd;
  for (let step = 1; step <= 3; step += 1) {
    const meta = addMonthsUtc(refYear, refMonthIndex, step);
    const compoundFactor = Math.pow(1 + clampedMonthlyGrowth, step);
    const totalMonthlyUsd = roundCurrency(currentMonthlyBurnUsd * compoundFactor);
    // Auto-scaled trajectory grows more gently because right-sized pools absorb burst variance
    const autoScaleGrowthFactor = Math.pow(1 + clampedMonthlyGrowth * 0.65, step);
    const autoScaledScenarioUsd = roundCurrency(
      autoScaledMonthlyBurnUsd * autoScaleGrowthFactor,
    );

    const computeAndEdgeUsd = roundCurrency(totalMonthlyUsd * computeShare);
    const statefulAndDataUsd = roundCurrency(totalMonthlyUsd * statefulShare);
    const observabilityAndSecurityUsd = roundCurrency(
      Math.max(0, totalMonthlyUsd - computeAndEdgeUsd - statefulAndDataUsd),
    );
    const momDeltaUsd = roundCurrency(totalMonthlyUsd - prevTotal);
    const momDeltaPct =
      prevTotal > 0 ? Number(((momDeltaUsd / prevTotal) * 100).toFixed(1)) : 0;
    prevTotal = totalMonthlyUsd;

    forecastMonths.push({
      index: 5 + step,
      monthOffset: step,
      monthKey: meta.monthKey,
      shortLabel: meta.shortLabel,
      fullLabel: meta.fullLabel,
      kind: 'forecast',
      computeAndEdgeUsd,
      statefulAndDataUsd,
      observabilityAndSecurityUsd,
      totalMonthlyUsd,
      autoScaledScenarioUsd,
      activeReplicasEstimate: Math.max(
        1,
        Math.round(costSummary.totalReplicas * compoundFactor),
      ),
      momDeltaUsd,
      momDeltaPct,
      exceedsBudgetCap:
        aggregateRegionalBudgetCapUsd > 0 &&
        totalMonthlyUsd > aggregateRegionalBudgetCapUsd,
    });
  }

  const sixMonthTotalSpendUsd = roundCurrency(
    historicalMonths.reduce((sum, pt) => sum + pt.totalMonthlyUsd, 0),
  );
  const sixMonthAverageMonthlyUsd = roundCurrency(sixMonthTotalSpendUsd / 6);
  const earliestMonthlyUsd = historicalMonths[0].totalMonthlyUsd;
  const sixMonthGrowthPct =
    earliestMonthlyUsd > 0
      ? Number(
          (((currentMonthlyBurnUsd - earliestMonthlyUsd) / earliestMonthlyUsd) * 100).toFixed(1),
        )
      : 0;
  const latestMomDeltaPct = historicalMonths[5].momDeltaPct;
  const projectedNextMonthBurnUsd = forecastMonths[0].totalMonthlyUsd;
  const projectedNextQuarterBurnUsd = roundCurrency(
    forecastMonths.reduce((sum, pt) => sum + pt.totalMonthlyUsd, 0),
  );
  const projectedAnnualRunRateUsd = roundCurrency(currentMonthlyBurnUsd * 12);
  const budgetVarianceUsd = roundCurrency(
    currentMonthlyBurnUsd - aggregateRegionalBudgetCapUsd,
  );
  const monthsOverBudgetCount = historicalMonths.filter((pt) => pt.exceedsBudgetCap).length;

  const hasRegionalAlert = costSummary.budgetAlerts.length > 0;
  const burnStatus: SixMonthCostTrendReport['burnStatus'] =
    hasRegionalAlert ||
    (aggregateRegionalBudgetCapUsd > 0 &&
      currentMonthlyBurnUsd > aggregateRegionalBudgetCapUsd)
      ? 'exceeding-cap'
      : aggregateRegionalBudgetCapUsd > 0 &&
          projectedNextMonthBurnUsd >= aggregateRegionalBudgetCapUsd * 0.88
        ? 'approaching-cap'
        : 'within-budget';

  return {
    referenceMonthIso: `${refMeta.monthKey}-01T00:00:00.000Z`,
    historicalMonths,
    forecastMonths,
    allPoints: [...historicalMonths, ...forecastMonths],
    sixMonthTotalSpendUsd,
    sixMonthAverageMonthlyUsd,
    earliestMonthlyUsd,
    currentMonthlyBurnUsd,
    autoScaledMonthlyBurnUsd,
    sixMonthGrowthPct,
    latestMomDeltaPct,
    monthlyBurnVelocityPct,
    projectedNextMonthBurnUsd,
    projectedNextQuarterBurnUsd,
    projectedAnnualRunRateUsd,
    aggregateRegionalBudgetCapUsd,
    budgetVarianceUsd,
    monthsOverBudgetCount,
    burnStatus,
  };
}
