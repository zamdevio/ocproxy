import { type AccessCapability, createConfigStore, createUpstreamAccessor, loadConfig } from '@ocproxy/core';
import type { SessionSurface } from '../auth/sessions';
import { readNodes, updateNode } from '../control/nodes';
import { stopServiceQuiet } from '../service/services';
import type { CliContext } from '../types';
import { requireCapability } from './access';
import { canonicalApiUrl } from './aliases';
import { handleBackupApi } from './backup';
import { handleConfigApi } from './config';
import { handleContextApi } from './context';
import { handleDataApi } from './data';
import { handleEgressApi } from './egress';
import { type ApiHooks, controlErrorResponse, scheduleServiceRestart } from './hooks';
import { handleNodeLinksApi } from './node-links';
import { handleNodesApi } from './nodes';
import { handleProviderIconApi } from './provider-icons';
import { handleRulesApi } from './rules';
import { handleStorageApi } from './storage';
import { handleTailscaleApi } from './tailscale';
import { handleTokensApi } from './tokens';
import { handleTunnelApi } from './tunnel';
import { handleUpstreamsApi } from './upstreams';

/** Capability required for a mutating dashboard API path, if any. */
function capabilityForPath(path: string): AccessCapability | null {
  if (path.startsWith('/api/tokens') || path.startsWith('/api/policies/tokens/') || path === '/api/playground/token') {
    return 'manage-tokens';
  }
  if (
    path.startsWith('/api/providers') ||
    path.startsWith('/api/upstreams') ||
    path.startsWith('/api/policies/providers/') ||
    path.startsWith('/api/policies/upstreams/')
  ) {
    return 'manage-upstreams';
  }
  if (path.startsWith('/api/tunnel') || path.startsWith('/api/tailscale') || path === '/api/service') {
    return 'manage-exposure';
  }
  if (
    path === '/api/rules' ||
    path.startsWith('/api/policies') ||
    path === '/api/context' ||
    path.startsWith('/api/nodes') ||
    path.startsWith('/api/node-links') ||
    path.startsWith('/api/egress') ||
    path === '/api/failover' ||
    path.startsWith('/api/sessions')
  ) {
    return 'manage-settings';
  }
  if (
    path.startsWith('/api/backup') ||
    path.startsWith('/api/storage') ||
    path.startsWith('/api/inspector') ||
    path === '/api/logs'
  ) {
    return 'manage-data';
  }
  return null;
}

async function run(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    const mapped = controlErrorResponse(e);
    if (mapped) return mapped;
    throw e;
  }
}

/**
 * Dispatcher for the dashboard API. Every prefix is owned by a module that
 * shares its control layer with the CLI; no write logic lives here.
 */
export async function handleApi(
  ctx: CliContext,
  req: Request,
  requestUrl: URL,
  hooks: ApiHooks = {},
): Promise<Response> {
  const url = canonicalApiUrl(requestUrl);
  const path = url.pathname;
  if (req.method !== 'GET') {
    const capability = capabilityForPath(path);
    if (capability) {
      const denied = requireCapability(req, loadConfig(ctx.configFile, ctx.runtime), capability);
      if (denied) return denied;
    }
  }
  const dispatch = async (): Promise<Response> => {
    const data = await handleDataApi(ctx, req, url, {
      reloadError: hooks.reloadError,
      lastGood: hooks.lastGood as never,
      runService: async (action) => {
        if (action === 'stop') {
          setTimeout(() => {
            void stopServiceQuiet(ctx, 'proxy');
          }, 500);
          return { ok: true, action: 'stop' };
        }
        if (action === 'restart') {
          scheduleServiceRestart(ctx);
          return { ok: true, action: 'restart' };
        }
        if (action === 'rebind') {
          // `service restart` re-reads config and binds config.host — exactly
          // what moving off a legacy wide bind needs.
          scheduleServiceRestart(ctx);
          return { ok: true, action: 'rebind' };
        }
        return { ok: false, error: 'action must be stop, restart, or rebind' };
      },
    });
    if (data) return data;

    const config = await handleConfigApi(ctx, req, url, hooks);
    if (config) return config;

    const providerIcon = await handleProviderIconApi(ctx, req, url);
    if (providerIcon) return providerIcon;

    if (path.startsWith('/api/backup')) {
      const handled = await handleBackupApi(ctx, req, url, (hooks.surface ?? 'unknown') as SessionSurface);
      if (handled) return handled;
    }
    if (
      path.startsWith('/api/tokens') ||
      path.startsWith('/api/policies/tokens/') ||
      path === '/api/audit' ||
      path === '/api/playground/token'
    ) {
      const handled = await handleTokensApi(ctx, req, url);
      if (handled) return handled;
    }
    if (
      path.startsWith('/api/providers') ||
      path.startsWith('/api/upstreams') ||
      path.startsWith('/api/policies/providers/') ||
      path.startsWith('/api/policies/upstreams/')
    ) {
      const handled = await handleUpstreamsApi(ctx, req, url);
      if (handled) return handled;
    }
    if (path.startsWith('/api/rules') || path.startsWith('/api/policies')) {
      const handled = await handleRulesApi(ctx, req, url);
      if (handled) return handled;
    }
    if (path === '/api/context') {
      const handled = await handleContextApi(ctx, req, url);
      if (handled) return handled;
    }
    if (path === '/api/nodes' || path.startsWith('/api/nodes/')) {
      const handled = await handleNodesApi(ctx, req, url);
      if (handled) return handled;
    }
    if (path === '/api/egress' || path === '/api/egress/probe') {
      const handled = await handleEgressApi(ctx, req, url);
      if (handled) return handled;
    }
    if (path === '/api/storage' || path === '/api/storage/sweep' || path === '/api/storage/clear') {
      const handled = await handleStorageApi(ctx, req, url);
      if (handled) return handled;
    }

    if (path === '/api/node-links' || path.startsWith('/api/node-links/')) {
      const handled = await handleNodeLinksApi(ctx, req, url);
      if (handled) return handled;
    }

    const tunnel = await handleTunnelApi(ctx, req, url, hooks);
    if (tunnel) return tunnel;

    const tailscale = await handleTailscaleApi(ctx, req, url, hooks);
    if (tailscale) return tailscale;

    return handlePolicies(ctx, req, url);
  };
  return run(dispatch);
}

/** Legacy aggregate `/api/policies` view and `/api/policies/nodes/:name` patch. */
async function handlePolicies(ctx: CliContext, req: Request, url: URL): Promise<Response> {
  const path = url.pathname;
  if (path === '/api/policies' && req.method === 'GET') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const cfg = store.read();
    const accessor = createUpstreamAccessor(store, ctx.runtime, 'dashboard');
    const nodes = readNodes(ctx).map((node) => ({
      name: node.name,
      softCap: node.softCap,
      enabled: node.enabled !== false,
      usedToday: node.usedToday,
      label: node.label ?? null,
      url: node.url,
    }));
    return jsonResponse(200, {
      rules: cfg.rules,
      clients: Object.entries(cfg.clients).map(([name, client]) => ({
        name,
        rpm: client.rate_limit?.requests_per_minute ?? null,
        allowed_models: client.allowed_models ?? [],
        denied_models: client.denied_models ?? [],
        max_body_bytes: client.max_body_bytes ?? null,
        tools_mode: client.tools_mode ?? null,
        expires_at: client.expires_at ?? 'never',
        upstreams: client.upstreams ?? (client.upstream ? [client.upstream] : []),
        scopes: client.scopes ?? ['proxy'],
        protocol: client.protocol ?? 'openai',
      })),
      upstreams: accessor.list().map((view) => ({
        name: view.name,
        type: view.type,
        base_url: view.baseUrl ?? view.cfg.base_url ?? null,
        rpm: view.cfg.rate_limit?.requests_per_minute ?? null,
        concurrency: view.cfg.concurrency ?? null,
        enabled: view.enabled,
        builtin: view.builtin,
        default: cfg.defaults?.upstream === view.name,
      })),
      nodes,
      tools_mode: cfg.tools_mode ?? 'merge',
    });
  }
  const nodeMatch = path.match(/^\/api\/policies\/nodes\/([^/]+)$/);
  if (nodeMatch && req.method === 'PATCH') {
    const name = decodeURIComponent(nodeMatch[1] as string);
    const body = (await req.json().catch(() => ({}))) as { softCap?: number; enabled?: boolean };
    const node = updateNode(ctx, name, { cap: body.softCap, enabled: body.enabled }, 'dashboard');
    return jsonResponse(200, {
      ok: true,
      node: {
        name: node.name,
        softCap: node.softCap,
        enabled: node.enabled !== false,
        usedToday: node.usedToday,
        label: node.label ?? null,
      },
    });
  }
  if (path === '/api/policies' || nodeMatch) return jsonResponse(405, { error: 'method not allowed' });
  return jsonResponse(404, { error: 'not found' });
}

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}
