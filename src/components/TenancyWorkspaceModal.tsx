import React, { useState } from 'react';
import {
  EnvironmentStage,
  TenantOrganization,
  TenantProjectRecord,
  WorkspaceSessionInfo,
} from '../types/architecture';
import { ARCHITECTURE_TEMPLATES } from '../engine/catalogAndTemplates';
import { ActiveSessionDevice } from '../services/tenancyClient';
import { Building2, FolderKanban, KeyRound, LogOut, Plus, X } from 'lucide-react';

interface TenancyWorkspaceModalProps {
  open: boolean;
  onClose: () => void;
  session: WorkspaceSessionInfo | null;
  tenants: TenantOrganization[];
  projects: TenantProjectRecord[];
  activeSessions: ActiveSessionDevice[];
  onSwitchTenant: (tenantId: string) => Promise<void>;
  onSwitchProject: (projectId: string) => Promise<void>;
  onCreateTenant: (
    name: string,
    complianceTier: 'SOC2-Type-II' | 'PCI-DSS' | 'ISO-27001',
  ) => Promise<void>;
  onCreateProject: (
    name: string,
    environment: EnvironmentStage,
    templateId: string,
  ) => Promise<void>;
  onRegisterAccount: (email: string, displayName: string, password: string) => Promise<void>;
  onLoginAccount: (email: string, password: string) => Promise<void>;
  onLogoutSession: () => Promise<void>;
}

export const TenancyWorkspaceModal: React.FC<TenancyWorkspaceModalProps> = ({
  open,
  onClose,
  session,
  tenants,
  projects,
  activeSessions,
  onSwitchTenant,
  onSwitchProject,
  onCreateTenant,
  onCreateProject,
  onRegisterAccount,
  onLoginAccount,
  onLogoutSession,
}) => {
  const [section, setSection] = useState<'projects' | 'tenants' | 'session'>('projects');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<boolean>(false);

  // New project form
  const [newProjectName, setNewProjectName] = useState<string>('');
  const [newProjectEnv, setNewProjectEnv] = useState<EnvironmentStage>('production');
  const [newProjectTemplate, setNewProjectTemplate] = useState<string>(
    ARCHITECTURE_TEMPLATES[0].id,
  );

  // New tenant form
  const [newTenantName, setNewTenantName] = useState<string>('');
  const [newTenantTier, setNewTenantTier] = useState<'SOC2-Type-II' | 'PCI-DSS' | 'ISO-27001'>(
    'SOC2-Type-II',
  );

  // Session auth form
  const [authMode, setAuthMode] = useState<'login' | 'register'>('register');
  const [email, setEmail] = useState<string>('');
  const [displayName, setDisplayName] = useState<string>('');
  const [password, setPassword] = useState<string>('');

  if (!open) return null;

  const activeTenant = tenants.find((t) => t.id === session?.activeTenantId) ?? tenants[0] ?? null;

  const runAction = async (fn: () => Promise<void>) => {
    setErrorMsg(null);
    setBusy(true);
    try {
      await fn();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Operation failed.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="tenancy-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
    >
      <div className="w-full max-w-3xl rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-xl overflow-hidden flex flex-col max-h-[86vh]">
        {/* Modal Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2
              id="tenancy-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100"
            >
              Multi-Project Tenancy & Workspace Sessions
            </h2>
            {session && (
              <p className="text-xs text-slate-500 dark:text-slate-400 font-mono mt-0.5">
                {session.displayName} ({session.email}) · Session {session.sessionId.slice(0, 12)}
              </p>
            )}
          </div>
          <button
            type="button"
            aria-label="Close workspace tenancy dialog"
            onClick={onClose}
            className="p-1.5 rounded text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-1 px-6 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 text-xs">
          {(
            [
              { id: 'projects', label: 'Tenant Projects', icon: FolderKanban },
              { id: 'tenants', label: 'Organizations (Tenants)', icon: Building2 },
              { id: 'session', label: 'Sessions & Sign-In', icon: KeyRound },
            ] as const
          ).map((tab) => {
            const Icon = tab.icon;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setErrorMsg(null);
                  setSection(tab.id);
                }}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded font-medium transition-colors whitespace-nowrap shrink-0 ${
                  section === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-700 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                {tab.label}
              </button>
            );
          })}
        </div>

        {errorMsg && (
          <div
            role="alert"
            className="mx-6 mt-4 px-3 py-2 rounded border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-300 text-xs"
          >
            {errorMsg}
          </div>
        )}

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-6 text-xs">
          {section === 'projects' && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-slate-500 dark:text-slate-400">Active Tenant Organization</div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-slate-100 mt-0.5">
                    {activeTenant ? `${activeTenant.name} · ${activeTenant.complianceTier}` : 'None'}
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <label htmlFor="modal-tenant-select" className="text-slate-500 dark:text-slate-400">
                    Switch Tenant:
                  </label>
                  <select
                    id="modal-tenant-select"
                    value={activeTenant?.id ?? ''}
                    disabled={busy}
                    onChange={(e) => runAction(() => onSwitchTenant(e.target.value))}
                    className="px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 font-medium"
                  >
                    {tenants.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name} ({t.projectCount} projects)
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Project List */}
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {projects.map((prj) => {
                  const isActive = prj.id === session?.activeProjectId;
                  return (
                    <div
                      key={prj.id}
                      className={`p-3.5 flex items-center justify-between gap-4 ${
                        isActive ? 'bg-sky-500/5' : ''
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {prj.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          <span>{prj.environment}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{prj.blueprint.nodes.length} nodes</span>
                          <span aria-hidden="true"> · </span>
                          <span>Updated by {prj.updatedBy}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || isActive}
                        onClick={() =>
                          runAction(async () => {
                            await onSwitchProject(prj.id);
                            onClose();
                          })
                        }
                        className={`px-3 py-1.5 rounded font-medium whitespace-nowrap shrink-0 transition-colors ${
                          isActive
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                            : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900'
                        }`}
                      >
                        {isActive ? 'Active Project' : 'Open Project'}
                      </button>
                    </div>
                  );
                })}
              </div>

              {/* Create New Project Form */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = newProjectName.trim();
                  if (trimmed.length < 2) {
                    setErrorMsg('Please enter a project name (at least 2 characters).');
                    return;
                  }
                  runAction(async () => {
                    await onCreateProject(trimmed, newProjectEnv, newProjectTemplate);
                    setNewProjectName('');
                    onClose();
                  });
                }}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Create New Isolated Project in {activeTenant?.name ?? 'Tenant'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label
                      htmlFor="new-project-name-input"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Project Name
                    </label>
                    <input
                      id="new-project-name-input"
                      type="text"
                      required
                      minLength={2}
                      value={newProjectName}
                      onChange={(e) => setNewProjectName(e.target.value)}
                      placeholder="e.g. EU Sovereign Payments"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-project-env-select"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Default Environment
                    </label>
                    <select
                      id="new-project-env-select"
                      value={newProjectEnv}
                      onChange={(e) => setNewProjectEnv(e.target.value as EnvironmentStage)}
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="production">Production</option>
                      <option value="staging">Staging</option>
                      <option value="development">Development</option>
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="new-project-template-select"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Starter Pattern
                    </label>
                    <select
                      id="new-project-template-select"
                      value={newProjectTemplate}
                      onChange={(e) => setNewProjectTemplate(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      {ARCHITECTURE_TEMPLATES.map((tpl) => (
                        <option key={tpl.id} value={tpl.id}>
                          {tpl.name}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create & Switch Project
                </button>
              </form>
            </>
          )}

          {section === 'tenants' && (
            <>
              <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
                {tenants.map((tenant) => {
                  const isCurrent = tenant.id === session?.activeTenantId;
                  return (
                    <div
                      key={tenant.id}
                      className={`p-3.5 flex items-center justify-between gap-4 ${
                        isCurrent ? 'bg-sky-500/5' : ''
                      }`}
                    >
                      <div>
                        <div className="font-semibold text-slate-900 dark:text-slate-100">
                          {tenant.name}
                        </div>
                        <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                          <span>{tenant.slug}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{tenant.complianceTier}</span>
                          <span aria-hidden="true"> · </span>
                          <span>Role: {tenant.role}</span>
                          <span aria-hidden="true"> · </span>
                          <span>{tenant.projectCount} projects</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy || isCurrent}
                        onClick={() => runAction(() => onSwitchTenant(tenant.id))}
                        className={`px-3 py-1.5 rounded font-medium whitespace-nowrap shrink-0 ${
                          isCurrent
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 cursor-default'
                            : 'bg-slate-900 hover:bg-slate-800 dark:bg-slate-100 dark:hover:bg-white text-white dark:text-slate-900'
                        }`}
                      >
                        {isCurrent ? 'Active Tenant' : 'Switch Tenant'}
                      </button>
                    </div>
                  );
                })}
              </div>

              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const trimmed = newTenantName.trim();
                  if (trimmed.length < 2) {
                    setErrorMsg('Tenant organization name must be at least 2 characters.');
                    return;
                  }
                  runAction(async () => {
                    await onCreateTenant(trimmed, newTenantTier);
                    setNewTenantName('');
                  });
                }}
                className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3"
              >
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  Provision New Tenant Organization
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label
                      htmlFor="new-tenant-name-input"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Organization Name
                    </label>
                    <input
                      id="new-tenant-name-input"
                      type="text"
                      required
                      minLength={2}
                      value={newTenantName}
                      onChange={(e) => setNewTenantName(e.target.value)}
                      placeholder="e.g. Sovereign Healthcare Cloud"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-tenant-tier-select"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Compliance Framework
                    </label>
                    <select
                      id="new-tenant-tier-select"
                      value={newTenantTier}
                      onChange={(e) =>
                        setNewTenantTier(
                          e.target.value as 'SOC2-Type-II' | 'PCI-DSS' | 'ISO-27001',
                        )
                      }
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    >
                      <option value="SOC2-Type-II">SOC2-Type-II</option>
                      <option value="PCI-DSS">PCI-DSS</option>
                      <option value="ISO-27001">ISO-27001</option>
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  disabled={busy}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Tenant Workspace
                </button>
              </form>
            </>
          )}

          {section === 'session' && (
            <div className="space-y-5">
              {/* Current Session Details */}
              <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Current Session: {session?.displayName}
                  </div>
                  <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    <span>{session?.email}</span>
                    <span aria-hidden="true"> · </span>
                    <span>
                      Mode:{' '}
                      {session?.authMode === 'authenticated'
                        ? 'Authenticated Account'
                        : 'Isolated Ephemeral Session'}
                    </span>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runAction(onLogoutSession)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium whitespace-nowrap shrink-0"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  Revoke & Start New Session
                </button>
              </div>

              {/* Active Sessions List */}
              {activeSessions.length > 0 && (
                <div className="space-y-2">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Active Server-Verified Sessions ({activeSessions.length})
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 font-mono text-[11px]">
                    {activeSessions.map((ses) => (
                      <div
                        key={ses.sessionId}
                        className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                      >
                        <div className="truncate">
                          <span className="text-slate-900 dark:text-slate-100 font-semibold">
                            {ses.sessionId}
                          </span>
                          <span aria-hidden="true"> · </span>
                          <span className="text-slate-500 dark:text-slate-400">
                            {ses.userAgent}
                          </span>
                        </div>
                        <span className="text-emerald-600 dark:text-emerald-400 shrink-0">
                          {ses.isCurrent ? 'Current Bearer Token' : 'Active'}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Register or Sign In to Named Account */}
              <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    {authMode === 'register'
                      ? 'Create Named Architect Session'
                      : 'Sign In to Existing Architect Session'}
                  </div>
                  <div className="flex items-center gap-1 p-0.5 rounded bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setAuthMode('register');
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium ${
                        authMode === 'register'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Register
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setErrorMsg(null);
                        setAuthMode('login');
                      }}
                      className={`px-2.5 py-1 rounded text-xs font-medium ${
                        authMode === 'login'
                          ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      Sign In
                    </button>
                  </div>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    runAction(async () => {
                      if (authMode === 'register') {
                        await onRegisterAccount(email, displayName, password);
                      } else {
                        await onLoginAccount(email, password);
                      }
                      setPassword('');
                    });
                  }}
                  className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end"
                >
                  <div>
                    <label
                      htmlFor="session-email-input"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Architect Email
                    </label>
                    <input
                      id="session-email-input"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="architect@company.io"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  {authMode === 'register' && (
                    <div>
                      <label
                        htmlFor="session-name-input"
                        className="block text-slate-500 dark:text-slate-400 mb-1"
                      >
                        Display Name
                      </label>
                      <input
                        id="session-name-input"
                        type="text"
                        required
                        minLength={2}
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        placeholder="Ada Lovelace"
                        className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="session-password-input"
                      className="block text-slate-500 dark:text-slate-400 mb-1"
                    >
                      Password (min 8 chars)
                    </label>
                    <input
                      id="session-password-input"
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="••••••••"
                      className="w-full px-2.5 py-1.5 rounded bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100"
                    />
                  </div>

                  <div>
                    <button
                      type="submit"
                      disabled={busy}
                      className="px-4 py-1.5 rounded-lg bg-sky-600 hover:bg-sky-500 text-white font-medium transition-colors whitespace-nowrap shrink-0"
                    >
                      {authMode === 'register' ? 'Create & Switch Session' : 'Sign In'}
                    </button>
                  </div>
                </form>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
