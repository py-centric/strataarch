import {
  ArchitectureBlueprint,
  EnvironmentStage,
  TenantOrganization,
  TenantProjectRecord,
  WorkspaceSessionInfo,
} from '../types/architecture';
import { ARCHITECTURE_TEMPLATES } from '../engine/catalogAndTemplates';

export interface ActiveSessionDevice {
  sessionId: string;
  issuedAt: string;
  expiresAt: string;
  isCurrent: boolean;
  userAgent: string;
}

export interface TenancyStateSnapshot {
  session: WorkspaceSessionInfo;
  tenants: TenantOrganization[];
  projects: TenantProjectRecord[];
  activeProject: TenantProjectRecord | null;
  activeSessions: ActiveSessionDevice[];
}

let inMemoryBearerToken: string | null = 'strataarch-sovereign-local-session';

const nowIso = new Date().toISOString();
const defaultTenant: TenantOrganization = {
  id: 'tenant-pycentric-local',
  name: 'PyCentric Local Workspace',
  slug: 'pycentric-local',
  complianceTier: 'SOC2-Type-II',
  role: 'owner',
  projectCount: 1,
};

const localState: TenancyStateSnapshot = {
  session: {
    authenticated: true,
    email: 'architect@local.pycentric',
    displayName: 'Local Architect',
    tenantId: defaultTenant.id,
    projectId: 'proj-strataarch-local',
    role: 'owner',
    isGuest: false,
  } as unknown as WorkspaceSessionInfo,
  tenants: [defaultTenant],
  projects: [
    {
      id: 'proj-strataarch-local',
      tenantId: defaultTenant.id,
      name: ARCHITECTURE_TEMPLATES[0]?.name || 'StrataArch Blueprint',
      environment: 'development',
      templateId: ARCHITECTURE_TEMPLATES[0]?.id || 'aws-step-functions-saga',
      blueprint: ARCHITECTURE_TEMPLATES[0],
      updatedAt: nowIso,
    } as unknown as TenantProjectRecord,
  ],
  activeProject: null,
  activeSessions: [
    {
      sessionId: 'ses-local-desktop',
      issuedAt: nowIso,
      expiresAt: new Date(Date.now() + 86400_000).toISOString(),
      isCurrent: true,
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'StrataArch Local',
    },
  ],
};
localState.activeProject = localState.projects[0] ?? null;

export async function bootstrapWorkspaceSession(): Promise<TenancyStateSnapshot> {
  inMemoryBearerToken = 'strataarch-sovereign-local-session';
  return { ...localState };
}

export async function getAuthenticatedHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (inMemoryBearerToken) {
    headers.Authorization = `Bearer ${inMemoryBearerToken}`;
  }
  return headers;
}

export async function registerWorkspaceAccount(params: {
  email: string;
  displayName: string;
  password: string;
}): Promise<TenancyStateSnapshot> {
  localState.session = {
    ...localState.session,
    email: params.email,
    displayName: params.displayName,
  };
  return { ...localState };
}

export async function loginWorkspaceAccount(params: {
  email: string;
  password: string;
}): Promise<TenancyStateSnapshot> {
  localState.session = {
    ...localState.session,
    email: params.email,
  };
  return { ...localState };
}

export async function logoutAndStartFreshSession(): Promise<TenancyStateSnapshot> {
  return bootstrapWorkspaceSession();
}

export async function switchTenancyContext(params: {
  tenantId?: string;
  projectId?: string;
}): Promise<TenancyStateSnapshot> {
  if (params.projectId) {
    const found = localState.projects.find((p) => p.id === params.projectId);
    if (found) localState.activeProject = found;
  }
  return { ...localState };
}

export async function createTenantOrganization(params: {
  name: string;
  complianceTier: 'SOC2-Type-II' | 'PCI-DSS' | 'ISO-27001';
}): Promise<TenancyStateSnapshot> {
  const created: TenantOrganization = {
    id: `tenant-${Date.now().toString(36)}`,
    name: params.name,
    slug: params.name.toLowerCase().replace(/[^a-z0-9]+/g, '-'),
    complianceTier: params.complianceTier,
    role: 'owner',
    projectCount: 0,
  };
  localState.tenants = [...localState.tenants, created];
  return { ...localState };
}

export async function createTenantProject(params: {
  name: string;
  environment: EnvironmentStage;
  templateId: string;
}): Promise<TenancyStateSnapshot> {
  const tpl = ARCHITECTURE_TEMPLATES.find((t) => t.id === params.templateId) ?? ARCHITECTURE_TEMPLATES[0];
  const proj = {
    id: `proj-${Date.now().toString(36)}`,
    tenantId: localState.tenants[0].id,
    name: params.name,
    environment: params.environment,
    templateId: params.templateId,
    blueprint: tpl,
    updatedAt: new Date().toISOString(),
  } as unknown as TenantProjectRecord;
  localState.projects = [...localState.projects, proj];
  localState.activeProject = proj;
  return { ...localState };
}

export async function saveProjectBlueprint(
  projectId: string,
  blueprint: ArchitectureBlueprint,
): Promise<TenantProjectRecord | null> {
  if (!projectId) return null;
  const idx = localState.projects.findIndex((p) => p.id === projectId);
  if (idx >= 0) {
    const updated = { ...localState.projects[idx], blueprint, updatedAt: new Date().toISOString() } as TenantProjectRecord;
    localState.projects[idx] = updated;
    if (localState.activeProject?.id === projectId) localState.activeProject = updated;
    return updated;
  }
  return null;
}
