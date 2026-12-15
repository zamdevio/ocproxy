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
  nodesFile,
  readUsage,
  redactConfig,
} from '@ocproxy/core';
import { cloudflaredAvailable, normalizeCorsOrigin, tailscaleIp, tailscaleStatus } from '@ocproxy/core';
import { type TraceRecord, getUpstreamAdapter, readMedia, readTraces } from '@ocproxy/proxy';
import { launchArgs } from '../launch';
import { fetchRichCatalog } from '../models-rich';
import {
  type ServiceName,
  isRunning,
  liveTunnelUrl,
  quickTunnelUrl,
  readService,
  rotateQuickTunnelWait,
  startService,
  stopService,
  waitForLiveTunnel,
} from '../services';
import type { CliContext } from '../types';
import { resolveUpstreamNames, unknownUpstreamError } from '../upstream-names';
import { readNodeStore, writeNodeStore } from './nodes';
import { ensureTailscaleServe, tailscaleServeUrl } from './tailscale';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export async function handleApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  extra: { reloadError?: string | null; lastGood?: Config | null } = {},
): Promise<Response> {
  if (url.pathname === '/api/status') {
    const services = (['proxy', 'gateway', 'cloudflared'] as ServiceName[]).map((name) => {
      const record = readService(ctx, name);
      const running = isRunning(ctx, record);
      return { name, running, pid: running ? record.pid : null, port: running ? record.port : null };
    });
    return json(200, {
      version: VERSION,
      platform: ctx.runtime.system.platform,
      paths: ctx.paths,
      services,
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
      return json(200, { rules: store.read().rules });
    }
    if (url.pathname === '/api/policies' && req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
      const match = (body.match ?? {}) as Record<string, unknown>;
      const action = String(body.action ?? 'deny');
      if (!['allow', 'deny', 'limit'].includes(action)) {
        return json(400, { error: 'action must be allow, deny, or limit' });
      }
      const id = typeof body.id === 'string' && body.id ? body.id : `rule-${ctx.runtime.crypto.randomToken(4)}`;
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
    if (url.pathname.startsWith('/api/policies/') && req.method === 'DELETE') {
      const id = decodeURIComponent(url.pathname.slice('/api/policies/'.length));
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

  if (url.pathname === '/api/nodes' && req.method === 'GET') {
    const store = readNodeStore(ctx);
    return json(200, {
      nodes: store.nodes.map((node) => ({
        ...node,
        token: undefined,
        has_token: Boolean(node.token),
      })),
    });
  }

  if (url.pathname === '/api/nodes' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { name?: string; url?: string; token?: string; cap?: number };
    if (!body.name || !body.url) return json(400, { error: 'name and url are required' });
    const store = readNodeStore(ctx);
    if (store.nodes.some((node) => node.name === body.name)) return json(409, { error: 'node exists' });
    store.nodes.push({
      name: body.name,
      url: body.url,
      token: body.token,
      enabled: true,
      softCap: body.cap ?? 150,
      usedToday: 0,
      cooldownUntil: 0,
    });
    writeNodeStore(ctx, store);
    return json(200, {
      nodes: store.nodes.map((node) => ({ ...node, token: undefined, has_token: Boolean(node.token) })),
    });
  }

  if (url.pathname.startsWith('/api/nodes/') && req.method === 'DELETE') {
    const name = decodeURIComponent(url.pathname.slice('/api/nodes/'.length));
    const store = readNodeStore(ctx);
    const next = store.nodes.filter((node) => node.name !== name);
    if (next.length === store.nodes.length) return json(404, { error: 'node not found' });
    writeNodeStore(ctx, { nodes: next });
    return json(200, { nodes: next });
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
      const tunnelRecord = readService(ctx, 'cloudflared');
      return json(200, {
        mode,
        tailscale,
        cloudflared,
        tunnel: { running: isRunning(ctx, tunnelRecord), url: quickTunnelUrl(ctx) },
      });
    }
    if (req.method === 'POST') {
      return json(200, { ok: true, note: 'reachability is chosen by pair --remote, tunnel, and tailscale' });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/tunnel') {
    if (req.method === 'GET') {
      const record = readService(ctx, 'cloudflared');
      const cfg = createConfigStore(ctx.configFile, ctx.runtime).read().cloudflared ?? {};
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
      const running = isRunning(ctx, record);
      return json(200, {
        running,
        url: running ? (liveTunnelUrl(ctx) ?? cfg.hostname ?? null) : null,
        tunnel: cfg.tunnel ?? null,
        hostname: cfg.hostname ?? null,
        id: cfg.id ?? null,
        tunnels,
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as {
        action?: string;
        name?: string;
        hostname?: string;
        id?: string;
      };
      const store = createConfigStore(ctx.configFile, ctx.runtime);
      if (body.action === 'use' || body.action === 'set') {
        if (!body.name) return json(400, { error: 'name is required' });
        store.update((draft) => {
          draft.cloudflared = {
            ...draft.cloudflared,
            tunnel: body.name,
            ...(body.hostname ? { hostname: body.hostname } : {}),
            ...(body.id ? { id: body.id } : {}),
          };
        });
        return json(200, { ok: true, cloudflared: store.read().cloudflared ?? null });
      }
      if (body.action === 'clear') {
        store.update((draft) => {
          draft.cloudflared = undefined;
        });
        return json(200, { ok: true });
      }
      if (body.action === 'create') {
        if (!body.name) return json(400, { error: 'name is required' });
        const created = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', body.name], {
          timeoutMs: 20_000,
        });
        if (created.exitCode !== 0) return json(400, { error: created.stderr.trim() || 'create failed' });
        return json(200, { ok: true, detail: created.stdout.trim() });
      }
      if (body.action === 'dns' || body.action === 'route') {
        const cfg = store.read().cloudflared;
        if (!cfg?.tunnel || !cfg.hostname) return json(400, { error: 'set a tunnel and hostname first' });
        let host = cfg.hostname;
        try {
          host = new URL(cfg.hostname.includes('://') ? cfg.hostname : `https://${cfg.hostname}`).host;
        } catch {
          return json(400, { error: 'hostname is not valid' });
        }
        const routed = await ctx.runtime.process.run('cloudflared', ['tunnel', 'route', 'dns', cfg.tunnel, host], {
          timeoutMs: 20_000,
        });
        if (routed.exitCode !== 0) return json(400, { error: routed.stderr.trim() || 'DNS route failed' });
        return json(200, { ok: true, hostname: host });
      }
      if (body.action === 'rotate') {
        const named = store.read().cloudflared?.tunnel;
        if (isRunning(ctx, readService(ctx, 'cloudflared'))) await stopService(ctx, 'cloudflared');
        if (!named) {
          const proxy = readService(ctx, 'proxy');
          const port =
            (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
          const waited = await rotateQuickTunnelWait(ctx, port);
          return json(200, { ok: true, url: waited.url });
        }
        body.action = 'start';
      }
      if (body.action === 'start' && store.read().cloudflared?.tunnel) {
        const cfg = store.read().cloudflared ?? {};
        const proxy = readService(ctx, 'proxy');
        const port = (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
        let host = cfg.hostname ?? '';
        try {
          host = new URL(host.includes('://') ? host : `https://${host}`).host;
        } catch {
          return json(400, { error: 'hostname missing: set a hostname before starting a named tunnel' });
        }
        if (!host) return json(400, { error: 'hostname missing: set a hostname before starting a named tunnel' });
        const ymlPath = ctx.runtime.path.join(ctx.paths.runtime, 'cloudflared.yml');
        const credentials = cfg.id
          ? ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', `${cfg.id}.json`)
          : null;
        const yml = [
          `tunnel: ${cfg.id ?? cfg.tunnel}`,
          ...(credentials ? [`credentials-file: ${credentials}`] : []),
          'ingress:',
          `  - hostname: ${host}`,
          `    service: http://127.0.0.1:${port}`,
          '  - service: http_status:404',
          '',
        ].join('\n');
        ctx.runtime.fs.mkdirp(ctx.paths.runtime);
        ctx.runtime.fs.writeText(ymlPath, yml);
        await startService(ctx, 'cloudflared', {
          entryArgs: [],
          preferredPort: port,
          host: '127.0.0.1',
          command: { exec: 'cloudflared', args: ['tunnel', '--config', ymlPath, 'run'] },
        });
        return json(200, { ok: true, url: cfg.hostname ?? host });
      }
      if (body.action === 'start') {
        const proxy = readService(ctx, 'proxy');
        const port = (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
        await startService(ctx, 'cloudflared', {
          entryArgs: [],
          preferredPort: port,
          host: '127.0.0.1',
          command: { exec: 'cloudflared', args: ['tunnel', '--url', `http://127.0.0.1:${port}`] },
        });
        const waited = await waitForLiveTunnel(ctx);
        return json(200, { ok: true, url: waited.url || liveTunnelUrl(ctx) });
      }
      if (body.action === 'stop') {
        await stopService(ctx, 'cloudflared');
        return json(200, { ok: true });
      }
      return json(400, { error: 'action must be start or stop' });
    }
    return json(405, { error: 'method not allowed' });
  }

  if (url.pathname === '/api/tailscale') {
    if (req.method === 'GET') {
      const raw = await tailscaleStatus(ctx.runtime.process);
      let status: Record<string, unknown> | null = null;
      try {
        status = raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
      } catch {
        status = null;
      }
      const self = (status?.Self ?? {}) as { HostName?: string; TailscaleIPs?: string[]; DNSName?: string };
      return json(200, {
        installed: Boolean(raw),
        state: status?.BackendState ?? null,
        ip: await tailscaleIp(ctx.runtime.process),
        host: self.HostName ?? null,
        dns: self.DNSName ?? null,
        serve: await tailscaleServeUrl(ctx.runtime.process),
      });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { action?: string };
      if (body.action === 'serve' || body.action === 'serve-start') {
        const proxy = readService(ctx, 'proxy');
        const port = (isRunning(ctx, proxy) ? proxy?.port : undefined) ?? loadConfig(ctx.configFile, ctx.runtime).port;
        const started = await ensureTailscaleServe(ctx, port);
        if (!started.url) return json(400, { error: started.detail ?? 'serve URL is not ready yet' });
        return json(200, { ok: true, url: started.url });
      }
      if (body.action === 'serve-stop' || body.action === 'reset') {
        const result = await ctx.runtime.process.run('tailscale', ['serve', 'reset'], { timeoutMs: 8000 });
        if (result.exitCode !== 0) return json(400, { error: result.stderr.trim() || 'serve stop failed' });
        return json(200, { ok: true });
      }
      if (body.action === 'on' || body.action === 'off') {
        const result = await ctx.runtime.process.run('tailscale', [body.action === 'on' ? 'up' : 'down'], {
          timeoutMs: 15_000,
        });
        if (result.exitCode !== 0)
          return json(400, { error: result.stderr.trim() || `tailscale ${body.action} failed` });
        return json(200, { ok: true });
      }
      return json(400, { error: 'action must be serve, serve-stop, reset, on, or off' });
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
    if (name !== 'proxy' && name !== 'gateway') return json(400, { error: 'name must be proxy or gateway' });
    if (action !== 'start' && action !== 'stop' && action !== 'restart') {
      return json(400, { error: 'action must be start, stop, or restart' });
    }
    const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
    const exec = ctx.runtime.system.execPath;
    if (action === 'restart' && name === 'gateway') {
      await ctx.runtime.process.run(exec, launchArgs(entry, ['gateway', 'stop']), { timeoutMs: 30_000 });
      const result = await ctx.runtime.process.run(exec, launchArgs(entry, ['gateway', 'start']), {
        timeoutMs: 30_000,
      });
      return json(200, result);
    }
    const args = name === 'proxy' ? ['service', action] : ['gateway', action];
    const result = await ctx.runtime.process.run(exec, launchArgs(entry, args), { timeoutMs: 30_000 });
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
  if (url.pathname === '/api/egress') {
    const store = createConfigStore(ctx.configFile, ctx.runtime);
    const current = (): string[] =>
      (store.read().egress ?? 'direct')
        .split(',')
        .map((value) => value.trim())
        .filter(Boolean);
    const save = (list: string[]): void => {
      store.update((draft) => {
        draft.egress = list.length ? list.join(',') : 'direct';
      });
    };
    if (req.method === 'GET') {
      return json(200, { egress: current(), mode: current().length ? 'allowlist' : 'direct' });
    }
    if (req.method === 'POST') {
      const body = (await req.json().catch(() => ({}))) as { url?: string; reset?: boolean };
      if (body.reset) {
        save([]);
        return json(200, { ok: true, egress: [] });
      }
      const added = (body.url ?? '').trim();
      if (!added) return json(400, { error: 'url required' });
      const list = current();
      if (list.includes(added)) return json(409, { error: 'already present' });
      save([...list, added]);
      return json(200, { ok: true, egress: current() });
    }
    if (req.method === 'DELETE') {
      const removed = url.searchParams.get('url') ?? '';
      if (!removed) return json(400, { error: 'url query param required' });
      save(current().filter((value) => value !== removed));
      return json(200, { ok: true, egress: current() });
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
