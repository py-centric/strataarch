import { ArchNode } from '../types/architecture';

export const MAX_METADATA_TAGS_PER_NODE = 20;
export const MAX_METADATA_KEY_LENGTH = 48;
export const MAX_METADATA_VALUE_LENGTH = 120;

const VALID_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_./-]{0,47}$/;

export interface MetadataTagEntry {
  key: string;
  value: string;
}

export interface UpsertMetadataTagResult {
  tags: Record<string, string>;
  normalizedKey: string;
  normalizedValue: string;
  error?: string;
}

export function normalizeMetadataKey(rawKey: string): string {
  return String(rawKey ?? '')
    .trim()
    .replace(/\s+/g, '-')
    .slice(0, MAX_METADATA_KEY_LENGTH);
}

export function normalizeMetadataValue(rawValue: string): string {
  return String(rawValue ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .trim()
    .slice(0, MAX_METADATA_VALUE_LENGTH);
}

export function isValidMetadataKey(key: string): boolean {
  return VALID_KEY_PATTERN.test(key);
}

/**
 * Returns a clean, deterministic copy of a node's custom metadata tags sorted by key.
 */
export function sanitizeMetadataTags(
  rawTags?: Record<string, string> | null,
): Record<string, string> {
  if (!rawTags || typeof rawTags !== 'object') return {};
  const entries: MetadataTagEntry[] = [];

  for (const [k, v] of Object.entries(rawTags)) {
    if (entries.length >= MAX_METADATA_TAGS_PER_NODE) break;
    const key = normalizeMetadataKey(k);
    const value = normalizeMetadataValue(typeof v === 'string' ? v : String(v ?? ''));
    if (!isValidMetadataKey(key) || !value) continue;
    entries.push({ key, value });
  }

  entries.sort((a, b) => a.key.localeCompare(b.key));
  const out: Record<string, string> = {};
  for (const entry of entries) {
    out[entry.key] = entry.value;
  }
  return out;
}

export function getSortedMetadataEntries(
  rawTags?: Record<string, string> | null,
): MetadataTagEntry[] {
  const clean = sanitizeMetadataTags(rawTags);
  return Object.entries(clean).map(([key, value]) => ({ key, value }));
}

export function upsertNodeMetadataTag(
  existingTags: Record<string, string> | undefined,
  rawKey: string,
  rawValue: string,
): UpsertMetadataTagResult {
  const current = sanitizeMetadataTags(existingTags);
  const key = normalizeMetadataKey(rawKey);
  const value = normalizeMetadataValue(rawValue);

  if (!key) {
    return {
      tags: current,
      normalizedKey: key,
      normalizedValue: value,
      error: 'Tag key is required (e.g. cost-center, owner, billing-code).',
    };
  }
  if (!isValidMetadataKey(key)) {
    return {
      tags: current,
      normalizedKey: key,
      normalizedValue: value,
      error: 'Key must start with a letter or number and use only letters, numbers, -, _, ., or /.',
    };
  }
  if (!value) {
    return {
      tags: current,
      normalizedKey: key,
      normalizedValue: value,
      error: 'Tag value cannot be empty.',
    };
  }
  if (!(key in current) && Object.keys(current).length >= MAX_METADATA_TAGS_PER_NODE) {
    return {
      tags: current,
      normalizedKey: key,
      normalizedValue: value,
      error: `Maximum of ${MAX_METADATA_TAGS_PER_NODE} custom metadata tags per node reached.`,
    };
  }

  const next = sanitizeMetadataTags({
    ...current,
    [key]: value,
  });

  return {
    tags: next,
    normalizedKey: key,
    normalizedValue: value,
  };
}

export function removeNodeMetadataTag(
  existingTags: Record<string, string> | undefined,
  keyToRemove: string,
): Record<string, string> {
  const current = sanitizeMetadataTags(existingTags);
  delete current[keyToRemove];
  return current;
}

/**
 * Formats custom key-value tags as a compact, deterministic string suitable for
 * Markdown documentation, PDF cost ledgers, and CSV summary columns.
 */
export function formatMetadataTagsSummary(
  rawTags?: Record<string, string> | null,
  separator = '; ',
): string {
  const entries = getSortedMetadataEntries(rawTags);
  if (entries.length === 0) return '';
  return entries.map((e) => `${e.key}=${e.value}`).join(separator);
}

/**
 * Escapes metadata key/value strings safely for Markdown tables (pipe & newline safe).
 */
export function formatMetadataTagsForMarkdown(
  rawTags?: Record<string, string> | null,
): string {
  const entries = getSortedMetadataEntries(rawTags);
  if (entries.length === 0) return '-';
  return entries
    .map((e) => `\`${e.key.replace(/\|/g, '\\|')}=${e.value.replace(/\|/g, '\\|').replace(/`/g, "'")}\``)
    .join(', ');
}

/**
 * Collects all distinct custom metadata tag keys across a list of blueprint nodes,
 * sorted alphabetically for deterministic CSV column generation and cost reporting.
 */
export function collectDistinctMetadataKeys(nodes: ArchNode[]): string[] {
  const keys = new Set<string>();
  for (const node of nodes) {
    const clean = sanitizeMetadataTags(node.metadataTags);
    for (const key of Object.keys(clean)) {
      keys.add(key);
    }
  }
  return Array.from(keys).sort((a, b) => a.localeCompare(b));
}

export interface MetadataTagCostAllocationRow {
  tagKey: string;
  tagValue: string;
  nodeCount: number;
  replicaCount: number;
  monthlyCostUsd: number;
  annualCostUsd: number;
  nodeNames: string[];
}

/**
 * Aggregates monthly & annual spend across custom key-value metadata tags
 * (e.g., cost-center=FIN-402, owner=payments-sre) for chargeback/FinOps reporting.
 */
export function aggregateCostByMetadataTags(nodes: ArchNode[]): MetadataTagCostAllocationRow[] {
  const buckets = new Map<string, MetadataTagCostAllocationRow>();

  for (const node of nodes) {
    const cleanTags = sanitizeMetadataTags(node.metadataTags);
    const replicas = Math.max(0, Number.isFinite(node.replicas) ? node.replicas : 0);
    const unitCost = Math.max(
      0,
      Number.isFinite(node.monthlyCostPerReplica) ? node.monthlyCostPerReplica : 0,
    );
    const monthlyUsd = Number((replicas * unitCost).toFixed(2));

    for (const [tagKey, tagValue] of Object.entries(cleanTags)) {
      const bucketId = `${tagKey}\u0000${tagValue}`;
      const existing = buckets.get(bucketId) ?? {
        tagKey,
        tagValue,
        nodeCount: 0,
        replicaCount: 0,
        monthlyCostUsd: 0,
        annualCostUsd: 0,
        nodeNames: [],
      };
      existing.nodeCount += 1;
      existing.replicaCount += replicas;
      existing.monthlyCostUsd = Number((existing.monthlyCostUsd + monthlyUsd).toFixed(2));
      existing.annualCostUsd = Number((existing.monthlyCostUsd * 12).toFixed(2));
      existing.nodeNames.push(node.name);
      buckets.set(bucketId, existing);
    }
  }

  return Array.from(buckets.values()).sort(
    (a, b) =>
      b.monthlyCostUsd - a.monthlyCostUsd ||
      a.tagKey.localeCompare(b.tagKey) ||
      a.tagValue.localeCompare(b.tagValue),
  );
}

export type MetadataTagSemanticKind =
  | 'finops'
  | 'ownership'
  | 'security'
  | 'lifecycle'
  | 'sla'
  | 'general';

export interface CanvasMetadataTagBadge {
  key: string;
  value: string;
  kind: MetadataTagSemanticKind;
  shortLabel: string;
  fullTooltip: string;
  badgeClass: string;
}

/**
 * Maps a node's custom key-value metadata tags into semantic icon + color-coded badges
 * suitable for compact rendering directly underneath nodes on the 2D Canvas.
 */
export function getCanvasNodeMetadataBadges(
  rawTags?: Record<string, string> | null,
): CanvasMetadataTagBadge[] {
  const entries = getSortedMetadataEntries(rawTags);
  return entries.map(({ key, value }) => {
    const kLow = key.toLowerCase();
    let kind: MetadataTagSemanticKind = 'general';
    let badgeClass =
      'bg-slate-100/95 dark:bg-slate-800/95 border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200';

    if (
      kLow.includes('cost') ||
      kLow.includes('billing') ||
      kLow.includes('budget') ||
      kLow.includes('finops')
    ) {
      kind = 'finops';
      badgeClass =
        'bg-emerald-50/95 dark:bg-emerald-950/90 border-emerald-300 dark:border-emerald-700/80 text-emerald-800 dark:text-emerald-300';
    } else if (
      kLow.includes('owner') ||
      kLow.includes('team') ||
      kLow.includes('squad') ||
      kLow.includes('oncall')
    ) {
      kind = 'ownership';
      badgeClass =
        'bg-sky-50/95 dark:bg-sky-950/90 border-sky-300 dark:border-sky-700/80 text-sky-800 dark:text-sky-300';
    } else if (
      kLow.includes('enc') ||
      kLow.includes('residency') ||
      kLow.includes('compliance') ||
      kLow.includes('kms') ||
      kLow.includes('data-class') ||
      kLow.includes('pii')
    ) {
      kind = 'security';
      badgeClass =
        'bg-violet-50/95 dark:bg-violet-950/90 border-violet-300 dark:border-violet-700/80 text-violet-800 dark:text-violet-300';
    } else if (
      kLow.includes('eol') ||
      kLow.includes('version') ||
      kLow.includes('lifecycle')
    ) {
      kind = 'lifecycle';
      badgeClass =
        'bg-amber-50/95 dark:bg-amber-950/90 border-amber-300 dark:border-amber-700/80 text-amber-800 dark:text-amber-300';
    } else if (kLow.includes('sla') || kLow.includes('tier') || kLow.includes('rpo') || kLow.includes('rto')) {
      kind = 'sla';
      badgeClass =
        'bg-cyan-50/95 dark:bg-cyan-950/90 border-cyan-300 dark:border-cyan-700/80 text-cyan-800 dark:text-cyan-300';
    }

    const rawCombined = `${key}:${value}`;
    const shortLabel =
      rawCombined.length > 17 ? `${rawCombined.slice(0, 16)}…` : rawCombined;

    return {
      key,
      value,
      kind,
      shortLabel,
      fullTooltip: `${key} = ${value}`,
      badgeClass,
    };
  });
}

