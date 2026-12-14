import {
  ArchEdge,
  ArchitectureBlueprint,
  ArchNode,
  ComplianceSeverity,
  DeploymentEnvironment,
} from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';
import { sanitizeMetadataTags } from './nodeMetadata';

export type DataComplianceRuleCode =
  | 'DRES-001'
  | 'DSOV-002'
  | 'DENC-003'
  | 'DENC-004';

export type DataComplianceBand = 'compliant' | 'warning' | 'violation';

export interface RegionJurisdictionInfo {
  region: string;
  countryCode: string;
  countryName: string;
  regulatoryZone: string;
  /** True for strict data-localization / GDPR / FADP / LGPD / Sovereign on-prem zones */
  isStrictResidencyZone: boolean;
  isGlobalAnycast: boolean;
}

export interface DataComplianceFinding {
  id: string;
  ruleCode: DataComplianceRuleCode;
  category: 'cross-border-residency' | 'sovereign-egress' | 'transit-encryption' | 'rest-encryption';
  severity: ComplianceSeverity;
  title: string;
  description: string;
  remediationHint: string;
  sourceCountry?: string;
  targetCountry?: string;
  affectedNodeIds: string[];
  affectedEdgeIds: string[];
}

export interface NodeDataComplianceVisual {
  nodeId: string;
  nodeName: string;
  jurisdiction: RegionJurisdictionInfo;
  band: DataComplianceBand;
  intensity: number;
  violationCount: number;
  warningCount: number;
  encryptedAtRest: boolean;
  kmsManaged: boolean;
  crossBorderPeerCountries: string[];
  encryptionBadge: string;
  residencyBadge: string;
  markerBadge: string;
  primaryBadge: string;
  secondaryLabel: string;
  reasons: string[];
  fillHex: string;
  strokeHex: string;
}

export interface EdgeDataComplianceVisual {
  edgeId: string;
  band: DataComplianceBand;
  strokeHex: string;
  crossesCountryBorder: boolean;
  isUnencryptedTransit: boolean;
  fromCountryCode: string;
  toCountryCode: string;
  encryptionLabel: string;
  routeBadge: string;
  reason?: string;
}

export interface CrossBorderCorridorSummary {
  corridorKey: string;
  fromCountryCode: string;
  fromCountryName: string;
  toCountryCode: string;
  toCountryName: string;
  edgeCount: number;
  encryptedCount: number;
  regulatedViolationCount: number;
}

export interface DataComplianceReport {
  scorePct: number;
  status: 'compliant' | 'warning' | 'non-compliant';
  criticalCount: number;
  warningCount: number;
  crossBorderTransferCount: number;
  unencryptedTransitCount: number;
  unencryptedAtRestCount: number;
  activeCountries: Array<{
    countryCode: string;
    countryName: string;
    regulatoryZone: string;
    nodeCount: number;
    statefulNodeCount: number;
  }>;
  crossBorderCorridors: CrossBorderCorridorSummary[];
  findings: DataComplianceFinding[];
  nodesById: Record<string, NodeDataComplianceVisual>;
  edgesById: Record<string, EdgeDataComplianceVisual>;
  violationNodeCount: number;
  warningNodeCount: number;
  compliantNodeCount: number;
  topOffender: NodeDataComplianceVisual | null;
}

const KNOWN_REGION_JURISDICTIONS: Record<
  string,
  Omit<RegionJurisdictionInfo, 'region'>
> = {
  'us-east-1': {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'us-east-2': {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'us-east4': {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'us-west-1': {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'us-west-2': {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  eastus: {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  eastus2: {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  westus2: {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  centralus: {
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA / HIPAA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'ca-central-1': {
    countryCode: 'CA',
    countryName: 'Canada',
    regulatoryZone: 'CA-PIPEDA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  canadacentral: {
    countryCode: 'CA',
    countryName: 'Canada',
    regulatoryZone: 'CA-PIPEDA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'europe-west1': {
    countryCode: 'BE',
    countryName: 'Belgium',
    regulatoryZone: 'EU-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'europe-west4': {
    countryCode: 'NL',
    countryName: 'Netherlands',
    regulatoryZone: 'EU-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  westeurope: {
    countryCode: 'NL',
    countryName: 'Netherlands',
    regulatoryZone: 'EU-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'europe-west3': {
    countryCode: 'DE',
    countryName: 'Germany',
    regulatoryZone: 'EU-GDPR / BDSG',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'eu-central-1': {
    countryCode: 'DE',
    countryName: 'Germany',
    regulatoryZone: 'EU-GDPR / BDSG',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  germanywestcentral: {
    countryCode: 'DE',
    countryName: 'Germany',
    regulatoryZone: 'EU-GDPR / BDSG',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'dc-frankfurt-01': {
    countryCode: 'DE',
    countryName: 'Germany',
    regulatoryZone: 'EU-GDPR / Sovereign',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'fra-ix-peering': {
    countryCode: 'DE',
    countryName: 'Germany',
    regulatoryZone: 'EU-GDPR / Sovereign',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'eu-west-1': {
    countryCode: 'IE',
    countryName: 'Ireland',
    regulatoryZone: 'EU-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  northeurope: {
    countryCode: 'IE',
    countryName: 'Ireland',
    regulatoryZone: 'EU-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'eu-west-2': {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regulatoryZone: 'UK-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'europe-west2': {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regulatoryZone: 'UK-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  uksouth: {
    countryCode: 'GB',
    countryName: 'United Kingdom',
    regulatoryZone: 'UK-GDPR',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'eu-west-3': {
    countryCode: 'FR',
    countryName: 'France',
    regulatoryZone: 'EU-GDPR / CNIL',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  francecentral: {
    countryCode: 'FR',
    countryName: 'France',
    regulatoryZone: 'EU-GDPR / CNIL',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'eu-central-2': {
    countryCode: 'CH',
    countryName: 'Switzerland',
    regulatoryZone: 'CH-FADP',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'dc-zurich-01': {
    countryCode: 'CH',
    countryName: 'Switzerland',
    regulatoryZone: 'CH-FADP / Sovereign',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  switzerlandnorth: {
    countryCode: 'CH',
    countryName: 'Switzerland',
    regulatoryZone: 'CH-FADP',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'ap-northeast-1': {
    countryCode: 'JP',
    countryName: 'Japan',
    regulatoryZone: 'JP-APPI',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  japaneast: {
    countryCode: 'JP',
    countryName: 'Japan',
    regulatoryZone: 'JP-APPI',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'asia-northeast1': {
    countryCode: 'JP',
    countryName: 'Japan',
    regulatoryZone: 'JP-APPI',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'ap-southeast-1': {
    countryCode: 'SG',
    countryName: 'Singapore',
    regulatoryZone: 'SG-PDPA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  southeastasia: {
    countryCode: 'SG',
    countryName: 'Singapore',
    regulatoryZone: 'SG-PDPA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'asia-southeast1': {
    countryCode: 'SG',
    countryName: 'Singapore',
    regulatoryZone: 'SG-PDPA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'ap-southeast-2': {
    countryCode: 'AU',
    countryName: 'Australia',
    regulatoryZone: 'AU-Privacy',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  australiaeast: {
    countryCode: 'AU',
    countryName: 'Australia',
    regulatoryZone: 'AU-Privacy',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  },
  'sa-east-1': {
    countryCode: 'BR',
    countryName: 'Brazil',
    regulatoryZone: 'BR-LGPD',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  brazilsouth: {
    countryCode: 'BR',
    countryName: 'Brazil',
    regulatoryZone: 'BR-LGPD',
    isStrictResidencyZone: true,
    isGlobalAnycast: false,
  },
  'global-anycast': {
    countryCode: 'GLB',
    countryName: 'Global Anycast',
    regulatoryZone: 'Multi-Country Edge',
    isStrictResidencyZone: false,
    isGlobalAnycast: true,
  },
};

export function resolveRegionJurisdiction(
  rawRegion: string,
  provider: DeploymentEnvironment,
): RegionJurisdictionInfo {
  const region = (rawRegion || PROVIDER_META[provider].defaultRegion).trim();
  const normalized = region.toLowerCase();

  const known = KNOWN_REGION_JURISDICTIONS[normalized];
  if (known) {
    return {
      region,
      ...known,
      isStrictResidencyZone: known.isStrictResidencyZone || provider === 'on-prem',
    };
  }

  if (/zurich|geneva|ch-|switz/.test(normalized)) {
    return {
      region,
      countryCode: 'CH',
      countryName: 'Switzerland',
      regulatoryZone: 'CH-FADP / Sovereign',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/frankfurt|munich|berlin|fra-|de-|germany/.test(normalized)) {
    return {
      region,
      countryCode: 'DE',
      countryName: 'Germany',
      regulatoryZone: 'EU-GDPR / BDSG',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/london|uk-|britain/.test(normalized)) {
    return {
      region,
      countryCode: 'GB',
      countryName: 'United Kingdom',
      regulatoryZone: 'UK-GDPR',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/dublin|ireland/.test(normalized)) {
    return {
      region,
      countryCode: 'IE',
      countryName: 'Ireland',
      regulatoryZone: 'EU-GDPR',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/paris|france/.test(normalized)) {
    return {
      region,
      countryCode: 'FR',
      countryName: 'France',
      regulatoryZone: 'EU-GDPR / CNIL',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/^eu-|^europe-/.test(normalized)) {
    return {
      region,
      countryCode: 'EU',
      countryName: 'European Union',
      regulatoryZone: 'EU-GDPR',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }
  if (/tokyo|osaka|japan/.test(normalized)) {
    return {
      region,
      countryCode: 'JP',
      countryName: 'Japan',
      regulatoryZone: 'JP-APPI',
      isStrictResidencyZone: false,
      isGlobalAnycast: false,
    };
  }
  if (/singapore|sg-/.test(normalized)) {
    return {
      region,
      countryCode: 'SG',
      countryName: 'Singapore',
      regulatoryZone: 'SG-PDPA',
      isStrictResidencyZone: false,
      isGlobalAnycast: false,
    };
  }
  if (/global|anycast/.test(normalized)) {
    return {
      region,
      countryCode: 'GLB',
      countryName: 'Global Anycast',
      regulatoryZone: 'Multi-Country Edge',
      isStrictResidencyZone: false,
      isGlobalAnycast: true,
    };
  }
  if (provider === 'on-prem' || /^dc-/.test(normalized)) {
    return {
      region,
      countryCode: 'DE',
      countryName: 'Germany',
      regulatoryZone: 'Sovereign On-Prem',
      isStrictResidencyZone: true,
      isGlobalAnycast: false,
    };
  }

  return {
    region,
    countryCode: 'US',
    countryName: 'United States',
    regulatoryZone: 'US-CCPA',
    isStrictResidencyZone: false,
    isGlobalAnycast: false,
  };
}

function isStatefulDataNode(node: ArchNode): boolean {
  return (
    node.category === 'database' ||
    node.category === 'storage' ||
    node.category === 'messaging'
  );
}

function hasExplicitUnencryptedTag(tags: Record<string, string>): boolean {
  const candidates = [
    tags.encryption,
    tags.encryption_at_rest,
    tags.encryption_in_transit,
    tags.tls,
  ]
    .filter(Boolean)
    .map((v) => v.toLowerCase().trim());

  return candidates.some((val) =>
    ['none', 'false', 'off', 'disabled', 'plaintext', 'unencrypted'].includes(val),
  );
}

function hasKmsOrVaultHardening(node: ArchNode, tags: Record<string, string>): boolean {
  const libHaystack = node.libraries.join(' ').toLowerCase();
  if (
    /(kms|cmk|vault|keyvault|key-vault|hsm|sealed|envelope-crypto|aws-kms|cloud-kms)/.test(
      libHaystack,
    )
  ) {
    return true;
  }
  const restTag = (
    tags.encryption_at_rest ||
    tags.kms ||
    tags.encryption ||
    ''
  ).toLowerCase();
  return /(kms|cmk|vault|hsm|aes-256|aes256|customer-managed)/.test(restTag);
}

function hasApprovedCrossBorderClearance(tags: Record<string, string>): boolean {
  const residency = (
    tags.data_residency ||
    tags.cross_border ||
    tags.transfer_mechanism ||
    ''
  ).toLowerCase();
  return /(approved|scc-tokenized|tokenized|anonymized|Cleared|scc-approved)/i.test(
    residency,
  );
}

const DATA_BAND_COLORS: Record<DataComplianceBand, { fillHex: string; strokeHex: string }> = {
  compliant: { fillHex: '#10b981', strokeHex: '#059669' },
  warning: { fillHex: '#eab308', strokeHex: '#ca8a04' },
  violation: { fillHex: '#ef4444', strokeHex: '#dc2626' },
};

/**
 * Evaluates Data Sovereignty, Cross-Country Data Transfers, Transport Encryption,
 * and At-Rest KMS Encryption across every node and edge in the blueprint.
 */
export function evaluateDataCompliance(
  blueprint: ArchitectureBlueprint,
): DataComplianceReport {
  const nodeById = new Map(blueprint.nodes.map((n) => [n.id, n]));
  const jurByNodeId = new Map<string, RegionJurisdictionInfo>();
  const tagsByNodeId = new Map<string, Record<string, string>>();

  for (const node of blueprint.nodes) {
    jurByNodeId.set(node.id, resolveRegionJurisdiction(node.region, node.provider));
    tagsByNodeId.set(node.id, sanitizeMetadataTags(node.metadataTags));
  }

  const findings: DataComplianceFinding[] = [];
  const nodeViolationsById = new Map<string, string[]>();
  const nodeWarningsById = new Map<string, string[]>();
  const crossBorderPeersByNodeId = new Map<string, Set<string>>();
  const edgesById: Record<string, EdgeDataComplianceVisual> = {};
  const corridorMap = new Map<string, CrossBorderCorridorSummary>();

  const pushNodeIssue = (
    nodeId: string,
    severity: ComplianceSeverity,
    reason: string,
  ) => {
    const map = severity === 'critical' ? nodeViolationsById : nodeWarningsById;
    const list = map.get(nodeId) ?? [];
    if (!list.includes(reason)) {
      list.push(reason);
      map.set(nodeId, list);
    }
  };

  const pushPeerCountry = (nodeId: string, peerCountryCode: string) => {
    const set = crossBorderPeersByNodeId.get(nodeId) ?? new Set<string>();
    set.add(peerCountryCode);
    crossBorderPeersByNodeId.set(nodeId, set);
  };

  let crossBorderTransferCount = 0;
  let unencryptedTransitCount = 0;
  let unencryptedAtRestCount = 0;

  // 1. Evaluate per-edge Cross-Border Data Residency & Transport Encryption
  for (const edge of blueprint.edges) {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) continue;

    const srcJur = jurByNodeId.get(src.id)!;
    const dstJur = jurByNodeId.get(dst.id)!;
    const srcTags = tagsByNodeId.get(src.id)!;
    const dstTags = tagsByNodeId.get(dst.id)!;

    let edgeBand: DataComplianceBand = 'compliant';
    const edgeReasons: string[] = [];

    // Pure Anycast WAF ingress -> Tier 1 entry is normal routing unless stateful
    const isPureFrontDoorEntry =
      srcJur.isGlobalAnycast &&
      src.category === 'ingress' &&
      !isStatefulDataNode(dst);

    const crossesCountryBorder =
      srcJur.countryCode !== dstJur.countryCode && !isPureFrontDoorEntry;

    if (crossesCountryBorder) {
      crossBorderTransferCount += 1;
      pushPeerCountry(src.id, dstJur.countryCode);
      pushPeerCountry(dst.id, srcJur.countryCode);

      const corridorKey = `${srcJur.countryCode}->${dstJur.countryCode}`;
      const existingCorridor = corridorMap.get(corridorKey) ?? {
        corridorKey,
        fromCountryCode: srcJur.countryCode,
        fromCountryName: srcJur.countryName,
        toCountryCode: dstJur.countryCode,
        toCountryName: dstJur.countryName,
        edgeCount: 0,
        encryptedCount: 0,
        regulatedViolationCount: 0,
      };
      existingCorridor.edgeCount += 1;
      if (
        edge.protocol === 'WireGuard' ||
        edge.protocol === 'SQL/TLS' ||
        edge.protocol === 'gRPC'
      ) {
        existingCorridor.encryptedCount += 1;
      }

      const bothCleared =
        hasApprovedCrossBorderClearance(srcTags) &&
        hasApprovedCrossBorderClearance(dstTags);

      const involvesOnPremSovereign =
        src.provider === 'on-prem' || dst.provider === 'on-prem';
      const involvesStrictZoneOrData =
        srcJur.isStrictResidencyZone ||
        dstJur.isStrictResidencyZone ||
        isStatefulDataNode(src) ||
        isStatefulDataNode(dst);

      if (involvesOnPremSovereign && !bothCleared) {
        existingCorridor.regulatedViolationCount += 1;
        edgeBand = 'violation';
        const reason = `Sovereign data leaves ${srcJur.countryName} (${srcJur.countryCode}→${dstJur.countryCode})`;
        edgeReasons.push(reason);
        pushNodeIssue(src.id, 'critical', reason);
        pushNodeIssue(dst.id, 'critical', reason);
        findings.push({
          id: `dcomp-sov-${edge.id}`,
          ruleCode: 'DSOV-002',
          category: 'sovereign-egress',
          severity: 'critical',
          title: `Sovereign data crosses ${srcJur.countryCode} → ${dstJur.countryCode} (${src.name} → ${dst.name})`,
          description: `On-premises / sovereign workload ${src.name} (${srcJur.countryName}) transfers data to ${dst.name} (${dstJur.countryName}) across national borders without tokenized residency clearance.`,
          remediationHint: `Keep sovereign workloads within ${srcJur.countryName} or attach tokenized cross-border SCC clearance tags (data_residency=scc-tokenized) over WireGuard.`,
          sourceCountry: srcJur.countryCode,
          targetCountry: dstJur.countryCode,
          affectedNodeIds: [src.id, dst.id],
          affectedEdgeIds: [edge.id],
        });
      } else if (involvesStrictZoneOrData && !bothCleared) {
        existingCorridor.regulatedViolationCount += 1;
        // Observability-only telemetry export to Global Anycast is a warning unless stateful/GDPR PII
        const isTelemetryOnly =
          dst.category === 'observability' && !isStatefulDataNode(src);
        if (isTelemetryOnly && !srcJur.isStrictResidencyZone) {
          edgeBand = 'warning';
          const reason = `Cross-border telemetry export (${srcJur.countryCode}→${dstJur.countryCode})`;
          edgeReasons.push(reason);
          pushNodeIssue(src.id, 'warning', reason);
          pushNodeIssue(dst.id, 'warning', reason);
          findings.push({
            id: `dcomp-res-${edge.id}`,
            ruleCode: 'DRES-001',
            category: 'cross-border-residency',
            severity: 'warning',
            title: `Cross-jurisdiction telemetry export (${srcJur.countryCode} → ${dstJur.countryCode})`,
            description: `${src.name} (${srcJur.countryName}) exports operational traces to ${dst.name} (${dstJur.countryName}) without PII scrubbing metadata.`,
            remediationHint: `Regionalize collector in ${srcJur.countryName} or tag PII redaction (data_residency=tokenized).`,
            sourceCountry: srcJur.countryCode,
            targetCountry: dstJur.countryCode,
            affectedNodeIds: [src.id, dst.id],
            affectedEdgeIds: [edge.id],
          });
        } else {
          edgeBand = 'violation';
          const reason = `Cross-country data transfer ${srcJur.countryCode}→${dstJur.countryCode} (${srcJur.regulatoryZone})`;
          edgeReasons.push(reason);
          pushNodeIssue(src.id, 'critical', reason);
          pushNodeIssue(dst.id, 'critical', reason);
          findings.push({
            id: `dcomp-res-${edge.id}`,
            ruleCode: 'DRES-001',
            category: 'cross-border-residency',
            severity: 'critical',
            title: `Data leaves ${srcJur.countryName} (${srcJur.countryCode} → ${dstJur.countryCode}): ${src.name} → ${dst.name}`,
            description: `${src.name} in ${srcJur.countryName} (${srcJur.regulatoryZone}) transmits application/stateful payloads across national borders to ${dst.name} in ${dstJur.countryName} (${dstJur.regulatoryZone}) without approved data-transfer safeguards.`,
            remediationHint: `Co-locate ${dst.name} inside ${srcJur.regulatoryZone} (${src.region}) or enforce tokenized cross-border transfer controls (data_residency=scc-tokenized) over WireGuard.`,
            sourceCountry: srcJur.countryCode,
            targetCountry: dstJur.countryCode,
            affectedNodeIds: [src.id, dst.id],
            affectedEdgeIds: [edge.id],
          });
        }
      } else if (!bothCleared) {
        edgeBand = 'warning';
        const reason = `Cross-country traffic (${srcJur.countryCode}→${dstJur.countryCode})`;
        edgeReasons.push(reason);
        pushNodeIssue(src.id, 'warning', reason);
        pushNodeIssue(dst.id, 'warning', reason);
        findings.push({
          id: `dcomp-res-${edge.id}`,
          ruleCode: 'DRES-001',
          category: 'cross-border-residency',
          severity: 'warning',
          title: `Unclassified cross-country data flow (${srcJur.countryCode} → ${dstJur.countryCode})`,
          description: `${src.name} (${srcJur.countryName}) exchanges requests with ${dst.name} (${dstJur.countryName}) without data residency classification metadata.`,
          remediationHint: `Document residency policy via metadata tag data_residency=scc-tokenized or keep traffic domestic.`,
          sourceCountry: srcJur.countryCode,
          targetCountry: dstJur.countryCode,
          affectedNodeIds: [src.id, dst.id],
          affectedEdgeIds: [edge.id],
        });
      }

      corridorMap.set(corridorKey, existingCorridor);
    }

    // Check In-Transit Encryption (DENC-003)
    const explicitPlaintext =
      hasExplicitUnencryptedTag(srcTags) || hasExplicitUnencryptedTag(dstTags);
    const targetsDataStoreWithoutTls =
      (dst.category === 'database' || dst.category === 'storage') &&
      edge.protocol !== 'SQL/TLS' &&
      edge.protocol !== 'WireGuard' &&
      edge.protocol !== 'gRPC';
    const crossBorderWeakStream =
      crossesCountryBorder &&
      (isStatefulDataNode(src) || isStatefulDataNode(dst)) &&
      (edge.protocol === 'EventStream' ||
        edge.protocol === 'HTTP/2' ||
        edge.protocol === 'OTLP');
    const crossCloudPlainHttp =
      src.provider !== dst.provider &&
      src.category !== 'ingress' &&
      (edge.protocol === 'HTTP/2' || edge.protocol === 'OTLP');

    let isUnencryptedTransit = false;
    if (explicitPlaintext || targetsDataStoreWithoutTls || crossBorderWeakStream) {
      isUnencryptedTransit = true;
      unencryptedTransitCount += 1;
      edgeBand = 'violation';
      const reason = explicitPlaintext
        ? `Plaintext transport tag on ${src.name}→${dst.name}`
        : targetsDataStoreWithoutTls
          ? `Unencrypted ${edge.protocol} to ${dst.category} (${dst.name})`
          : `Unencrypted cross-border ${edge.protocol} (${srcJur.countryCode}→${dstJur.countryCode})`;
      edgeReasons.push(reason);
      pushNodeIssue(src.id, 'critical', reason);
      pushNodeIssue(dst.id, 'critical', reason);
      findings.push({
        id: `dcomp-enc-transit-${edge.id}`,
        ruleCode: 'DENC-003',
        category: 'transit-encryption',
        severity: 'critical',
        title: `Unencrypted / non-mTLS data in transit (${src.name} → ${dst.name} via ${edge.protocol})`,
        description: explicitPlaintext
          ? `Explicit unencrypted metadata tag detected on link ${src.name} → ${dst.name}, exposing live payloads in transit.`
          : `${src.name} transmits stateful or cross-border payloads to ${dst.name} over ${edge.protocol} without WireGuard tunnel or mutual-TLS SQL/TLS encryption.`,
        remediationHint:
          dst.category === 'database' || dst.category === 'storage'
            ? `Upgrade ${src.name} → ${dst.name} protocol to SQL/TLS.`
            : `Upgrade ${src.name} → ${dst.name} protocol to WireGuard or mTLS gRPC.`,
        sourceCountry: srcJur.countryCode,
        targetCountry: dstJur.countryCode,
        affectedNodeIds: [src.id, dst.id],
        affectedEdgeIds: [edge.id],
      });
    } else if (crossCloudPlainHttp) {
      edgeBand = edgeBand === 'violation' ? 'violation' : 'warning';
      const reason = `Cross-cloud ${edge.protocol} lacks WireGuard/mTLS (${src.provider.toUpperCase()}→${dst.provider.toUpperCase()})`;
      edgeReasons.push(reason);
      pushNodeIssue(src.id, 'warning', reason);
      pushNodeIssue(dst.id, 'warning', reason);
      findings.push({
        id: `dcomp-enc-transit-warn-${edge.id}`,
        ruleCode: 'DENC-003',
        category: 'transit-encryption',
        severity: 'warning',
        title: `Cross-cloud ${edge.protocol} link without WireGuard / mTLS (${src.name} → ${dst.name})`,
        description: `Traffic crosses ${src.provider.toUpperCase()} to ${dst.provider.toUpperCase()} over standard ${edge.protocol} rather than an encrypted WireGuard mesh or mTLS gRPC channel.`,
        remediationHint: `Switch ${src.name} → ${dst.name} link protocol to WireGuard or gRPC with mTLS.`,
        sourceCountry: srcJur.countryCode,
        targetCountry: dstJur.countryCode,
        affectedNodeIds: [src.id, dst.id],
        affectedEdgeIds: [edge.id],
      });
    }

    const encryptionLabel = isUnencryptedTransit
      ? 'UNENC'
      : edge.protocol === 'WireGuard'
        ? 'WG'
        : edge.protocol === 'SQL/TLS'
          ? 'SQL/TLS'
          : edge.protocol === 'gRPC'
            ? 'mTLS'
            : 'TLS';

    const routeBadge = crossesCountryBorder
      ? `${srcJur.countryCode}→${dstJur.countryCode} · ${encryptionLabel}${isUnencryptedTransit ? ' !' : ''}`
      : isUnencryptedTransit
        ? `${srcJur.countryCode} · UNENC !`
        : `${srcJur.countryCode} · ${encryptionLabel} OK`;

    edgesById[edge.id] = {
      edgeId: edge.id,
      band: edgeBand,
      strokeHex: DATA_BAND_COLORS[edgeBand].strokeHex,
      crossesCountryBorder,
      isUnencryptedTransit,
      fromCountryCode: srcJur.countryCode,
      toCountryCode: dstJur.countryCode,
      encryptionLabel,
      routeBadge,
      reason: edgeReasons[0],
    };
  }

  // 2. Evaluate At-Rest Encryption & KMS Key Governance on Stateful / Tagged Nodes (DENC-004)
  const encryptedAtRestByNodeId = new Map<string, { encrypted: boolean; kms: boolean }>();

  for (const node of blueprint.nodes) {
    const tags = tagsByNodeId.get(node.id)!;
    const jur = jurByNodeId.get(node.id)!;
    const explicitUnenc = hasExplicitUnencryptedTag(tags);
    const hasKms = hasKmsOrVaultHardening(node, tags);

    if (explicitUnenc) {
      unencryptedAtRestCount += 1;
      encryptedAtRestByNodeId.set(node.id, { encrypted: false, kms: false });
      const reason = `Unencrypted data at rest (${node.name})`;
      pushNodeIssue(node.id, 'critical', reason);
      findings.push({
        id: `dcomp-enc-rest-${node.id}`,
        ruleCode: 'DENC-004',
        category: 'rest-encryption',
        severity: 'critical',
        title: `Unencrypted data at rest on ${node.name} (${jur.countryName})`,
        description: `${node.name} (${node.serviceType}) has encryption disabled at rest, exposing persisted records and snapshots in ${jur.region}.`,
        remediationHint: `Enable AES-256 KMS encryption at rest (encryption_at_rest=kms-aes256) and bind a customer-managed KMS key.`,
        sourceCountry: jur.countryCode,
        affectedNodeIds: [node.id],
        affectedEdgeIds: [],
      });
    } else if (isStatefulDataNode(node) && !hasKms) {
      unencryptedAtRestCount += 1;
      encryptedAtRestByNodeId.set(node.id, { encrypted: true, kms: false });
      const isHighRiskStore =
        (node.category === 'database' || node.category === 'storage') &&
        (jur.isStrictResidencyZone ||
          (crossBorderPeersByNodeId.get(node.id)?.size ?? 0) > 0);

      if (isHighRiskStore) {
        const reason = `Stateful ${node.category} missing KMS/CMK encryption (${jur.countryCode})`;
        pushNodeIssue(node.id, 'critical', reason);
        findings.push({
          id: `dcomp-enc-rest-${node.id}`,
          ruleCode: 'DENC-004',
          category: 'rest-encryption',
          severity: 'critical',
          title: `Missing KMS/CMK encryption key on regulated ${node.category} ${node.name}`,
          description: `${node.name} (${jur.countryName}) persists regulated or cross-border state without customer-managed KMS/Vault envelope encryption.`,
          remediationHint: `Attach KMS/Vault library (aws-kms / cloud-kms) and tag encryption_at_rest=kms-aes256 on ${node.name}.`,
          sourceCountry: jur.countryCode,
          affectedNodeIds: [node.id],
          affectedEdgeIds: [],
        });
      } else {
        const reason = `No customer-managed KMS key on ${node.category} (${jur.countryCode})`;
        pushNodeIssue(node.id, 'warning', reason);
        findings.push({
          id: `dcomp-enc-rest-warn-${node.id}`,
          ruleCode: 'DENC-004',
          category: 'rest-encryption',
          severity: 'warning',
          title: `Default disk encryption without CMK/KMS governance on ${node.name}`,
          description: `${node.name} (${node.serviceType} in ${jur.region}) lacks an explicit customer-managed KMS/Vault key policy for key rotation and audit trails.`,
          remediationHint: `Configure a customer-managed KMS key (kms-cmk) and set encryption_at_rest=kms-aes256 on ${node.name}.`,
          sourceCountry: jur.countryCode,
          affectedNodeIds: [node.id],
          affectedEdgeIds: [],
        });
      }
    } else {
      encryptedAtRestByNodeId.set(node.id, { encrypted: true, kms: hasKms || !isStatefulDataNode(node) });
    }
  }

  // 3. Assemble per-node Data Compliance Heatmap visuals & Country Rollup
  const nodesById: Record<string, NodeDataComplianceVisual> = {};
  const countryBuckets = new Map<
    string,
    {
      countryCode: string;
      countryName: string;
      regulatoryZone: string;
      nodeCount: number;
      statefulNodeCount: number;
    }
  >();

  let violationNodeCount = 0;
  let warningNodeCount = 0;
  let compliantNodeCount = 0;
  let topOffender: NodeDataComplianceVisual | null = null;

  for (const node of blueprint.nodes) {
    const jur = jurByNodeId.get(node.id)!;
    const violReasons = nodeViolationsById.get(node.id) ?? [];
    const warnReasons = nodeWarningsById.get(node.id) ?? [];
    const peerCountries = Array.from(crossBorderPeersByNodeId.get(node.id) ?? []);
    const encRest = encryptedAtRestByNodeId.get(node.id) ?? {
      encrypted: true,
      kms: true,
    };

    const existingCountry = countryBuckets.get(jur.countryCode) ?? {
      countryCode: jur.countryCode,
      countryName: jur.countryName,
      regulatoryZone: jur.regulatoryZone,
      nodeCount: 0,
      statefulNodeCount: 0,
    };
    existingCountry.nodeCount += 1;
    if (isStatefulDataNode(node)) {
      existingCountry.statefulNodeCount += 1;
    }
    countryBuckets.set(jur.countryCode, existingCountry);

    const band: DataComplianceBand =
      violReasons.length > 0
        ? 'violation'
        : warnReasons.length > 0
          ? 'warning'
          : 'compliant';

    if (band === 'violation') violationNodeCount += 1;
    else if (band === 'warning') warningNodeCount += 1;
    else compliantNodeCount += 1;

    const intensity =
      band === 'violation'
        ? Math.min(1, Number((0.84 + violReasons.length * 0.06).toFixed(2)))
        : band === 'warning'
          ? Math.min(0.76, Number((0.56 + warnReasons.length * 0.07).toFixed(2)))
          : 0.16;

    const encryptionBadge = !encRest.encrypted
      ? 'UNENC'
      : isStatefulDataNode(node)
        ? encRest.kms
          ? 'KMS-CMK'
          : 'NO KMS'
        : 'TLS OK';

    const residencyBadge =
      band === 'violation'
        ? peerCountries.length > 0
          ? jur.isGlobalAnycast
            ? 'BORDER RISK'
            : `LEAVES ${jur.countryCode}`
          : 'UNENC RISK'
        : band === 'warning'
          ? !encRest.kms
            ? 'ADD KMS'
            : 'BORDER FLOW'
          : 'RESIDENCY OK';

    const markerBadge =
      band === 'violation'
        ? peerCountries.length > 0
          ? `${jur.countryCode}→${peerCountries[0]} · ${residencyBadge}`
          : `${jur.countryCode} · ${encryptionBadge}`
        : band === 'warning'
          ? `${jur.countryCode} · ${encryptionBadge}`
          : `${jur.countryCode} · ${encryptionBadge}`;

    let primaryBadge = `${jur.countryCode} · Local`;
    if (band === 'violation') {
      if (peerCountries.length > 0) {
        primaryBadge = `${jur.countryCode}↔${peerCountries[0]} Flow`;
      } else if (!encRest.encrypted || !encRest.kms) {
        primaryBadge = `Unenc (${jur.countryCode})`;
      } else {
        primaryBadge = `${violReasons.length} Data Risk`;
      }
    } else if (band === 'warning') {
      if (isStatefulDataNode(node) && !encRest.kms) {
        primaryBadge = `No KMS (${jur.countryCode})`;
      } else if (peerCountries.length > 0) {
        primaryBadge = `${jur.countryCode}→${peerCountries[0]} Flow`;
      } else {
        primaryBadge = `No mTLS`;
      }
    }

    const secondaryLabel =
      band === 'violation'
        ? !encRest.encrypted
          ? 'UNENC'
          : peerCountries.length > 0
            ? jur.isGlobalAnycast
              ? 'BORDER RISK'
              : `LEAVES ${jur.countryCode}`
            : 'NO TLS/KMS'
        : band === 'warning'
          ? !encRest.kms
            ? 'ADD KMS'
            : 'ADVISORY'
          : encRest.kms && isStatefulDataNode(node)
            ? 'KMS+TLS'
            : 'TLS OK';

    const palette = DATA_BAND_COLORS[band];
    const visual: NodeDataComplianceVisual = {
      nodeId: node.id,
      nodeName: node.name,
      jurisdiction: jur,
      band,
      intensity,
      violationCount: violReasons.length,
      warningCount: warnReasons.length,
      encryptedAtRest: encRest.encrypted,
      kmsManaged: encRest.kms,
      crossBorderPeerCountries: peerCountries,
      encryptionBadge,
      residencyBadge,
      markerBadge,
      primaryBadge,
      secondaryLabel,
      reasons: [...violReasons, ...warnReasons],
      fillHex: palette.fillHex,
      strokeHex: palette.strokeHex,
    };

    nodesById[node.id] = visual;

    const candidateRank = visual.violationCount * 100 + visual.warningCount * 15;
    const leaderRank = topOffender
      ? topOffender.violationCount * 100 + topOffender.warningCount * 15
      : 0;
    if ((visual.violationCount > 0 || visual.warningCount > 0) && candidateRank > leaderRank) {
      topOffender = visual;
    }
  }

  const criticalCount = findings.filter((f) => f.severity === 'critical').length;
  const warningCount = findings.filter((f) => f.severity === 'warning').length;
  const rawScore = 100 - criticalCount * 16 - warningCount * 7;
  const scorePct =
    blueprint.nodes.length === 0 ? 100 : Math.max(0, Math.min(100, rawScore));

  const status: DataComplianceReport['status'] =
    criticalCount > 0 ? 'non-compliant' : warningCount > 0 ? 'warning' : 'compliant';

  return {
    scorePct,
    status,
    criticalCount,
    warningCount,
    crossBorderTransferCount,
    unencryptedTransitCount,
    unencryptedAtRestCount,
    activeCountries: Array.from(countryBuckets.values()).sort(
      (a, b) => b.nodeCount - a.nodeCount || a.countryCode.localeCompare(b.countryCode),
    ),
    crossBorderCorridors: Array.from(corridorMap.values()).sort(
      (a, b) => b.edgeCount - a.edgeCount,
    ),
    findings,
    nodesById,
    edgesById,
    violationNodeCount,
    warningNodeCount,
    compliantNodeCount,
    topOffender,
  };
}

/**
 * Remediates Data Compliance violations across the blueprint by:
 *  1. Upgrading unencrypted database/storage links to `SQL/TLS` and cross-border/cross-cloud links to `WireGuard`.
 *  2. Attaching customer-managed KMS (`kms-cmk`) & `encryption_at_rest=kms-aes256` metadata to stateful stores.
 *  3. Applying tokenized cross-border transfer safeguards (`data_residency=scc-tokenized`) to cross-country endpoints.
 */
export function hardenDataComplianceBlueprint(
  blueprint: ArchitectureBlueprint,
): ArchitectureBlueprint {
  const report = evaluateDataCompliance(blueprint);
  if (report.findings.length === 0) return blueprint;

  const crossBorderNodeIds = new Set<string>();
  for (const finding of report.findings) {
    if (finding.ruleCode === 'DRES-001' || finding.ruleCode === 'DSOV-002') {
      for (const nid of finding.affectedNodeIds) {
        crossBorderNodeIds.add(nid);
      }
    }
  }

  const nextNodes: ArchNode[] = blueprint.nodes.map((node) => {
    const nextLibs = [...node.libraries];
    const nextTags: Record<string, string> = {
      ...sanitizeMetadataTags(node.metadataTags),
    };

    // Clear any explicit plaintext/disabled encryption tags
    for (const key of ['encryption', 'encryption_at_rest', 'encryption_in_transit', 'tls']) {
      if (
        nextTags[key] &&
        ['none', 'false', 'off', 'disabled', 'plaintext', 'unencrypted'].includes(
          nextTags[key].toLowerCase(),
        )
      ) {
        delete nextTags[key];
      }
    }

    if (isStatefulDataNode(node)) {
      if (!hasKmsOrVaultHardening(node, nextTags)) {
        const kmsLib =
          node.provider === 'aws'
            ? 'aws-kms-cmk'
            : node.provider === 'gcp'
              ? 'cloud-kms-cmk'
              : node.provider === 'azure'
                ? 'azure-keyvault-cmk'
                : 'hashicorp-vault-kms';
        if (!nextLibs.includes(kmsLib)) {
          nextLibs.push(kmsLib);
        }
      }
      nextTags.encryption_at_rest = 'kms-aes256';
    }

    if (crossBorderNodeIds.has(node.id)) {
      nextTags.data_residency = 'scc-tokenized';
    }

    return {
      ...node,
      libraries: nextLibs,
      metadataTags: Object.keys(nextTags).length > 0 ? nextTags : undefined,
    };
  });

  const nodeById = new Map(nextNodes.map((n) => [n.id, n]));
  const nextEdges: ArchEdge[] = blueprint.edges.map((edge) => {
    const src = nodeById.get(edge.source);
    const dst = nodeById.get(edge.target);
    if (!src || !dst) return edge;

    const edgeVisual = report.edgesById[edge.id];
    if (!edgeVisual || edgeVisual.band === 'compliant') {
      return edge;
    }

    if (dst.category === 'database' || dst.category === 'storage') {
      return {
        ...edge,
        protocol: 'SQL/TLS',
        sync: true,
      };
    }

    return {
      ...edge,
      protocol: 'WireGuard',
    };
  });

  return {
    ...blueprint,
    nodes: nextNodes,
    edges: nextEdges,
  };
}
