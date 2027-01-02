import { notifyNotImplemented } from './events';
import type {
  AuditRow,
  ContextBudget,
  ContextOverride,
  PolicyRule,
  PresetSummary,
  ProbeOutcome,
  RulePatch,
  TokenContext,
  TokenPatch,
  TokenView,
  UpstreamCreate,
  UpstreamFormat,
  UpstreamHealth,
  UpstreamInfo,
  UpstreamPatch,
} from './types';

/**
 * Preview mode: set VITE_USE_MOCK=true to run on in-memory mock data without a
 * daemon. Checked inline (not via a shared const) so the bundler can statically
 * eliminate these branches and tree-shake the entire mock tree out of prod.
 */
const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';

/** Lazily pull in the mock API; only reachable when VITE_USE_MOCK is on. */
async function mockApi(): Promise<typeof import('./mock/handler')> {
  return import('./mock/handler');
}

let csrf: string | null = USE_MOCK ? 'ocp_csrf_token_mock_99a8f' : null;

/**
 * Thrown when the server says the dashboard is not exposed on this surface
 * (403 + `code: 'dashboard_not_exposed'`). `ConnectionBanner` also listens for
 * the `ocp:blocked` window event this triggers, so the full-screen recovery card
 * shows regardless of which page ran the request.
 */
export class DashboardBlockedError extends Error {
  constructor(
    message: string,
    readonly gates: string[] = [],
  ) {
    super(message);
    this.name = 'DashboardBlockedError';
  }
}

export class CapabilityDeniedError extends Error {
  constructor(
    message: string,
    readonly capability: string,
    readonly surface?: string,
  ) {
    super(message);
    this.name = 'CapabilityDeniedError';
  }
}

async function ensureCsrf(): Promise<string> {
  if (csrf) return csrf;
  try {
    const session = await apiFetch<{ csrf: string }>('/api/session');
    if (session?.csrf) csrf = session.csrf;
  } catch {
    // Fall through with an empty header; the server answers 403 and the UI shows the error.
  }
  return csrf ?? '';
}

/** Authenticated request with CSRF and error handling; the caller reads the body. */
async function apiRequest(path: string, options?: RequestInit, retried = false): Promise<Response> {
  const mutating = Boolean(options?.method && options.method !== 'GET' && path !== '/api/session');
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...((options?.headers as Record<string, string>) || {}),
  };
  if (mutating) headers['x-ocproxy-csrf'] = await ensureCsrf();

  let res: Response;
  try {
    res = await fetch(path, {
      credentials: 'same-origin',
      ...options,
      headers,
    });
    window.dispatchEvent(new Event('ocp:online'));
  } catch {
    window.dispatchEvent(new Event('ocp:offline'));
    throw new Error('ocproxy is unreachable');
  }

  if (res.status === 401) {
    csrf = null;
    window.location.href = '/login?expired=1';
    throw new Error('Unauthorized');
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({ error: res.statusText }));
    if (res.status === 403 && errBody.error === 'csrf' && mutating && !retried) {
      csrf = null;
      return apiRequest(path, options, true);
    }
    const message = typeof errBody.error === 'string' ? errBody.error : JSON.stringify(errBody.error || res.statusText);
    if (res.status === 403 && errBody.code === 'capability_denied') {
      const capability = typeof errBody.capability === 'string' ? errBody.capability : 'manage-data';
      const surface = typeof errBody.surface === 'string' ? errBody.surface : undefined;
      window.dispatchEvent(
        new CustomEvent('ocp:capability-denied', {
          detail: { capability, surface, message },
        }),
      );
      throw new CapabilityDeniedError(message, capability, surface);
    }
    if (res.status === 403 && errBody.code === 'dashboard_not_exposed') {
      const gates = Array.isArray(errBody.gates) ? errBody.gates.map(String) : [];
      window.dispatchEvent(new CustomEvent('ocp:blocked', { detail: { gates, message } }));
      throw new DashboardBlockedError(message, gates);
    }
    if (res.status === 404 && (message === 'not found' || message === 'Not Found' || message === res.statusText)) {
      notifyNotImplemented(path);
    }
    throw new Error(message);
  }

  return res;
}

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  if (USE_MOCK) {
    const { handleMockRequest } = await mockApi();
    await new Promise((r) => setTimeout(r, 150));
    return handleMockRequest<T>(path, options);
  }
  const data = await (await apiRequest(path, options)).json();
  if (path === '/api/session' && data && typeof data.csrf === 'string') csrf = data.csrf;
  return data;
}

export const api = {
  getSession: () =>
    apiFetch<{ csrf: string; local?: boolean; surface?: string; access?: Record<string, boolean> }>('/api/session'),
  /** Ends this browser's session on the server (POST /logout), not just the page. */
  logout: async (): Promise<void> => {
    if (USE_MOCK) return;
    await apiRequest('/logout', { method: 'POST' });
  },
  getSessions: () =>
    apiFetch<{
      sessions: Array<{
        id: string;
        created: number;
        seen: number;
        requests: number;
        label: string;
        surface?: string;
        host?: string;
        current: boolean;
      }>;
      max: number;
      presets: number[];
    }>('/api/sessions'),
  setSessionMax: (max: number) =>
    apiFetch<{ ok: boolean; max: number }>('/api/sessions/limit', { method: 'POST', body: JSON.stringify({ max }) }),
  revokeSession: (id: string) => apiFetch<{ ok: boolean }>(`/api/sessions/${id}`, { method: 'DELETE' }),
  revokeOtherSessions: () => apiFetch<{ ok: boolean }>('/api/sessions/revoke-others', { method: 'POST' }),
  revokeAllSessions: () => apiFetch<{ ok: boolean; revoked: number }>('/api/sessions/revoke-all', { method: 'POST' }),
  revokeSessionsByHost: (host: string) =>
    apiFetch<{ ok: boolean; revoked: number; signed_out: boolean }>('/api/sessions/revoke-host', {
      method: 'POST',
      body: JSON.stringify({ host }),
    }),
  revokeSessionsInScope: (surface: 'remote' | 'cloudflared' | 'tailscale' | 'outside') =>
    apiFetch<{ ok: boolean; revoked: number; signed_out: boolean }>('/api/sessions/revoke-surface', {
      method: 'POST',
      body: JSON.stringify({ surface }),
    }),
  getStatus: () => apiFetch<any>('/api/status'),
  getConfig: () => apiFetch<any>('/api/config'),
  listTokens: (opts?: { limit?: number; offset?: number }) => {
    const query = new URLSearchParams();
    if (opts?.limit !== undefined) query.set('limit', String(opts.limit));
    if (opts?.offset !== undefined) query.set('offset', String(opts.offset));
    const qs = query.toString();
    return apiFetch<{
      tokens: TokenView[];
      total?: number;
      node_link_total?: number;
      offset?: number;
      limit?: number;
    }>(`/api/tokens${qs ? `?${qs}` : ''}`);
  },
  getToken: (name: string) => apiFetch<TokenView>(`/api/tokens/${encodeURIComponent(name)}`),
  createToken: (data: {
    name: string;
    upstreams?: string[];
    allowed_models?: string[];
    denied_models?: string[];
    expires?: string;
  }) =>
    apiFetch<{ name: string; token: string; expires: string; upstreams: string[]; upstreams_defaulted: boolean }>(
      '/api/tokens',
      { method: 'POST', body: JSON.stringify(data) },
    ),
  updateToken: (name: string, patch: TokenPatch) =>
    apiFetch<{ ok: boolean; token: TokenView }>(`/api/tokens/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  renameToken: (name: string, to: string) =>
    apiFetch<{ ok: boolean; token: TokenView }>(`/api/tokens/${encodeURIComponent(name)}/rename`, {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),
  getAudit: (name?: string) =>
    apiFetch<{ audit: AuditRow[] }>(`/api/audit${name ? `?name=${encodeURIComponent(name)}` : ''}`),
  deleteToken: (name: string) =>
    apiFetch<{ ok: boolean }>(`/api/tokens/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  preparePlaygroundToken: () =>
    apiFetch<{ token: string; rotated: boolean }>('/api/playground/token', { method: 'POST', body: '{}' }),
  rotateToken: (name: string, graceHours = 24) =>
    apiFetch<{ name: string; token: string; prefix: string; grace_expires_at: string | null }>(
      `/api/tokens/${encodeURIComponent(name)}/rotate`,
      { method: 'POST', body: JSON.stringify({ grace_hours: graceHours }) },
    ),
  getUpstreams: () =>
    apiFetch<{ types: string[]; presets: PresetSummary[]; upstreams: UpstreamInfo[] }>('/api/providers'),
  getUpstream: (name: string) => apiFetch<UpstreamInfo>(`/api/providers/${encodeURIComponent(name)}`),
  createUpstream: (data: UpstreamCreate) =>
    apiFetch<{ ok: boolean; upstream: UpstreamInfo }>('/api/providers', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  clearInspector: () => apiFetch<any>('/api/inspector', { method: 'DELETE' }),
  clearLogs: (name: string) => apiFetch<any>(`/api/logs?name=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  putProviderIcon: (name: string, body: ArrayBuffer, contentType: string) =>
    apiRequest(`/api/providers/${encodeURIComponent(name)}/icon`, {
      method: 'PUT',
      headers: { 'content-type': contentType || 'application/octet-stream' },
      body,
    }),
  deleteProviderIcon: (name: string) =>
    apiRequest(`/api/providers/${encodeURIComponent(name)}/icon`, { method: 'DELETE' }),
  getConfigKey: (key: string) => apiFetch<any>(`/api/config/key?key=${encodeURIComponent(key)}`),
  setConfigKey: (key: string, value: unknown) =>
    apiFetch<any>('/api/config/key', { method: 'POST', body: JSON.stringify({ key, value }) }),
  unsetConfigKey: (key: string) =>
    apiFetch<any>('/api/config/key', { method: 'DELETE', body: JSON.stringify({ key }) }),
  validateConfig: () => apiFetch<any>('/api/config/validate'),
  getAutostart: () => apiFetch<any>('/api/service/autostart'),
  setAutostart: (enabled: boolean) =>
    apiFetch<any>('/api/service/autostart', { method: 'POST', body: JSON.stringify({ enabled }) }),
  tunnelLogin: () => apiFetch<any>('/api/tunnel/login', { method: 'POST' }),
  updateUpstream: (name: string, patch: UpstreamPatch) =>
    apiFetch<{ ok: boolean; upstream: UpstreamInfo }>(`/api/providers/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  deleteUpstream: (name: string) => apiFetch<any>(`/api/providers/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  setDefaultUpstream: (name: string) =>
    apiFetch<any>(`/api/providers/${encodeURIComponent(name)}/default`, { method: 'POST' }),
  clearDefaultUpstream: (name: string) =>
    apiFetch<any>(`/api/providers/${encodeURIComponent(name)}/default`, { method: 'DELETE' }),
  testUpstream: (name: string) =>
    apiFetch<UpstreamHealth>(`/api/providers/${encodeURIComponent(name)}/test`, { method: 'POST' }),
  probeUpstreamFormat: (name: string, format: UpstreamFormat, model?: string) =>
    apiFetch<ProbeOutcome>(`/api/providers/${encodeURIComponent(name)}/probe`, {
      method: 'POST',
      body: JSON.stringify({ format, ...(model?.trim() ? { model: model.trim() } : {}) }),
    }),
  getNodes: () => apiFetch<any>('/api/nodes'),
  createNode: (data: {
    name: string;
    url: string;
    cap?: number;
    label?: string;
    token?: string;
  }) => apiFetch<any>('/api/nodes', { method: 'POST', body: JSON.stringify(data) }),
  updateNode: (
    name: string,
    data: {
      url?: string;
      label?: string | null;
      cap?: number;
      token?: string | null;
      enabled?: boolean;
    },
  ) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}`, { method: 'PATCH', body: JSON.stringify(data) }),
  deleteNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  enableNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}/enable`, { method: 'POST' }),
  disableNode: (name: string) => apiFetch<any>(`/api/nodes/${encodeURIComponent(name)}/disable`, { method: 'POST' }),
  testNodeConnection: (data: { url: string; token?: string }) =>
    apiFetch<{
      url: string;
      ok: boolean;
      detail: string;
      host_id: string | null;
      auto_label: string | null;
      models_ok: boolean;
      error: string | null;
      model_count: number;
      providers: Array<{ upstream: string; providerType: string; models: string[] }>;
    }>('/api/nodes/test', { method: 'POST', body: JSON.stringify(data) }),
  getNodeCapabilities: (name: string, refresh = false) =>
    apiFetch<{
      name: string;
      ok: boolean;
      error: string | null;
      at: number;
      stale: boolean;
      model_count: number;
      providers: Array<{ upstream: string; providerType: string; models: string[] }>;
      models: Array<{ providerType: string; modelId: string; upstream: string }>;
    }>(`/api/nodes/${encodeURIComponent(name)}/capabilities${refresh ? '?refresh=1' : ''}`),
  probeNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/probe` : '/api/nodes/probe', { method: 'POST' }),
  wakeNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/wake` : '/api/nodes/wake', { method: 'POST' }),
  resetNode: (name?: string) =>
    apiFetch<any>(name ? `/api/nodes/${encodeURIComponent(name)}/reset` : '/api/nodes/reset', {
      method: 'POST',
    }),
  enrollNode: (data: { enrollment: string; name?: string; cap?: number }) =>
    apiFetch<{ ok: boolean; created?: boolean; updated?: boolean; node: unknown }>('/api/nodes/enroll', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  getNodeTokens: () =>
    apiFetch<{
      links: Array<{
        name: string;
        prefix: string;
        upstreams: string[];
        scopes: string[];
        allowed_models?: string[];
        denied_models?: string[];
        rate_limit_rpm?: number;
        last_used_at: number | null;
        issued_at: string | null;
        expires_at: string | null;
      }>;
    }>('/api/node-links'),
  createNodeToken: (data: {
    name?: string;
    url?: string;
    upstreams?: string[];
    allowed_models?: string[];
    denied_models?: string[];
    label?: string;
    expires?: string;
  }) =>
    apiFetch<{
      name: string;
      token: string;
      enrollment: string;
      url: string;
      prefix: string;
      issued_at: string;
      expires_at: string;
      host_id: string;
    }>('/api/node-links', {
      method: 'POST',
      body: JSON.stringify(data),
    }),
  rotateNodeToken: (
    name: string,
    data?: {
      url?: string;
      upstreams?: string[];
      allowed_models?: string[];
      denied_models?: string[];
      label?: string;
      expires?: string;
    },
  ) =>
    apiFetch<{
      name: string;
      token: string;
      enrollment: string;
      url: string;
      prefix: string;
      issued_at: string;
      expires_at: string;
      host_id: string;
      from: string;
    }>(`/api/node-links/${encodeURIComponent(name)}/rotate`, {
      method: 'POST',
      body: JSON.stringify(data ?? {}),
    }),
  updateNodeToken: (
    name: string,
    data: { upstreams?: string[]; allowed_models?: string[]; denied_models?: string[]; expires?: string },
  ) =>
    apiFetch<{ ok: boolean; link: unknown }>(`/api/node-links/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  deleteNodeToken: (name: string) =>
    apiFetch<{ ok: boolean }>(`/api/node-links/${encodeURIComponent(name)}`, { method: 'DELETE' }),
  getModels: () => apiFetch<any>('/api/models'),
  listModelsForToken: async (token: string) => {
    if (USE_MOCK) {
      const { handleMockRequest } = await mockApi();
      return handleMockRequest<{ data?: Array<{ id: string; owned_by?: string }> }>('/openai/v1/models', {
        method: 'GET',
      });
    }
    const res = await fetch('/openai/v1/models', {
      headers: { Authorization: `Bearer ${token}` },
      credentials: 'omit',
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error || res.statusText));
    }
    return res.json() as Promise<{ data?: Array<{ id: string; owned_by?: string }> }>;
  },
  getModelsRich: (refresh = false) => apiFetch<any>(`/api/models?rich=1${refresh ? '&refresh=1' : ''}`),
  getModelsMesh: (refresh = false) =>
    apiFetch<{
      at: number;
      stale: boolean;
      entries: Array<{
        providerType: string;
        modelId: string;
        backends: Array<{ kind: 'local'; upstream: string } | { kind: 'node'; node: string; upstream: string }>;
        info?: Record<string, unknown>;
      }>;
      nodes: Array<{ name: string; ok: boolean; error?: string; stale: boolean; model_count: number }>;
      upstreams: unknown[];
    }>(`/api/models?mesh=1${refresh ? '&refresh=1' : ''}`),
  getEgress: () => apiFetch<any>('/api/egress'),
  addEgress: (eurl: string) => apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ url: eurl }) }),
  replaceEgress: (from: string, to: string) =>
    apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ replace: { from, to } }) }),
  removeEgress: (eurl: string) => apiFetch<any>(`/api/egress?url=${encodeURIComponent(eurl)}`, { method: 'DELETE' }),
  resetEgress: () => apiFetch<any>('/api/egress', { method: 'POST', body: JSON.stringify({ reset: true }) }),
  probeEgress: (eurl?: string) =>
    apiFetch<any>('/api/egress/probe', {
      method: 'POST',
      body: JSON.stringify(eurl ? { url: eurl } : {}),
    }),
  getUsage: () => apiFetch<any>('/api/usage'),
  getFailover: () => apiFetch<any>('/api/failover'),
  saveFailover: (data: any) => apiFetch<any>('/api/failover', { method: 'POST', body: JSON.stringify(data) }),
  getInspectorTraces: () => apiFetch<any>('/api/inspector'),
  replayInspectorTrace: (id: string) =>
    apiFetch<any>('/api/inspector/replay', { method: 'POST', body: JSON.stringify({ id }) }),
  exportConfig: () => apiFetch<any>('/api/export'),
  getBackupBundles: () =>
    apiFetch<{
      local: boolean;
      bundles: Array<{ name: string; default: boolean; sensitive: boolean; available: boolean; summary: string }>;
    }>('/api/backup'),
  exportBackup: async (bundles: string[], password?: string) => {
    if (USE_MOCK) {
      return { blob: new Blob(['mock backup']), filename: 'ocproxy-backup-mock.zip', encrypted: Boolean(password) };
    }
    const res = await apiRequest('/api/backup/export', {
      method: 'POST',
      body: JSON.stringify({ bundles, password: password || undefined }),
    });
    const disposition = res.headers.get('content-disposition') ?? '';
    return {
      blob: await res.blob(),
      filename: disposition.match(/filename="([^"]+)"/)?.[1] ?? 'ocproxy-backup.zip',
      encrypted: res.headers.get('x-ocproxy-backup-encrypted') === '1',
    };
  },
  importBackup: (body: { data: string; password?: string; only?: string[]; apply: boolean }) =>
    apiFetch<{
      created: string;
      ocproxy: string;
      bundles: string[];
      encrypted: boolean;
      plan: Array<{ name: string; bundle: string; action: 'create' | 'overwrite' | 'unchanged'; size: number }>;
      applied: boolean;
      written?: number;
      unchanged?: number;
      safety?: string | null;
      restart_suggested?: boolean;
    }>('/api/backup/import', { method: 'POST', body: JSON.stringify(body) }),
  importConfig: (config: unknown, options: { replace?: boolean; dryRun?: boolean } = {}) =>
    apiFetch<{ ok: boolean; dry_run: boolean; merged: boolean; changed: string[]; kept: string[]; unknown?: string[] }>(
      '/api/import',
      {
        method: 'POST',
        body: JSON.stringify({ config, replace: options.replace === true, dry_run: options.dryRun === true }),
      },
    ),
  getLogs: (name: string, lines = 300) => apiFetch<any>(`/api/logs?name=${name}&lines=${lines}`),
  controlService: (name: string, action: 'stop' | 'restart' | 'rebind') =>
    apiFetch<any>('/api/service', { method: 'POST', body: JSON.stringify({ name, action }) }),
  getContextBudget: () => apiFetch<ContextBudget>('/api/context'),
  saveContextBudget: (data: Partial<Omit<ContextBudget, 'configured' | 'strategies'>>) =>
    apiFetch<ContextBudget>('/api/context', { method: 'POST', body: JSON.stringify(data) }),
  resetContextBudget: () => apiFetch<ContextBudget>('/api/context', { method: 'DELETE' }),
  saveTokenContext: (name: string, patch: { [K in keyof ContextOverride]?: ContextOverride[K] | null }) =>
    apiFetch<TokenContext>(`/api/context?token=${encodeURIComponent(name)}`, {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  resetTokenContext: (name: string) =>
    apiFetch<TokenContext>(`/api/context?token=${encodeURIComponent(name)}`, { method: 'DELETE' }),
  getPolicies: () => apiFetch<any>('/api/policies'),
  addRule: (patch: RulePatch) =>
    apiFetch<{ ok: true; rule: PolicyRule; position: number }>('/api/rules', {
      method: 'POST',
      body: JSON.stringify(patch),
    }),
  updateRule: (id: string, patch: RulePatch) =>
    apiFetch<{ ok: true; rule: PolicyRule; before: PolicyRule }>(`/api/rules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),
  moveRule: (id: string, to: number) =>
    apiFetch<{ ok: true; from: number; to: number }>(`/api/rules/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ to }),
    }),
  removeRule: (id: string) =>
    apiFetch<{ ok: true; remaining?: number }>(`/api/rules/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  setTokenPolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/tokens/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  setUpstreamPolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/providers/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  setNodePolicy: (name: string, data: Record<string, unknown>) =>
    apiFetch<any>(`/api/policies/nodes/${encodeURIComponent(name)}`, {
      method: 'PATCH',
      body: JSON.stringify(data),
    }),
  getTunnel: () => apiFetch<any>('/api/tunnel'),
  installCloudflared: () => apiFetch<any>('/api/tunnel/install', { method: 'POST', body: JSON.stringify({}) }),
  getTunnelChecks: () =>
    apiFetch<{ checks: Array<{ name: string; ok: boolean; detail: string }> }>('/api/tunnel/checks'),
  controlTunnel: (action: string, extra: Record<string, string | boolean> = {}) =>
    apiFetch<any>('/api/tunnel', { method: 'POST', body: JSON.stringify({ action, ...extra }) }),
  getTailscale: () => apiFetch<any>('/api/tailscale'),
  controlTailscale: (action: string, extra: Record<string, string | boolean> = {}) =>
    apiFetch<any>('/api/tailscale', { method: 'POST', body: JSON.stringify({ action, ...extra }) }),
  setProxyBind: (direction: 'widen' | 'narrow') =>
    apiFetch<any>('/api/tailscale', { method: 'POST', body: JSON.stringify({ action: direction }) }),
  getCors: () => apiFetch<any>('/api/cors'),
  saveCors: (data: { action?: string; origin?: string; origins?: string[] }) =>
    apiFetch<any>('/api/cors', { method: 'POST', body: JSON.stringify(data) }),
  getSettings: () => apiFetch<any>('/api/settings'),
  getStorage: () => apiFetch<any>('/api/storage'),
  sweepStorage: () => apiFetch<any>('/api/storage/sweep', { method: 'POST' }),
  clearStorage: (data: { store: string; older_than?: string; all?: boolean }) =>
    apiFetch<any>('/api/storage/clear', { method: 'POST', body: JSON.stringify(data) }),
  getPairing: () => apiFetch<any>('/api/pair/status'),
  mintPairing: () => apiFetch<any>('/api/pair/mint', { method: 'POST' }),
  setPairToken: (token: string, revokeSessions = false) =>
    apiFetch<any>('/api/pair/token', {
      method: 'POST',
      body: JSON.stringify({ token, revoke_sessions: revokeSessions }),
    }),
  clearPairToken: (revokeSessions = false) =>
    apiFetch<any>('/api/pair/token', { method: 'DELETE', body: JSON.stringify({ revoke_sessions: revokeSessions }) }),
  saveSettings: (data: any) => apiFetch<any>('/api/settings', { method: 'POST', body: JSON.stringify(data) }),
  chatCompletion: (token: string, data: any, opts?: { pinNode?: string }) => {
    if (USE_MOCK) {
      return mockApi().then(({ handleMockRequest }) =>
        handleMockRequest<any>('/openai/v1/chat/completions', { method: 'POST', body: JSON.stringify(data) }),
      );
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    };
    if (opts?.pinNode) headers['x-ocproxy-pin-node'] = opts.pinNode;
    return fetch('/openai/v1/chat/completions', {
      method: 'POST',
      headers,
      credentials: 'omit',
      body: JSON.stringify(data),
    }).then(async (res) => {
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: res.statusText }));
        throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error));
      }
      return res.json();
    });
  },

  /**
   * Streaming variant of `chatCompletion`. Consumes the SSE body itself and
   * invokes `onToken` for every assistant delta so the UI can render tokens
   * as they arrive. Resolves with the full text once the stream closes.
   */
  chatCompletionStream: async (
    token: string,
    data: any,
    onToken?: (delta: string, full: string) => void,
    opts?: { pinNode?: string },
  ): Promise<string> => {
    if (USE_MOCK) {
      return mockApi().then(({ handleMockRequest }) => {
        const res = handleMockRequest<any>('/openai/v1/chat/completions', {
          method: 'POST',
          body: JSON.stringify(data),
        });
        const text = res?.choices?.[0]?.message?.content ?? '';
        onToken?.(text, text);
        return text;
      });
    }
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
      Accept: 'text/event-stream',
    };
    if (opts?.pinNode) headers['x-ocproxy-pin-node'] = opts.pinNode;
    const res = await fetch('/openai/v1/chat/completions', {
      method: 'POST',
      headers,
      credentials: 'omit',
      body: JSON.stringify(data),
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: res.statusText }));
      throw new Error(typeof err.error === 'string' ? err.error : JSON.stringify(err.error));
    }
    const contentType = res.headers.get('content-type') ?? '';
    if (!contentType.includes('text/event-stream') || !res.body) {
      const json = await res.json().catch(() => null);
      const text = json?.choices?.[0]?.message?.content ?? JSON.stringify(json, null, 2);
      onToken?.(text, text);
      return text;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let full = '';

    const handleEvent = (payload: string): void => {
      if (payload === '[DONE]') return;
      try {
        const chunk = JSON.parse(payload);
        // OpenAI-style delta; tolerate Anthropic-style content blocks.
        const delta =
          chunk?.choices?.[0]?.delta?.content ?? chunk?.choices?.[0]?.message?.content ?? chunk?.delta?.text ?? '';
        if (typeof delta === 'string' && delta) {
          full += delta;
          onToken?.(delta, full);
        }
      } catch {
        // Ignore keep-alive or malformed lines.
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let sep = buffer.indexOf('\n');
      while (sep !== -1) {
        const line = buffer.slice(0, sep).replace(/\r$/, '');
        buffer = buffer.slice(sep + 1);
        sep = buffer.indexOf('\n');
        if (line.startsWith('data:')) handleEvent(line.slice(5).trim());
      }
    }
    if (buffer.startsWith('data:')) handleEvent(buffer.slice(5).trim());
    return full;
  },
};
