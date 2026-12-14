import {
  ArchitectureBlueprint,
  ArchNode,
  DeploymentEnvironment,
  PerformanceReport,
} from '../types/architecture';
import { PROVIDER_META } from './catalogAndTemplates';
import {
  generateArchifyDocumentation,
  generateGraphvizDotCode,
  generatePythonDiagramsCode,
  generateTerraformMultiCloudHcl,
} from './diagramsSync';

export type TerraformProviderPresetId =
  | 'all'
  | 'aws'
  | 'gcp'
  | 'azure'
  | 'aws-gcp'
  | 'aws-azure'
  | 'gcp-azure'
  | 'public-cloud'
  | 'hybrid-onprem'
  | 'on-prem';

export interface TerraformProviderPreset {
  id: TerraformProviderPresetId;
  label: string;
  shortLabel: string;
  description: string;
  providers: DeploymentEnvironment[];
}

export const TERRAFORM_PROVIDER_PRESETS: TerraformProviderPreset[] = [
  {
    id: 'all',
    label: 'All Providers (Full Multi-Cloud + Hybrid)',
    shortLabel: 'All Providers',
    description: 'Emit Terraform blocks for every cloud, hybrid, and on-premises resource',
    providers: ['aws', 'gcp', 'azure', 'hybrid', 'on-prem'],
  },
  {
    id: 'aws-gcp',
    label: 'AWS + GCP (Dual-Cloud)',
    shortLabel: 'AWS + GCP',
    description: 'Filter Terraform HCL to AWS and Google Cloud Platform workloads only',
    providers: ['aws', 'gcp'],
  },
  {
    id: 'aws-azure',
    label: 'AWS + Azure (Dual-Cloud)',
    shortLabel: 'AWS + Azure',
    description: 'Filter Terraform HCL to AWS and Microsoft Azure workloads only',
    providers: ['aws', 'azure'],
  },
  {
    id: 'gcp-azure',
    label: 'GCP + Azure (Dual-Cloud)',
    shortLabel: 'GCP + Azure',
    description: 'Filter Terraform HCL to Google Cloud and Microsoft Azure workloads only',
    providers: ['gcp', 'azure'],
  },
  {
    id: 'public-cloud',
    label: 'Public Multi-Cloud (AWS + GCP + Azure)',
    shortLabel: 'AWS + GCP + Azure',
    description: 'Include all public hyperscaler resources and exclude hybrid/on-prem clusters',
    providers: ['aws', 'gcp', 'azure'],
  },
  {
    id: 'aws',
    label: 'AWS Only',
    shortLabel: 'AWS Only',
    description: 'Filter Terraform HCL strictly to Amazon Web Services resources',
    providers: ['aws'],
  },
  {
    id: 'gcp',
    label: 'GCP Only',
    shortLabel: 'GCP Only',
    description: 'Filter Terraform HCL strictly to Google Cloud Platform resources',
    providers: ['gcp'],
  },
  {
    id: 'azure',
    label: 'Azure Only',
    shortLabel: 'Azure Only',
    description: 'Filter Terraform HCL strictly to Microsoft Azure resources',
    providers: ['azure'],
  },
  {
    id: 'hybrid-onprem',
    label: 'Hybrid + On-Premises (Kubernetes)',
    shortLabel: 'Hybrid + On-Prem',
    description: 'Filter Terraform HCL to Hybrid mesh and sovereign On-Premises deployments',
    providers: ['hybrid', 'on-prem'],
  },
  {
    id: 'on-prem',
    label: 'On-Premises Sovereign Only',
    shortLabel: 'On-Prem Only',
    description: 'Filter Terraform HCL strictly to sovereign On-Premises clusters',
    providers: ['on-prem'],
  },
];

export type ExportArtifactId = 'archify' | 'terraform' | 'diagrams' | 'graphviz';

export interface ExportArtifactVisibility {
  archify: boolean;
  terraform: boolean;
  diagrams: boolean;
  graphviz: boolean;
}

export const DEFAULT_EXPORT_ARTIFACT_VISIBILITY: ExportArtifactVisibility = {
  archify: true,
  terraform: true,
  diagrams: true,
  graphviz: true,
};

export interface GeneratedExportArtifact {
  id: ExportArtifactId;
  label: string;
  filePath: string;
  language: 'markdown' | 'hcl' | 'python' | 'dot';
  fenceLang: string;
  sectionHeading: string;
  content: string;
  lineCount: number;
  byteSize: number;
  matchedResourceCount?: number;
  totalResourceCount?: number;
}

export interface ExportBundleSummary {
  preset: TerraformProviderPreset;
  matchedTerraformNodes: ArchNode[];
  excludedTerraformNodes: ArchNode[];
  matchedProviderLabels: string[];
  availableProviderLabels: string[];
  artifacts: GeneratedExportArtifact[];
  visibleArtifacts: GeneratedExportArtifact[];
  combinedMarkdown: string;
  totalLines: number;
  totalBytes: number;
  downloadFilename: string;
}

export function getProviderPresetById(id: TerraformProviderPresetId): TerraformProviderPreset {
  return (
    TERRAFORM_PROVIDER_PRESETS.find((preset) => preset.id === id) ??
    TERRAFORM_PROVIDER_PRESETS[0]
  );
}

export function filterBlueprintNodesByPreset(
  blueprint: ArchitectureBlueprint,
  presetId: TerraformProviderPresetId,
): { matched: ArchNode[]; excluded: ArchNode[]; preset: TerraformProviderPreset } {
  const preset = getProviderPresetById(presetId);
  const allowed = new Set<DeploymentEnvironment>(preset.providers);
  const matched: ArchNode[] = [];
  const excluded: ArchNode[] = [];

  for (const node of blueprint.nodes) {
    if (allowed.has(node.provider)) {
      matched.push(node);
    } else {
      excluded.push(node);
    }
  }

  return { matched, excluded, preset };
}

function measureContent(content: string): { lineCount: number; byteSize: number } {
  const lineCount = content.length === 0 ? 0 : content.split('\n').length;
  const byteSize = new TextEncoder().encode(content).length;
  return { lineCount, byteSize };
}

export function buildExportBundle(
  blueprint: ArchitectureBlueprint,
  perfReport: PerformanceReport,
  presetId: TerraformProviderPresetId,
  visibility: ExportArtifactVisibility,
): ExportBundleSummary {
  const { matched, excluded, preset } = filterBlueprintNodesByPreset(blueprint, presetId);

  const archifyContent = generateArchifyDocumentation(blueprint, perfReport);
  const terraformContent = generateTerraformMultiCloudHcl(blueprint, {
    allowedProviders: preset.providers,
    presetLabel: preset.shortLabel,
  });
  const diagramsContent = generatePythonDiagramsCode(blueprint);
  const graphvizContent = generateGraphvizDotCode(blueprint);

  const artifacts: GeneratedExportArtifact[] = [
    {
      id: 'archify',
      label: 'Archify Docs',
      filePath: 'ARCHIFY.md',
      language: 'markdown',
      fenceLang: 'markdown',
      sectionHeading: 'Archify Architecture Specification (`ARCHIFY.md`)',
      content: archifyContent,
      ...measureContent(archifyContent),
    },
    {
      id: 'terraform',
      label: 'Terraform HCL',
      filePath: 'infra/terraform/main.tf',
      language: 'hcl',
      fenceLang: 'hcl',
      sectionHeading: `Terraform HCL (${preset.shortLabel} · \`infra/terraform/main.tf\`)`,
      content: terraformContent,
      ...measureContent(terraformContent),
      matchedResourceCount: matched.length,
      totalResourceCount: blueprint.nodes.length,
    },
    {
      id: 'diagrams',
      label: 'Python Diagrams',
      filePath: 'docs/architecture_diagram.py',
      language: 'python',
      fenceLang: 'python',
      sectionHeading: 'Python `diagrams` Specification (`docs/architecture_diagram.py`)',
      content: diagramsContent,
      ...measureContent(diagramsContent),
    },
    {
      id: 'graphviz',
      label: 'Graphviz DOT',
      filePath: 'docs/topology.dot',
      language: 'dot',
      fenceLang: 'dot',
      sectionHeading: 'Graphviz `DOT` Specification (`docs/topology.dot`)',
      content: graphvizContent,
      ...measureContent(graphvizContent),
    },
  ];

  const visibleArtifacts = artifacts.filter((artifact) => visibility[artifact.id]);

  const combinedParts = visibleArtifacts.map((artifact) => {
    if (artifact.id === 'archify') {
      return artifact.content;
    }
    return `## ${artifact.sectionHeading}\n\`\`\`${artifact.fenceLang}\n${artifact.content}\n\`\`\``;
  });

  const combinedMarkdown = combinedParts.join('\n\n---\n\n');
  const totalLines = visibleArtifacts.reduce((sum, a) => sum + a.lineCount, 0);
  const totalBytes = new TextEncoder().encode(combinedMarkdown).length;

  const matchedProviderLabels = Array.from(
    new Set(matched.map((n) => PROVIDER_META[n.provider].shortLabel)),
  );
  const availableProviderLabels = Array.from(
    new Set(blueprint.nodes.map((n) => PROVIDER_META[n.provider].shortLabel)),
  );

  const presetSuffix = preset.id === 'all' ? '' : `-${preset.id}`;
  const downloadFilename = `${blueprint.id}${presetSuffix}-architecture-bundle.md`;

  return {
    preset,
    matchedTerraformNodes: matched,
    excludedTerraformNodes: excluded,
    matchedProviderLabels,
    availableProviderLabels,
    artifacts,
    visibleArtifacts,
    combinedMarkdown,
    totalLines,
    totalBytes,
    downloadFilename,
  };
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}
