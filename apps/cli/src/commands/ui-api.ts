import {
  type Config,
  type RuleConfig,
  UpstreamError,
  type UpstreamType,
  VERSION,
  appendAudit,
  createConfigStore,
  createUpstreamAccessor,
  isBuiltinUpstream,
  loadConfig,
  mintToken,
  nodeNameFromEnrollmentUrl,
  nodesFile,
  parseNodeTokenEnrollment,
  readUsage,
  redactConfig,
} from '@ocproxy/core';
import { cloudflaredAvailable, normalizeCorsOrigin, tailscaleIp } from '@ocproxy/core';
import { type TraceRecord, getUpstreamAdapter, readMedia, readTraces } from '@ocproxy/proxy';
import { ControlError } from '../control';
import type { RevokeScope, SessionHook, SessionSurface } from '../dashboard-sessions';
import { launchArgs } from '../launch';
import { fetchMeshCatalog } from '../models-mesh';
import { fetchRichCatalog } from '../models-rich';
import { listNodeTokenClients, mintNodeToken, revokeNodeTokenClient } from '../node-rotate';
import { type ServiceName, isRunning, logFile, readService, rebindSuggested } from '../services';
import {
  ensureTailscaleServe,
  proxyBind,
  removeOcproxyServe,
  tailscaleOff,
  tailscaleOn,
  tailscaleState,
} from '../tailscale-control';
import {
  certPath,
  ensureTunnel,
  saveTunnelConfig,
  stopTunnel,
  tunnelChecks,
  tunnelConfig,
  tunnelState,
} from '../tunnel-control';
import { previewTunnelRoute, replacedTunnelHost, routeTunnelDns, useTunnel } from '../tunnel-hostname';
import type { CliContext } from '../types';
import { resolveUpstreamNames, unknownUpstreamError } from '../upstream-names';
import { handleBackupApi } from './backup-api';
import {
  addEnrolledToken,
  nodeBearerTokens,
  nodeCounts,
  probeNode,
  readNodeStore,
  redactNode,
  writeNodeStore,
} from './nodes';

function advertiseWorkerUrl(ctx: CliContext, req: Request, override?: string): string {
  if (override?.trim()) return override.trim().replace(/\/$/, '');
  const proto = req.headers.get('x-forwarded-proto') || 'http';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (host) return `${proto}://${host}`.replace(/\/$/, '');
  const proxy = readService(ctx, 'proxy');
  const port = proxy?.port ?? 7410;
  return `http://127.0.0.1:${port}`;
}

/**
 * Restart this service on config.host from a detached child, after the
 * current response has gone out (the child stops this process).
 */
function scheduleServiceRestart(ctx: CliContext): void {
  const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
  setTimeout(() => {
    ctx.runtime.process.spawnDetached(ctx.runtime.system.execPath, launchArgs(entry, ['service', 'restart']), {
      cwd: ctx.runtime.system.cwd(),
      logFile: logFile(ctx, 'proxy'),
    });
  }, 500);
}

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export async function handleApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  extra: {
    reloadError?: string | null;
    lastGood?: Config | null;
    sessions?: SessionHook;
    surface?: SessionSurface;
  } = {},
): Promise<Response> {
  if (url.pathname.startsWith('/api/backup')) {
    const handled = await handleBackupApi(ctx, req, url, extra.surface ?? 'unknown');
    if (handled) return handled;
  }
  // Unexposing a surface ends its sessions when asked (or ui.revoke_on_unexpose);
  // otherwise report how many are still valid.
  // Switching tunnels ends the sessions created on the previous tunnel's host.
  const switchedSessions = (host: string | null) =>
    host && extra.sessions ? { revoked: extra.sessions.revokeHost(host), host } : null;
  const unexposeSessions = (scope: RevokeScope, requested: unknown) => {
    const hook = extra.sessions;
    if (!hook) return null;
    const revoke =
      requested === true ||
      (requested === undefined && loadConfig(ctx.configFile, ctx.runtime).ui?.revoke_on_unexpose === true);
    return revoke ? { revoked: hook.revoke(scope), still_valid: 0 } : { revoked: 0, still_valid: hook.count(scope) };
  };
  if (url.pathname === '/api/status') {
    const proxy = readService(ctx, 'proxy');
    const proxyRunning = isRunning(ctx, proxy);
    const tunnel = readService(ctx, 'cloudflared');
    const tunnelRunning = isRunning(ctx, tunnel);
    const tunnelInfo = tunnelRunning ? tunnelState(ctx) : null;
    const tunnelUrl = tunnelInfo?.url ?? null;
    let configuredHost = '127.0.0.1';
    try {
      configuredHost = loadConfig(ctx.configFile, ctx.runtime).host ?? configuredHost;
    } catch {
      /* status still answers on a broken config */
    }
    const services = [
      {
        name: 'proxy' as const,
        running: proxyRunning,
        pid: proxyRunning ? proxy.pid : null,
        port: proxyRunning ? proxy.port : null,
        host: proxyRunning ? proxy.host : null,
        configured_host: configuredHost,
        bind_reason: proxyRunning ? (proxy.bindReason ?? null) : null,
        rebind_suggested: rebindSuggested(proxy, configuredHost, proxyRunning),
      },
      {
        name: 'cloudflared' as const,
        running: tunnelRunning,
        pid: tunnelRunning ? tunnel.pid : null,
        port: tunnelRunning ? tunnel.port : null,
        url: tunnelUrl,
        mode: tunnelInfo?.mode ?? null,
      },
    ];
    return json(200, {
      version: VERSION,
      platform: ctx.runtime.system.platform,
      paths: ctx.paths,
      services,
      tunnel: { running: tunnelRunning, url: tunnelUrl },
      nodes: nodeCounts(readNodeStore(ctx), ctx.runtime.system.now()),
    });
  }

  if (url.pathname === '/api/config') {
    try {
      const body = redactConfig(createConfigStore(ctx.configFile, ctx.runtime).read()) as Record<string, unknown>;
      // The service keeps running on the last good config; this reports the
      // bad edit until the file parses again.
      if (extra.reloadError) body._reload_error = extra.reloadError;
      return json(200, body);
    } catch (e) {
      // A broken edit: keep the dashboard usable by showing the last good
      // config with the error attached, instead of failing the whole page.
      if (extra.lastGood) {
        const body = redactConfig(extra.lastGood) as Record<string, unknown>;
        body._reload_error = String((e as Error).message);
        return json(200, body);
      }
      return json(500, { error: String((e as Error).message) });
    }
  }

  if (url.pathname === '/api/policies' || url.pathname.startsWith('/api/policies/')) {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (url.pathname === '/api/policies' && req.method === 'GET') {
      const cfg = store.read();
      const accessor = createUpstreamAccessor(store, ctx.runtime, 'dashboard');
      const nodes = readNodeStore(ctx).nodes.map((node) => ({
        name: node.name,
        softCap: node.softCap,
        enabled: node.enabled !== false,
        usedToday: node.usedToday,
        label: node.label ?? null,
        url: node.url,
      }));
      return json(200, {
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
        // Accessor list includes builtins (e.g. opencode-free) with type + base URL for pickers.
        upstreams: accessor.list().map((view) => ({
          name: view.name,
          type: view.type,
          base_url: view.baseUrl ?? view.cfg.base_url ?? null,
          rpm: view.cfg.rate_limit?.requests_per_minute ?? null,
          concurrency: view.cfg.concurrency ?? null,
          weight: view.cfg.weight ?? null,
          enabled: view.enabled,
          builtin: view.builtin,
          default: cfg.defaults?.upstream === view.name,
        })),
        nodes,
        tools_mode: cfg.tools_mode ?? 'merge',
      });
    }
    if (url.pathname === '/api/policies' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const match = (body.match ?? {}) as Record<string, unknown>;
      const action = String(body.action ?? 'deny');
      if (!['allow', 'deny', 'limit'].includes(action)) {
        return json(400, { error: 'action must be allow, deny, or limit' });
      }
      const id = typeof body.id === 'string' && body.id ? body.id : `rule_${ctx.runtime.crypto.randomToken(4)}`;
      const rule: RuleConfig = {
        id,
        match: {
          ...(typeof match.client === 'string' && match.client ? { client: match.client } : {}),
          ...(typeof match.model === 'string' && match.model ? { model: match.model } : {}),
        },
        action: action as RuleConfig['action'],
      };
      if (action === 'limit') {
        const limit = (body.limit ?? {}) as Record<string, unknown>;
        const rpm = Number(limit.rpm);
        const max = Number(limit.max_output_tokens);
        rule.limit = {
          ...(Number.isFinite(rpm) && rpm > 0 ? { rpm } : {}),
          ...(Number.isFinite(max) && max > 0 ? { max_output_tokens: max } : {}),
        };
        if (!rule.limit.rpm && !rule.limit.max_output_tokens) {
          return json(400, { error: 'a limit rule needs rpm and/or max_output_tokens' });
        }
      }
      store.update((draft) => {
        if (draft.rules.some((existing) => existing.id === id)) return;
        draft.rules.push(rule);
      });
      return json(200, { ok: true, rule });
    }

    const clientMatch = url.pathname.match(/^\/api\/policies\/clients\/([^/]+)$/);
    if (clientMatch && req.method === 'PATCH') {
      const name = decodeURIComponent(clientMatch[1] as string);
      const cfg = store.read();
      if (!cfg.clients[name]) return json(404, { error: 'client not found' });
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      store.update((draft) => {
        const target = draft.clients[name];
        if (!target) return;
        if (body.rpm !== undefined) {
          const rpm = Number(body.rpm);
          if (Number.isFinite(rpm) && rpm > 0) {
            target.rate_limit = { ...target.rate_limit, requests_per_minute: rpm };
          } else if (body.rpm === null || body.rpm === '') {
            target.rate_limit = undefined;
          }
        }
        if (Array.isArray(body.allowed_models)) {
          target.allowed_models = body.allowed_models.map(String).filter(Boolean);
        }
        if (Array.isArray(body.denied_models)) {
          target.denied_models = body.denied_models.map(String).filter(Boolean);
        }
        if (body.max_body_bytes !== undefined) {
          const maxBody = Number(body.max_body_bytes);
          if (Number.isFinite(maxBody) && maxBody > 0) target.max_body_bytes = maxBody;
          else if (body.max_body_bytes === null || body.max_body_bytes === '') target.max_body_bytes = undefined;
        }
        if (typeof body.expires_at === 'string') {
          target.expires_at = body.expires_at.trim() || 'never';
        }
        if (body.tools_mode === null || body.tools_mode === '') target.tools_mode = undefined;
        else if (body.tools_mode === 'merge' || body.tools_mode === 'template' || body.tools_mode === 'client')
          target.tools_mode = body.tools_mode;
        if (Array.isArray(body.upstreams)) {
          const upstreams = body.upstreams.map(String).filter(Boolean);
          draft.clients[name] = { ...target, upstreams, upstream: upstreams[0] };
        }
      });
      const after = store.read().clients[name];
      return json(200, {
        ok: true,
        client: {
          name,
          rpm: after?.rate_limit?.requests_per_minute ?? null,
          allowed_models: after?.allowed_models ?? [],
          denied_models: after?.denied_models ?? [],
          max_body_bytes: after?.max_body_bytes ?? null,
          tools_mode: after?.tools_mode ?? null,
          expires_at: after?.expires_at ?? 'never',
          upstreams: after?.upstreams ?? (after?.upstream ? [after.upstream] : []),
        },
      });
    }

    const upstreamMatch = url.pathname.match(/^\/api\/policies\/upstreams\/([^/]+)$/);
    if (upstreamMatch && req.method === 'PATCH') {
      const name = decodeURIComponent(upstreamMatch[1] as string);
      const accessor = createUpstreamAccessor(store, ctx.runtime, 'dashboard');
      if (!accessor.get(name)) return json(404, { error: 'upstream not found' });
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      try {
        if (typeof body.enabled === 'boolean') accessor.setEnabled(name, body.enabled);
      } catch (e) {
        if (e instanceof UpstreamError) return json(400, { error: e.message });
        throw e;
      }
      const known = accessor.get(name);
      store.update((draft) => {
        if (!draft.upstreams[name] && known) {
          draft.upstreams[name] = { type: known.type };
        }
        const target = draft.upstreams[name];
        if (!target) return;
        if (body.rpm !== undefined) {
          const rpm = Number(body.rpm);
          if (Number.isFinite(rpm) && rpm > 0) {
            target.rate_limit = { ...target.rate_limit, requests_per_minute: rpm };
          } else if (body.rpm === null || body.rpm === '') {
            target.rate_limit = undefined;
          }
        }
        if (body.concurrency !== undefined) {
          const concurrency = Number(body.concurrency);
          if (Number.isFinite(concurrency) && concurrency > 0) target.concurrency = concurrency;
          else if (body.concurrency === null || body.concurrency === '') target.concurrency = undefined;
        }
        if (body.weight !== undefined) {
          const weight = Number(body.weight);
          if (Number.isFinite(weight) && weight > 0) target.weight = weight;
          else if (body.weight === null || body.weight === '') target.weight = undefined;
        }
      });
      const after = accessor.get(name);
      return json(200, {
        ok: true,
        upstream: {
          name,
          type: after?.type,
          base_url: after?.baseUrl ?? after?.cfg.base_url ?? null,
          rpm: after?.cfg.rate_limit?.requests_per_minute ?? null,
          concurrency: after?.cfg.concurrency ?? null,
          weight: after?.cfg.weight ?? null,
          enabled: after?.enabled !== false,
          builtin: after?.builtin,
        },
      });
    }

    const nodeMatch = url.pathname.match(/^\/api\/policies\/nodes\/([^/]+)$/);
    if (nodeMatch && req.method === 'PATCH') {
      const name = decodeURIComponent(nodeMatch[1] as string);
      const nodeStore = readNodeStore(ctx);
      const node = nodeStore.nodes.find((item) => item.name === name);
      if (!node) return json(404, { error: 'node not found' });
      const body = (await req.json().catch(() => ({}))) as { softCap?: number; enabled?: boolean };
      if (typeof body.softCap === 'number' && Number.isFinite(body.softCap) && body.softCap > 0) {
        node.softCap = body.softCap;
      }
      if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
      writeNodeStore(ctx, nodeStore);
      return json(200, {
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

    if (url.pathname.startsWith('/api/policies/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/policies/'.length));
      if (id.includes('/')) return json(404, { error: 'not found' });
      store.update((draft) => {
        draft.rules = draft.rules.filter((rule) => rule.id !== id);
      });
      return json(200, { ok: true });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/context') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const cfg = store.read().context;
      return json(200, {
        configured: Boolean(cfg),
        enabled: cfg?.enabled ?? false,
        strategy: cfg?.strategy ?? 'passthrough',
        max_tokens: cfg?.max_tokens ?? null,
        reserve_output: cfg?.reserve_output ?? 1024,
        safety_margin: cfg?.safety_margin ?? 256,
        keep_turns: cfg?.keep_turns ?? 3,
        keep_tail: cfg?.keep_tail ?? 8,
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const strategies = ['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle'];
      if (body.strategy !== undefined && !strategies.includes(String(body.strategy))) {
        return json(400, { error: 'strategy must be passthrough, drop-tool-results, trim-oldest, or truncate-middle' });
      }
      const numeric = ['max_tokens', 'reserve_output', 'safety_margin', 'keep_turns', 'keep_tail'] as const;
      for (const key of numeric) {
        if (
          body[key] !== undefined &&
          body[key] !== null &&
          (typeof body[key] !== 'number' || !Number.isFinite(body[key]))
        ) {
          return json(400, { error: `${key} must be a number` });
        }
      }
      store.update((draft) => {
        const cfg = draft.context ?? {
          enabled: true,
          strategy: 'passthrough' as const,
          reserve_output: 1024,
          safety_margin: 256,
          keep_turns: 3,
          keep_tail: 8,
        };
        if (typeof body.enabled === 'boolean') cfg.enabled = body.enabled;
        if (body.strategy !== undefined) cfg.strategy = body.strategy as typeof cfg.strategy;
        if (body.max_tokens === null) cfg.max_tokens = undefined;
        else if (typeof body.max_tokens === 'number') cfg.max_tokens = body.max_tokens;
        for (const key of ['reserve_output', 'safety_margin', 'keep_turns', 'keep_tail'] as const) {
          if (typeof body[key] === 'number') cfg[key] = body[key];
        }
        draft.context = cfg;
      });
      return json(200, { ok: true });
    }
    if (req.method === 'DELETE') {
      store.update((draft) => {
        draft.context = undefined;
      });
      return json(200, { ok: true });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/nodes' || url.pathname.startsWith('/api/nodes/')) {
    const store = readNodeStore(ctx);
    const publicNodes = () => store.nodes.map(redactNode);
    const findByName = (name: string) => store.nodes.find((node) => node.name === name);

    if (url.pathname === '/api/nodes' && req.method === 'GET') {
      return json(200, { nodes: publicNodes() });
    }

    if (url.pathname === '/api/nodes' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        name?: string;
        url?: string;
        token?: string;
        label?: string;
        cap?: number;
      };
      if (!body.name || !body.url) return json(400, { error: 'name and url are required' });
      if (store.nodes.some((node) => node.name === body.name)) return json(409, { error: 'node exists' });
      const created = {
        name: body.name,
        url: body.url,
        label: typeof body.label === 'string' && body.label ? body.label : undefined,
        enabled: true,
        softCap: typeof body.cap === 'number' && Number.isFinite(body.cap) ? body.cap : 150,
        usedToday: 0,
        cooldownUntil: 0,
      };
      if (typeof body.token === 'string' && body.token) {
        addEnrolledToken(created, {
          token: body.token,
          prefix: body.token.slice(0, 12),
          enrolled_at: new Date().toISOString(),
        });
      }
      store.nodes.push(created);
      writeNodeStore(ctx, store);
      return json(200, { nodes: publicNodes() });
    }

    if (url.pathname === '/api/nodes/enroll' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        enrollment?: string;
        cap?: number;
        name?: string;
      };
      const raw =
        typeof body.enrollment === 'string'
          ? body.enrollment
          : typeof (body as { payload?: unknown }).payload === 'object'
            ? JSON.stringify((body as { payload: unknown }).payload)
            : '';
      const parsed = parseNodeTokenEnrollment(raw || JSON.stringify(body));
      if (!parsed) return json(400, { error: 'invalid enrollment JSON' });
      const host_id = parsed.host_id;
      const byHost = host_id ? store.nodes.find((n) => n.host_id === host_id) : undefined;
      const name = (
        typeof body.name === 'string' && body.name.trim() ? body.name.trim() : nodeNameFromEnrollmentUrl(parsed.url)
      ) as string;
      const entry = {
        token: parsed.token,
        prefix: parsed.token.slice(0, 12),
        enrolled_at: new Date().toISOString(),
        expires_at: parsed.expires_at,
      };
      if (byHost) {
        byHost.url = parsed.url;
        if (parsed.label) byHost.label = parsed.label;
        if (typeof body.cap === 'number' && Number.isFinite(body.cap) && body.cap > 0) byHost.softCap = body.cap;
        addEnrolledToken(byHost, entry);
        writeNodeStore(ctx, store);
        return json(200, {
          ok: true,
          updated: true,
          already_exists: true,
          message: `node already exists as '${byHost.name}'`,
          node: redactNode(byHost),
          token_count: nodeBearerTokens(byHost).length,
        });
      }
      const existing = findByName(name);
      if (existing) {
        if (host_id && existing.host_id && existing.host_id !== host_id) {
          return json(409, {
            error: `node '${name}' already exists (different host_id); pick another name`,
          });
        }
        existing.url = parsed.url;
        if (host_id) existing.host_id = host_id;
        if (parsed.label) existing.label = parsed.label;
        if (typeof body.cap === 'number' && Number.isFinite(body.cap) && body.cap > 0) existing.softCap = body.cap;
        addEnrolledToken(existing, entry);
        writeNodeStore(ctx, store);
        return json(200, {
          ok: true,
          updated: true,
          already_exists: true,
          message: `node already exists as '${existing.name}'`,
          node: redactNode(existing),
          token_count: nodeBearerTokens(existing).length,
        });
      }
      const created = {
        name,
        url: parsed.url,
        host_id,
        label: parsed.label,
        enabled: true,
        softCap: typeof body.cap === 'number' && Number.isFinite(body.cap) ? body.cap : 150,
        usedToday: 0,
        cooldownUntil: 0,
      };
      addEnrolledToken(created, entry);
      store.nodes.push(created);
      writeNodeStore(ctx, store);
      return json(200, {
        ok: true,
        created: true,
        node: redactNode(created),
        token_count: 1,
      });
    }

    const nodeActionMatch = url.pathname.match(/^\/api\/nodes\/([^/]+)\/(probe|wake|reset|enable|disable)$/);
    if (nodeActionMatch && req.method === 'POST') {
      const name = decodeURIComponent(nodeActionMatch[1] as string);
      const action = nodeActionMatch[2] as 'probe' | 'wake' | 'reset' | 'enable' | 'disable';
      const node = findByName(name);
      if (!node) return json(404, { error: 'node not found' });
      if (action === 'enable' || action === 'disable') {
        node.enabled = action === 'enable';
        writeNodeStore(ctx, store);
        return json(200, { ok: true, node: redactNode(node) });
      }
      if (action === 'reset') {
        node.usedToday = 0;
        node.cooldownUntil = 0;
        node.lastError = undefined;
        writeNodeStore(ctx, store);
        return json(200, { ok: true, node: redactNode(node), counters: 'reset', cooldown: 'cleared' });
      }
      // probe and wake share the same health check
      await probeNode(ctx, node);
      writeNodeStore(ctx, store);
      return json(200, {
        ok: true,
        action,
        node: redactNode(node),
        reachable: Boolean(node.lastProbe?.ok),
        detail: node.lastProbe?.detail ?? 'failed',
        latency_ms: node.lastProbe ? Math.max(0, ctx.runtime.system.now() - node.lastProbe.at) : null,
      });
    }

    const bulkActionMatch = url.pathname.match(/^\/api\/nodes\/(probe|wake|reset)$/);
    if (bulkActionMatch && req.method === 'POST') {
      const action = bulkActionMatch[1] as 'probe' | 'wake' | 'reset';
      if (store.nodes.length === 0) return json(404, { error: 'no nodes registered' });
      if (action === 'reset') {
        for (const node of store.nodes) {
          node.usedToday = 0;
          node.cooldownUntil = 0;
          node.lastError = undefined;
        }
        writeNodeStore(ctx, store);
        return json(200, { ok: true, reset: store.nodes.length, counters: 'reset', cooldown: 'cleared' });
      }
      for (const node of store.nodes) {
        await probeNode(ctx, node);
      }
      writeNodeStore(ctx, store);
      const probed = store.nodes.map((node) => ({
        name: node.name,
        reachable: Boolean(node.lastProbe?.ok),
        detail: node.lastProbe?.detail ?? 'failed',
        latency_ms: node.lastProbe ? Math.max(0, ctx.runtime.system.now() - node.lastProbe.at) : null,
      }));
      return json(200, { ok: true, action, nodes: probed });
    }

    if (url.pathname.startsWith('/api/nodes/') && req.method === 'PATCH') {
      const name = decodeURIComponent(url.pathname.slice('/api/nodes/'.length));
      if (name.includes('/')) return json(404, { error: 'not found' });
      const node = findByName(name);
      if (!node) return json(404, { error: 'node not found' });
      const body = (await req.json().catch(() => ({}))) as {
        url?: string;
        label?: string | null;
        cap?: number;
        token?: string | null;
        enabled?: boolean;
      };
      if (typeof body.url === 'string' && body.url.trim()) node.url = body.url.trim();
      if (body.label === null || body.label === '') node.label = undefined;
      else if (typeof body.label === 'string') node.label = body.label;
      if (typeof body.cap === 'number' && Number.isFinite(body.cap) && body.cap > 0) node.softCap = body.cap;
      if (body.token === null || body.token === '') node.token = undefined;
      else if (typeof body.token === 'string') node.token = body.token;
      if (typeof body.enabled === 'boolean') node.enabled = body.enabled;
      writeNodeStore(ctx, store);
      return json(200, { ok: true, node: redactNode(node) });
    }

    if (url.pathname.startsWith('/api/nodes/') && req.method === 'DELETE') {
      const name = decodeURIComponent(url.pathname.slice('/api/nodes/'.length));
      if (name.includes('/')) return json(404, { error: 'not found' });
      const next = store.nodes.filter((node) => node.name !== name);
      if (next.length === store.nodes.length) return json(404, { error: 'node not found' });
      writeNodeStore(ctx, { nodes: next });
      return json(200, { nodes: next.map(redactNode) });
    }

    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/models' && url.searchParams.has('mesh')) {
    const store = readNodeStore(ctx);
    const mesh = await fetchMeshCatalog(ctx, store.nodes, url.searchParams.has('refresh'));
    return json(200, {
      at: mesh.at,
      stale: mesh.stale,
      entries: mesh.entries,
      nodes: mesh.nodes.map((n) => ({
        name: n.name,
        ok: n.ok,
        error: n.error,
        at: n.at,
        stale: n.stale,
        model_count: n.models.length,
      })),
      upstreams: mesh.local,
    });
  }
  if (url.pathname === '/api/models' && url.searchParams.has('rich')) {
    const rich = await fetchRichCatalog(ctx, url.searchParams.has('refresh'));
    return json(200, { upstreams: rich });
  }
  if (url.pathname === '/api/models') {
    const dir = ctx.runtime.path.join(ctx.paths.cache, 'models');
    const models: Record<string, string[]> = {};
    if (ctx.runtime.fs.statKind(dir) === 'directory') {
      for (const entry of ctx.runtime.fs.listDir(dir)) {
        if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
        try {
          const parsed = JSON.parse(ctx.runtime.fs.readText(ctx.runtime.path.join(dir, entry.name))) as unknown;
          // Current cache shape is { v, at, ids }; older plain arrays still read.
          const ids = Array.isArray(parsed)
            ? parsed
            : Array.isArray((parsed as { ids?: unknown }).ids)
              ? (parsed as { ids: string[] }).ids
              : [];
          models[entry.name.replace(/\.json$/, '')] = ids as string[];
        } catch {
          /* skip broken cache */
        }
      }
    }
    return json(200, { models });
  }

  if (url.pathname === '/api/usage') {
    return json(200, readUsage(ctx.runtime, ctx.paths, 7 * 86_400_000));
  }

  if (url.pathname === '/api/logs') {
    const name = (url.searchParams.get('name') ?? 'proxy') as ServiceName;
    const lines = Number(url.searchParams.get('lines') ?? 200);
    const file = ctx.runtime.path.join(ctx.paths.logs, `${name}.log`);
    if (ctx.runtime.fs.statKind(file) !== 'file') return json(200, { name, lines: [] });
    const all = ctx.runtime.fs.readText(file).split('\n');
    return json(200, { name, lines: all.slice(-lines) });
  }

  if (url.pathname === '/api/clients' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { name?: string; upstreams?: string[]; expires?: string };
    if (!body.name) return json(400, { error: 'name is required' });
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (store.read().clients[body.name]) return json(409, { error: 'client exists' });
    const requested = Array.isArray(body.upstreams)
      ? body.upstreams.filter((name) => typeof name === 'string')
      : undefined;
    const upstreams = requested && requested.length > 0 ? requested : undefined;
    if (upstreams) {
      const problem = unknownUpstreamError(upstreams, store.read().upstreams);
      if (problem) return json(400, { error: problem });
    }
    const resolved = upstreams ? resolveUpstreamNames(upstreams, store.read().upstreams).kept : undefined;
    const minted = mintToken(ctx.runtime.crypto);
    store.update((draft) => {
      draft.clients[body.name as string] = {
        token_hash: minted.token_hash,
        token_prefix: minted.token_prefix,
        scopes: ['proxy'],
        protocol: 'openai',
        upstreams: resolved,
        upstream: resolved?.[0],
        expires_at: body.expires ?? 'never',
      };
    });
    appendAudit(ctx.runtime, {
      actor: 'dashboard',
      event: 'token.created',
      name: body.name,
      prefix: minted.token_prefix,
    });
    return json(200, { name: body.name, token: minted.token, expires: body.expires ?? 'never' });
  }

  if (url.pathname.startsWith('/api/clients/') && req.method === 'DELETE') {
    const name = decodeURIComponent(url.pathname.slice('/api/clients/'.length));
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (!store.read().clients[name]) return json(200, { ok: true, missing: true });
    store.update((draft) => {
      delete draft.clients[name];
    });
    appendAudit(ctx.runtime, { actor: 'dashboard', event: 'token.removed', name });
    return json(200, { ok: true });
  }

  if (url.pathname.startsWith('/api/clients/') && url.pathname.endsWith('/rotate') && req.method === 'POST') {
    const name = decodeURIComponent(url.pathname.slice('/api/clients/'.length, -'/rotate'.length));
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (!store.read().clients[name]) return json(404, { error: 'client not found' });
    const minted = mintToken(ctx.runtime.crypto);
    store.update((draft) => {
      const client = draft.clients[name];
      if (!client) return;
      client.token_hash = minted.token_hash;
      client.token_prefix = minted.token_prefix;
      client.token = undefined;
    });
    appendAudit(ctx.runtime, { actor: 'dashboard', event: 'token.rotated', name, prefix: minted.token_prefix });
    return json(200, { name, token: minted.token });
  }

  if (url.pathname === '/api/node-links' && req.method === 'GET') {
    return json(200, { links: listNodeTokenClients(ctx) });
  }

  if (url.pathname === '/api/node-links' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      name?: string;
      url?: string;
      upstreams?: string[];
      label?: string;
      expires?: string;
    };
    const name = body.name?.trim() || undefined;
    try {
      const result = mintNodeToken(ctx, {
        name,
        url: advertiseWorkerUrl(ctx, req, body.url),
        upstreams: Array.isArray(body.upstreams) ? body.upstreams.filter((u) => typeof u === 'string') : undefined,
        label: typeof body.label === 'string' ? body.label : undefined,
        expires: typeof body.expires === 'string' ? body.expires : undefined,
        actor: 'dashboard',
      });
      return json(200, {
        name: result.name,
        token: result.token,
        enrollment: result.enrollment,
        url: result.payload.url,
        prefix: result.prefix,
        issued_at: result.issued_at,
        expires_at: result.expires_at,
        host_id: result.host_id,
      });
    } catch (e) {
      const message = String((e as Error).message);
      const status = message.includes('already exists') ? 409 : 400;
      return json(status, { error: message });
    }
  }

  if (url.pathname.startsWith('/api/node-links/') && url.pathname.endsWith('/rotate') && req.method === 'POST') {
    const name = decodeURIComponent(url.pathname.slice('/api/node-links/'.length, -'/rotate'.length));
    const body = (await req.json().catch(() => ({}))) as {
      url?: string;
      upstreams?: string[];
      label?: string;
      expires?: string;
    };
    try {
      // Mint a NEW coexisting token; copy allowlist from `name` (does not replace).
      const result = mintNodeToken(ctx, {
        url: advertiseWorkerUrl(ctx, req, body.url),
        upstreams: Array.isArray(body.upstreams) ? body.upstreams.filter((u) => typeof u === 'string') : undefined,
        label: typeof body.label === 'string' ? body.label : undefined,
        expires: typeof body.expires === 'string' ? body.expires : undefined,
        from: name,
        actor: 'dashboard',
      });
      return json(200, {
        name: result.name,
        token: result.token,
        enrollment: result.enrollment,
        url: result.payload.url,
        prefix: result.prefix,
        issued_at: result.issued_at,
        expires_at: result.expires_at,
        host_id: result.host_id,
        from: name,
      });
    } catch (e) {
      const message = String((e as Error).message);
      const status = message.includes('not found') ? 404 : 400;
      return json(status, { error: message });
    }
  }

  if (url.pathname.startsWith('/api/node-links/') && req.method === 'DELETE') {
    const name = decodeURIComponent(url.pathname.slice('/api/node-links/'.length));
    if (name.includes('/')) return json(404, { error: 'not found' });
    try {
      return json(200, revokeNodeTokenClient(ctx, name));
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
  }

  if (url.pathname === '/api/upstreams' && req.method === 'GET') {
    return json(200, {
      upstreams: createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime, 'dashboard')
        .list()
        .map((view) => ({ ...view, cfg: { ...view.cfg, api_key: undefined, session: undefined } })),
    });
  }

  if (url.pathname === '/api/upstreams' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as {
      name?: string;
      type?: string;
      base_url?: string;
      api_key?: string;
      session?: string;
      requires_session?: boolean;
      headers?: Record<string, string>;
    };
    if (!body.name || !body.type) return json(400, { error: 'name and type are required' });
    try {
      createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime, 'dashboard').create(
        body.name,
        {
          type: body.type as UpstreamType,
          baseUrl: body.base_url,
          apiKey: body.api_key,
          session: body.session,
          requiresSession: body.requires_session,
          headers: body.headers,
        },
      );
    } catch (e) {
      if (e instanceof UpstreamError) return json(409, { error: e.message });
      throw e;
    }
    return json(200, { ok: true });
  }

  if (url.pathname.startsWith('/api/upstreams/') && req.method === 'DELETE') {
    const name = decodeURIComponent(url.pathname.slice('/api/upstreams/'.length));
    try {
      createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime, 'dashboard').remove(name);
    } catch (e) {
      if (e instanceof UpstreamError) {
        return json(name && isBuiltinUpstream(name) ? 409 : 404, { error: e.message });
      }
      throw e;
    }
    return json(200, { ok: true });
  }

  if (url.pathname.startsWith('/api/upstreams/') && url.pathname.endsWith('/default') && req.method === 'POST') {
    const name = decodeURIComponent(url.pathname.slice('/api/upstreams/'.length, -'/default'.length));
    try {
      createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime, 'dashboard').setDefault(name);
    } catch (e) {
      if (e instanceof UpstreamError) return json(400, { error: e.message });
      throw e;
    }
    return json(200, { ok: true });
  }

  if (url.pathname === '/api/expose') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const mode = store.read().expose?.mode ?? 'local';
      const tailscale = await tailscaleIp(ctx.runtime.process);
      const cloudflared = await cloudflaredAvailable(ctx.runtime.process);
      const state = tunnelState(ctx);
      return json(200, {
        mode,
        tailscale,
        cloudflared,
        tunnel: { running: state.running, url: state.running ? state.url : null, mode: state.mode },
      });
    }
    if (req.method === 'POST') {
      return json(200, { ok: true, note: 'reachability is chosen by pair --remote, tunnel, and tailscale' });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/tunnel/checks' && req.method === 'GET') {
    try {
      return json(200, { checks: await tunnelChecks(ctx) });
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
  }

  if (url.pathname === '/api/tunnel') {
    if (req.method === 'GET') {
      let tunnels: Array<{ id: string | null; name: string | null }> = [];
      try {
        const listed = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
        if (listed.exitCode === 0) {
          tunnels = listed.stdout
            .split('\n')
            .map((line) => line.trim())
            .filter(Boolean)
            .slice(1)
            .map((line) => {
              const parts = line.split(/\s+/);
              return { id: parts[0] ?? null, name: parts[1] ?? null };
            });
        }
      } catch {
        tunnels = [];
      }
      const state = tunnelState(ctx);
      return json(200, {
        ...state,
        url: state.running ? state.url : null,
        logged_in: ctx.runtime.fs.statKind(certPath(ctx)) === 'file',
        tunnels,
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        name?: string;
        hostname?: string;
        quick?: boolean;
        force?: boolean;
        revoke_sessions?: boolean;
      };
      try {
        switch (body.action) {
          case 'use':
          case 'set': {
            if (!body.name) return json(400, { error: 'name is required' });
            const selection = await useTunnel(ctx, body.name, body.hostname || undefined);
            return json(200, {
              ok: true,
              cloudflared: selection.config,
              zone: selection.zone,
              sessions: switchedSessions(replacedTunnelHost(selection.previous, selection.config)),
            });
          }
          case 'clear': {
            const previous = tunnelConfig(ctx);
            saveTunnelConfig(ctx, null);
            return json(200, { ok: true, sessions: switchedSessions(replacedTunnelHost(previous, {})) });
          }
          case 'preview':
            return json(200, { ok: true, preview: await previewTunnelRoute(ctx) });
          case 'create': {
            if (!body.name) return json(400, { error: 'name is required' });
            const created = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', body.name], {
              timeoutMs: 20_000,
            });
            if (created.exitCode !== 0) return json(400, { error: created.stderr.trim() || 'create failed' });
            return json(200, { ok: true, detail: created.stdout.trim() });
          }
          case 'dns':
          case 'route': {
            const routed = await routeTunnelDns(ctx, { force: body.force === true });
            return json(200, { ok: true, ...routed });
          }
          case 'start': {
            const started = await ensureTunnel(ctx, { forceQuick: body.quick === true });
            return json(200, { ok: true, ...started });
          }
          case 'rotate': {
            if (tunnelConfig(ctx).tunnel && body.quick !== true) {
              return json(400, { error: 'named tunnels keep their hostname; rotate applies to quick tunnels' });
            }
            const rotated = await ensureTunnel(ctx, { forceQuick: true, rotate: true });
            return json(200, { ok: true, ...rotated });
          }
          case 'stop': {
            const stopped = await stopTunnel(ctx);
            return json(200, { ok: true, stopped, sessions: unexposeSessions('cloudflared', body.revoke_sessions) });
          }
          default:
            return json(400, {
              error: 'action must be use, set, clear, create, preview, route, start, rotate, or stop',
            });
        }
      } catch (e) {
        if (e instanceof ControlError) return json(400, { error: e.message });
        throw e;
      }
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/tailscale') {
    if (req.method === 'GET') {
      const state = await tailscaleState(ctx);
      return json(200, {
        ...state,
        host: state.device,
        serve: state.serve_url,
        serve_handlers: state.serve,
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        keep_tailnet?: boolean;
        rebind?: boolean;
        revoke_sessions?: boolean;
      };
      try {
        switch (body.action) {
          case 'serve':
          case 'serve-start': {
            const proxy = readService(ctx, 'proxy');
            const port =
              (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
            const started = await ensureTailscaleServe(ctx, port);
            if (!started.url) return json(400, { error: started.detail ?? 'serve URL is not ready yet' });
            return json(200, { ok: true, url: started.url });
          }
          case 'serve-stop': {
            const result = await removeOcproxyServe(ctx);
            if (result.error && result.removed.length === 0) return json(400, { error: result.error });
            return json(200, { ok: true, ...result });
          }
          case 'reset': {
            const result = await ctx.runtime.process.run('tailscale', ['serve', 'reset'], { timeoutMs: 8000 });
            if (result.exitCode !== 0) return json(400, { error: result.stderr.trim() || 'serve reset failed' });
            return json(200, { ok: true, scope: 'all' });
          }
          case 'on': {
            const { login_url, state } = await tailscaleOn(ctx);
            return json(200, { ok: true, login_url, serve: state.serve_url });
          }
          case 'off': {
            const result = await tailscaleOff(ctx, { keepTailnet: body.keep_tailnet === true });
            const rebind = result.proxy.rebind_suggested && body.rebind !== false;
            const sessions = unexposeSessions('tailscale', body.revoke_sessions);
            if (rebind) scheduleServiceRestart(ctx);
            return json(200, { ok: true, ...result, rebind: rebind ? 'scheduled' : 'none', sessions });
          }
          case 'rebind': {
            const proxy = proxyBind(ctx);
            if (!proxy.rebind_suggested) return json(400, { error: `proxy is already on ${proxy.configured_host}` });
            scheduleServiceRestart(ctx);
            return json(200, { ok: true, rebind: 'scheduled', host: proxy.configured_host });
          }
          default:
            return json(400, { error: 'action must be serve, serve-stop, reset, on, off, or rebind' });
        }
      } catch (e) {
        if (e instanceof ControlError) return json(400, { error: e.message });
        throw e;
      }
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/cors') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const origins = store.read().cors_origins ?? [];
      return json(200, { origins, policy: origins.length === 0 ? 'any' : 'allow-list' });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        origin?: string;
        origins?: string[];
      };
      try {
        if (body.action === 'reset') {
          store.update((draft) => {
            draft.cors_origins = [];
          });
        } else if (body.action === 'remove') {
          const origin = normalizeCorsOrigin(body.origin ?? '');
          store.update((draft) => {
            draft.cors_origins = (draft.cors_origins ?? []).filter((item) => item !== origin);
          });
        } else if (body.action === 'set' && Array.isArray(body.origins)) {
          const origins = [...new Set(body.origins.map((item) => normalizeCorsOrigin(item)))];
          store.update((draft) => {
            draft.cors_origins = origins;
          });
        } else {
          const origin = normalizeCorsOrigin(body.origin ?? '');
          store.update((draft) => {
            const origins = draft.cors_origins ?? [];
            if (!origins.includes(origin)) origins.push(origin);
            draft.cors_origins = origins;
          });
        }
      } catch (error) {
        return json(400, { error: String((error as Error).message) });
      }
      const origins = store.read().cors_origins ?? [];
      return json(200, { origins, policy: origins.length === 0 ? 'any' : 'allow-list' });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/clients' && req.method === 'GET') {
    const clients = createConfigStore(ctx.configFile, ctx.runtime).read().clients;
    return json(200, {
      clients: Object.entries(clients).map(([name, client]) => ({
        name,
        token_prefix: client.token_prefix ?? null,
      })),
    });
  }

  if (url.pathname === '/api/settings') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const cfg = store.read();
      return json(200, {
        port: cfg.port,
        host: cfg.host,
        metrics: cfg.ui?.metrics === true,
        session_ttl_ms: cfg.ui?.session_ttl_ms ?? null,
        expose_tailscale: cfg.ui?.expose_tailscale !== false,
        expose_cloudflared: cfg.ui?.expose_cloudflared !== false,
        cors_origins: cfg.cors_origins ?? [],
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      if (
        body.port !== undefined &&
        (!Number.isInteger(body.port) || (body.port as number) < 1 || (body.port as number) > 65535)
      ) {
        return json(400, { error: 'port must be an integer between 1 and 65535' });
      }
      if (body.host !== undefined && typeof body.host !== 'string')
        return json(400, { error: 'host must be a string' });
      if (
        body.session_ttl_ms !== undefined &&
        body.session_ttl_ms !== null &&
        typeof body.session_ttl_ms !== 'number'
      ) {
        return json(400, { error: 'session_ttl_ms must be a number or null' });
      }
      store.update((draft) => {
        if (typeof body.port === 'number') draft.port = body.port;
        if (typeof body.host === 'string') draft.host = body.host;
        if (typeof body.metrics === 'boolean') draft.ui = { ...(draft.ui ?? {}), metrics: body.metrics };
        if (typeof body.expose_tailscale === 'boolean') {
          draft.ui = { ...(draft.ui ?? {}), expose_tailscale: body.expose_tailscale };
        }
        if (typeof body.expose_cloudflared === 'boolean') {
          draft.ui = { ...(draft.ui ?? {}), expose_cloudflared: body.expose_cloudflared };
        }
        if (body.session_ttl_ms === null) {
          if (draft.ui) draft.ui.session_ttl_ms = undefined;
        } else if (typeof body.session_ttl_ms === 'number') {
          draft.ui = { ...(draft.ui ?? {}), session_ttl_ms: body.session_ttl_ms };
        }
      });
      return json(200, { ok: true });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/service' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { name?: string; action?: string };
    const name = body.name;
    const action = body.action;
    if (name !== 'proxy') return json(400, { error: 'name must be proxy' });
    if (action !== 'start' && action !== 'stop' && action !== 'restart') {
      return json(400, { error: 'action must be start, stop, or restart' });
    }
    const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
    const exec = ctx.runtime.system.execPath;
    const result = await ctx.runtime.process.run(exec, launchArgs(entry, ['service', action]), {
      timeoutMs: 30_000,
    });
    return json(200, result);
  }

  // Failover configuration (stored in a sidecar file under data dir).
  if (url.pathname === '/api/failover') {
    const failoverFile = ctx.runtime.path.join(ctx.paths.data, 'failover.json');
    if (req.method === 'GET') {
      let data = { enabled: true, max_retries: 3, fallback_chain: [] as any[], circuit_breakers: [] as any[] };
      try {
        if (ctx.runtime.fs.statKind(failoverFile) === 'file') {
          data = JSON.parse(ctx.runtime.fs.readText(failoverFile));
        }
      } catch {}
      return json(200, data);
    }
    if (req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const current = await (async () => {
        try {
          if (ctx.runtime.fs.statKind(failoverFile) === 'file')
            return JSON.parse(ctx.runtime.fs.readText(failoverFile));
        } catch {}
        return { enabled: true, max_retries: 3, fallback_chain: [], circuit_breakers: [] };
      })();
      const merged = { ...(current as any), ...(body as any) };
      try {
        ctx.runtime.fs.writeText(failoverFile, JSON.stringify(merged, null, 2));
      } catch {}
      return json(200, { ok: true });
    }
    return json(405, { error: 'method not allowed' });
  }

  // Request inspector traces: the data plane appends to data/inspector.jsonl.
  if (url.pathname === '/api/inspector') {
    const limit = Number(url.searchParams.get('limit') ?? 200) || 200;
    return json(200, { traces: readTraces(ctx.runtime, limit).reverse() });
  }
  // Replay: re-send the captured body to the recorded upstream with the
  // upstream's own auth (server-side; no client token needed) and return the
  // upstream's response, truncated for display.
  if (url.pathname === '/api/inspector/replay' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { id?: string };
    const trace = readTraces(ctx.runtime, 400).find((t) => t.id === body.id);
    if (!trace) return json(404, { error: `no trace ${body.id}` });
    if (!trace.request_body) return json(400, { error: 'trace has no captured request body' });

    const config = createConfigStore(ctx.configFile, ctx.runtime).read();
    const cfg = config.upstreams[trace.upstream];
    if (!cfg) return json(400, { error: `upstream '${trace.upstream}' no longer configured` });

    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(trace.request_body) as Record<string, unknown>;
    } catch {
      return json(400, { error: 'captured body is truncated or not valid JSON' });
    }

    const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
    const adapterCtx = {
      cfg,
      config,
      protocol: 'openai',
      incomingPath: trace.path ?? '/chat/completions',
      now: ctx.runtime.system.now(),
    };
    let target: URL;
    try {
      target = adapter.buildUrl(adapterCtx);
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
    const headers = new Headers({ 'content-type': 'application/json', accept: 'application/json' });
    adapter.applyAuth(adapterCtx, headers);
    for (const [key, value] of Object.entries(cfg.headers ?? {})) headers.set(key, value);
    if (!headers.has('user-agent')) headers.set('user-agent', 'ocproxy/1.0');

    const startedAt = ctx.runtime.system.now();
    try {
      const res = await ctx.runtime.network.fetch(target, {
        method: 'POST',
        headers,
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(60_000),
      });
      const text = await res.text();
      return json(200, {
        ok: true,
        id: trace.id,
        status: res.status,
        ms: ctx.runtime.system.now() - startedAt,
        url: String(target),
        reply: text.slice(0, 4000),
      });
    } catch (e) {
      return json(200, {
        ok: false,
        id: trace.id,
        status: 0,
        ms: ctx.runtime.system.now() - startedAt,
        url: String(target),
        reply: String((e as Error).message),
      });
    }
  }

  // Egress allowlist: same store the `ocproxy egress` CLI writes.
  // Empty allowlist = direct (config value "direct"); bare "direct" presents as [].
  if (url.pathname === '/api/egress' || url.pathname === '/api/egress/probe') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const PROBE_URL = 'https://opencode.ai/zen/v1/models';
    const rawList = (): string[] =>
      (store.read().egress ?? 'direct')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
    const current = (): string[] => {
      const list = rawList();
      if (list.length === 0 || (list.length === 1 && list[0] === 'direct')) return [];
      return list;
    };
    const save = (list: string[]): void => {
      store.update((draft) => {
        // Align with CLI reset: empty allowlist stores "direct".
        draft.egress = list.length ? list.join(',') : 'direct';
      });
    };

    if (url.pathname === '/api/egress/probe' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { url?: string };
      const allowlist = current();
      const targets = body.url?.trim() ? [body.url.trim()] : allowlist.length > 0 ? allowlist : ['direct'];
      const probed: Array<{
        name: string;
        reachable: boolean;
        status: number | null;
        latency_ms: number;
        error?: string;
      }> = [];
      for (const target of targets) {
        const started = ctx.runtime.system.now();
        try {
          const res =
            target !== 'direct' && ctx.runtime.network.fetchViaProxy
              ? await ctx.runtime.network.fetchViaProxy(PROBE_URL, { signal: AbortSignal.timeout(10_000) }, target)
              : await ctx.runtime.network.fetch(PROBE_URL, { signal: AbortSignal.timeout(10_000) });
          probed.push({
            name: target,
            reachable: res.ok,
            status: res.status,
            latency_ms: ctx.runtime.system.now() - started,
          });
        } catch (e) {
          probed.push({
            name: target,
            reachable: false,
            status: null,
            latency_ms: ctx.runtime.system.now() - started,
            error: String((e as Error).message),
          });
        }
      }
      return json(200, { ok: true, probes: probed });
    }

    if (url.pathname === '/api/egress') {
      if (req.method === 'GET') {
        const list = current();
        return json(200, { egress: list, mode: list.length ? 'allowlist' : 'direct' });
      }
      if (req.method === 'POST') {
        const body = (await req.json().catch(() => ({}))) as {
          url?: string;
          reset?: boolean;
          replace?: { from: string; to: string };
        };
        if (body.reset) {
          save([]);
          return json(200, { ok: true, egress: [], mode: 'direct' });
        }
        if (body.replace?.from && body.replace?.to) {
          const from = body.replace.from.trim();
          const to = body.replace.to.trim();
          if (!from || !to) return json(400, { error: 'replace.from and replace.to required' });
          const list = current();
          const idx = list.indexOf(from);
          if (idx < 0) return json(404, { error: 'url not found' });
          if (to !== from && list.includes(to)) return json(409, { error: 'already present' });
          list[idx] = to;
          save(list);
          return json(200, { ok: true, egress: current(), mode: current().length ? 'allowlist' : 'direct' });
        }
        const added = (body.url ?? '').trim();
        if (!added) return json(400, { error: 'url required' });
        const list = current();
        if (list.includes(added)) return json(409, { error: 'already present' });
        save([...list, added]);
        return json(200, { ok: true, egress: current(), mode: 'allowlist' });
      }
      if (req.method === 'DELETE') {
        const removed = url.searchParams.get('url') ?? '';
        if (!removed) return json(400, { error: 'url query param required' });
        save(current().filter((value) => value !== removed));
        const list = current();
        return json(200, { ok: true, egress: list, mode: list.length ? 'allowlist' : 'direct' });
      }
      return json(405, { error: 'method not allowed' });
    }

    return json(405, { error: 'method not allowed' });
  }

  // Media captures for a trace (images/video/audio/pdf, request or response).
  const mediaMatch = url.pathname.match(/^\/api\/inspector\/media\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/);
  if (mediaMatch && req.method === 'GET') {
    const traceId = mediaMatch[1] as string;
    const fileName = mediaMatch[2] as string;
    const trace: TraceRecord | undefined = readTraces(ctx.runtime, 400).find((t) => t.id === traceId);
    const capture = readMedia(ctx.runtime, traceId, fileName);
    if (!trace || !capture) return json(404, { error: 'media capture not found' });
    const info = trace?.media?.find((m) => m.name === fileName);
    const mime = info?.mime ?? 'application/octet-stream';
    const bytes = capture.bytes;
    return new Response(bytes as unknown as any, {
      headers: {
        'content-type': mime,
        'content-length': String(bytes.length),
        'content-disposition': `inline; filename="${fileName}"`,
        'cache-control': 'private, max-age=3600',
      },
    });
  }

  // Config export / import.
  if (url.pathname === '/api/export' && req.method === 'GET') {
    try {
      const store = createConfigStore(ctx.configFile, ctx.runtime);
      return json(200, redactConfig(store.read()));
    } catch (e) {
      return json(500, { error: String((e as Error).message) });
    }
  }
  if (url.pathname === '/api/import' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { config?: unknown };
    if (!body.config || typeof body.config !== 'object') return json(400, { error: 'config required' });
    try {
      const store = createConfigStore(ctx.configFile, ctx.runtime);
      const current = store.read();
      const incoming = body.config as Config;
      store.update((draft) => {
        Object.assign(draft, incoming);
        if (draft.proxy_token === '***') draft.proxy_token = current.proxy_token;
        if (draft.ui?.token === '***' && current.ui) draft.ui.token = current.ui.token;
        if (draft.identity?.authorization === '***' && current.identity) {
          draft.identity.authorization = current.identity.authorization;
        }
        for (const [name, upstream] of Object.entries(draft.upstreams ?? {})) {
          const previous = current.upstreams[name];
          if (!previous) continue;
          if (upstream.api_key === '***') upstream.api_key = previous.api_key;
          if (upstream.session === '***') upstream.session = previous.session;
        }
        for (const [name, client] of Object.entries(draft.clients ?? {})) {
          const previous = current.clients[name];
          if (previous && client.token === '***') client.token = previous.token;
        }
      });
      return json(200, { ok: true, message: 'Configuration imported successfully' });
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
  }

  return json(404, { error: 'not found' });
}
