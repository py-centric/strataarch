import {
  ArchitectureBlueprint,
  ComplianceReport,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';
import { resolveNodeEnvironmentStage } from './complianceEngine';
import { BlueprintCostSummary } from './costCalculator';
import { resolveNodeTimestamps } from './deploymentTimeline';
import {
  collectDistinctMetadataKeys,
  formatMetadataTagsSummary,
  sanitizeMetadataTags,
} from './nodeMetadata';

export interface CsvInventoryExportResult {
  csvContent: string;
  filename: string;
  rowCount: number;
  columnCount: number;
  dynamicTagKeys: string[];
  totalMonthlyCostUsd: number;
  totalAnnualCostUsd: number;
  byteSize: number;
}

const FORMULA_TRIGGER_PATTERN = /^[=+\-@\t\r]/;

/**
 * Escapes a single CSV cell per RFC 4180 while neutralizing spreadsheet formula
 * injection when exported files are opened in Excel or Google Sheets.
 */
export function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? String(raw) : '0';
  }
  if (typeof raw === 'boolean') {
    return raw ? 'Yes' : 'No';
  }

  let text = String(raw);
  if (FORMULA_TRIGGER_PATTERN.test(text)) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildCsvInventoryFilename(blueprintId: string): string {
  const clean = blueprintId
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return `${clean || 'strataarch-blueprint'}-inventory-costs.csv`;
}

/**
 * Generates an accounting-ready RFC 4180 CSV inventory spreadsheet containing
 * every blueprint component, configuration, replica count, compute footprint,
 * telemetry P99, regional budget status, calculated monthly/annual costs, and
 * custom key-value metadata tag columns for external ERP / FinOps systems.
 */
export function generateCsvInventory(
  blueprint: ArchitectureBlueprint,
  costSummary: BlueprintCostSummary,
  perfReport?: PerformanceReport | null,
  complianceReport?: ComplianceReport | null,
): CsvInventoryExportResult {
  const dynamicTagKeys = collectDistinctMetadataKeys(blueprint.nodes);

  const baseHeaders = [
    'Node ID',
    'Component Name',
    'Cloud Provider',
    'Category',
    'Service Type',
    'Region',
    'Environment Stage',
    'Architectural Tier',
    'Runtime',
    'Libraries',
    'Replicas',
    'CPU Cores / Replica',
    'Total CPU Cores',
    'Memory GB / Replica',
    'Total Memory GB',
    'Max RPS / Replica',
    'Total Capacity RPS',
    'Modelled P99 Latency (ms)',
    'Monthly Cost / Replica (USD)',
    'Monthly Total Cost (USD)',
    'Projected Annual Cost (USD)',
    'Share of Blueprint Spend (%)',
    'Regional Budget Cap (USD)',
    'Over Regional Cap',
    'Compliance Flags',
    'Created At (ISO)',
    'Last Updated (ISO)',
    'Metadata Tags',
  ];

  const headers = [
    ...baseHeaders,
    ...dynamicTagKeys.map((tagKey) => `Tag: ${tagKey}`),
  ];

  const costByNodeId = new Map(costSummary.nodeLineItems.map((item) => [item.nodeId, item]));
  const perfByNodeId = new Map(
    (perfReport?.nodeMetrics ?? []).map((metric) => [metric.nodeId, metric]),
  );

  let sumReplicas = 0;
  let sumCpuCores = 0;
  let sumMemoryGb = 0;
  let sumCapacityRps = 0;

  const dataRows: string[] = [];

  blueprint.nodes.forEach((node, idx) => {
    const costItem = costByNodeId.get(node.id);
    const metric = perfByNodeId.get(node.id);
    const violations = complianceReport?.violationsByNodeId[node.id] ?? [];
    const timestamps = resolveNodeTimestamps(node, idx);
    const cleanTags = sanitizeMetadataTags(node.metadataTags);

    const replicas = costItem?.replicas ?? Math.max(0, node.replicas);
    const unitCost = costItem?.monthlyCostPerReplica ?? Math.max(0, node.monthlyCostPerReplica);
    const monthlySubtotal =
      costItem?.monthlySubtotalUsd ?? Number((replicas * unitCost).toFixed(2));
    const annualSubtotal = Number((monthlySubtotal * 12).toFixed(2));
    const totalCpu = Number((replicas * node.cpuCores).toFixed(2));
    const totalMem = Number((replicas * node.memoryGb).toFixed(2));
    const totalCapRps = replicas * node.maxRpsPerReplica;

    sumReplicas += replicas;
    sumCpuCores += totalCpu;
    sumMemoryGb += totalMem;
    sumCapacityRps += totalCapRps;

    const rowValues: Array<string | number | boolean> = [
      node.id,
      node.name,
      PROVIDER_META[node.provider].label,
      node.category,
      node.serviceType,
      node.region,
      resolveNodeEnvironmentStage(node),
      `Tier ${node.tier}`,
      node.runtime,
      node.libraries.join('; '),
      replicas,
      node.cpuCores,
      totalCpu,
      node.memoryGb,
      totalMem,
      node.maxRpsPerReplica,
      totalCapRps,
      metric ? metric.p99Ms : node.baseLatencyMs,
      unitCost.toFixed(2),
      monthlySubtotal.toFixed(2),
      annualSubtotal.toFixed(2),
      costItem ? costItem.sharePct.toFixed(1) : '0.0',
      costItem ? costItem.regionBudgetLimitUsd.toFixed(2) : '',
      costItem ? costItem.exceedsRegionalBudget : false,
      violations.length > 0 ? violations.map((v) => v.ruleCode).join('; ') : 'None',
      timestamps.createdAtIso,
      timestamps.lastUpdatedIso,
      formatMetadataTagsSummary(cleanTags),
      ...dynamicTagKeys.map((tagKey) => cleanTags[tagKey] ?? ''),
    ];

    dataRows.push(rowValues.map(escapeCsvCell).join(','));
  });

  // Accounting summary total row at the bottom
  const totalRowValues: Array<string | number> = [
    'TOTAL',
    `${blueprint.name} (${blueprint.nodes.length} components)`,
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    '',
    sumReplicas,
    '',
    Number(sumCpuCores.toFixed(2)),
    '',
    Number(sumMemoryGb.toFixed(2)),
    '',
    sumCapacityRps,
    perfReport ? perfReport.endToEndP99Ms : '',
    costSummary.avgCostPerReplicaUsd.toFixed(2),
    costSummary.totalMonthlyCostUsd.toFixed(2),
    costSummary.projectedAnnualCostUsd.toFixed(2),
    '100.0',
    '',
    costSummary.budgetAlerts.length > 0 ? `${costSummary.budgetAlerts.length} region alert(s)` : 'Within Caps',
    complianceReport ? `${complianceReport.violations.length} flag(s)` : '',
    '',
    '',
    '',
    ...dynamicTagKeys.map(() => ''),
  ];

  // UTF-8 BOM + CRLF line endings for clean Excel / QuickBooks / NetSuite / Sheets import
  const csvBody = [
    headers.map(escapeCsvCell).join(','),
    ...dataRows,
    totalRowValues.map(escapeCsvCell).join(','),
  ].join('\r\n');

  const csvContent = `\uFEFF${csvBody}\r\n`;
  const filename = buildCsvInventoryFilename(blueprint.id);

  return {
    csvContent,
    filename,
    rowCount: blueprint.nodes.length,
    columnCount: headers.length,
    dynamicTagKeys,
    totalMonthlyCostUsd: costSummary.totalMonthlyCostUsd,
    totalAnnualCostUsd: costSummary.projectedAnnualCostUsd,
    byteSize: new TextEncoder().encode(csvContent).length,
  };
}
