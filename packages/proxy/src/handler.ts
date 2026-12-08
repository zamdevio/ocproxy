import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { type Config, loadConfig } from '@ocproxy/core';

const MAX_BODY_BYTES = 32 * 1024 * 1024;
const UPSTREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const HOP_BY_HOP = new Set([
  'connection',
  'proxy-connection',
  'keep-alive',
  'transfer-encoding',
  'upgrade',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'host',
]);

const DEFAULT_BASE_URL: Record<string, string> = {
  'opencode-go': 'https://opencode.ai/inference/go',
  'opencode-console': 'https://opencode.ai/inference',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};

const RATE_WINDOWS = new Map<string, number[]>();
const UPSTREAM_INFLIGHT = new Map<string, number>();
let requestSeq = 0;
const nextRequestId = () => `req_${Date.now().toString(36)}_${(++requestSeq).toString(36)}`;

function sendJson(res: http.ServerResponse, status: number, obj: unknown): void {
  const body = JSON.stringify(obj);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) });
  res.end(body);
}

function rateAllowed(key: string, limit?: number): { ok: boolean; retryAfter: number } {
  if (!limit || limit <= 0) return { ok: true, retryAfter: 0 };
  const now = Date.now();
  const arr = RATE_WINDOWS.get(key) || [];
  while (arr.length && now - (arr[0] as number) > 60_000) arr.shift();
  if (arr.length >= limit) {
    RATE_WINDOWS.set(key, arr);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((60_000 - (now - (arr[0] as number))) / 1000)) };
  }
  arr.push(now);
  RATE_WINDOWS.set(key, arr);
  return { ok: true, retryAfter: 0 };
}

function normalizeMessages(messages: any[]): { messages: any[]; changes: string[] } {
  const changes: string[] = [];
  if (!Array.isArray(messages)) return { messages, changes };
  const out = messages.map((m, i) => {
    if (!m || typeof m !== 'object') return m;
    const role = m.role;
    let content = m.content;
    let changed = false;
    if (content === '' || (content == null && role !== 'assistant')) {
      content = role === 'assistant' ? null : ' ';
      changed = true;
      changes.push(`messages[${i}] (${role}): normalized empty content`);
    } else if (Array.isArray(content)) {
      const parts = content.filter((p: any) => {
        if (p == null) return false;
        if (typeof p === 'object' && p.type === 'text' && (p.text === '' || p.text == null)) return false;
        return true;
      });
      if (parts.length === 0) {
        content = role === 'assistant' ? null : ' ';
        changed = true;
        changes.push(`messages[${i}] (${role}): empty content array normalized`);
      } else if (parts.length !== content.length) {
        content = parts;
        changed = true;
        changes.push(`messages[${i}] (${role}): removed empty text parts`);
      }
    }
    return changed ? { ...m, content } : m;
  });
  return { messages: out, changes };
}

function findClient(config: Config, token: string): any | null {
  for (const [name, client] of Object.entries(config.clients || {})) {
    if (client && client.token === token) return { name, ...client };
  }
  return null;
}

function stripUpstreamAlias(name: string, value?: string): string | undefined {
  if (!value || typeof value !== 'string') return value;
  for (const prefix of [`${name}-`, `${name}/`]) {
    if (value.startsWith(prefix) && value.length > prefix.length) return value.slice(prefix.length);
  }
  return value;
}

async function loadModelIds(name: string, cfg: any, cacheDir: string): Promise<string[]> {
  const type = cfg.type || 'openai-compatible';
  const base = cfg.base_url || (DEFAULT_BASE_URL[type] ?? '');
  const key = cfg.api_key || '';
  const cacheFile = path.join(cacheDir, `${name}.json`);
  try {
    const stat = fs.statSync(cacheFile);
    if (Date.now() - stat.mtimeMs < 6 * 60 * 60 * 1000) {
      const cached = JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
      if (Array.isArray(cached)) return cached;
    }
  } catch {
    /* no cache */
  }
  try {
    const endpoint =
      type === 'opencode-go' || type === 'opencode-console'
        ? `${String(base).replace(/\/+$/, '')}/v1/models`
        : `${String(base).replace(/\/+$/, '')}/models`;
    const headers: Record<string, string> = { 'user-agent': 'ocproxy-model-discovery/1.0', accept: 'application/json' };
    if (type === 'anthropic') {
      headers['x-api-key'] = key;
      headers['anthropic-version'] = '2023-06-01';
    } else if (type === 'google') {
      headers['x-goog-api-key'] = key;
    } else {
      headers.authorization = `Bearer ${key}`;
    }
    const res = await fetch(endpoint, { headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data: any = await res.json();
    const ids = (data.data || []).map((m: any) => m.id).filter(Boolean);
    fs.mkdirSync(cacheDir, { recursive: true });
    fs.writeFileSync(cacheFile, JSON.stringify(ids));
    return ids;
  } catch {
    return [];
  }
}

async function resolveUpstream(client: any, config: Config, model: string): Promise<any> {
  const names = client.upstreams
    ? Array.isArray(client.upstreams)
      ? client.upstreams
      : [client.upstreams]
    : client.upstream
      ? [client.upstream]
      : [];
  if (names.length === 0) return null;
  const known: Record<string, any> = {};
  for (const name of names) known[name] = config.upstreams?.[name];

  if (model && typeof model === 'string' && model.includes(':')) {
    const parts = model.split(':');
    const prefix = parts[0];
    if (prefix && known[prefix]) {
      return { name: prefix, cfg: known[prefix], model: stripUpstreamAlias(prefix, parts.slice(1).join(':')) };
    }
  }
  if (names.length === 1 || !model) {
    const name = names[0] as string;
    return { name, cfg: known[name], model: stripUpstreamAlias(name, model) };
  }
  if (model && typeof model === 'string') {
    const cacheDir = path.join(process.cwd(), 'data', 'cache', 'models');
    for (const name of names) {
      const cfg = known[name];
      if (!cfg) continue;
      const ids = await loadModelIds(name, cfg, cacheDir);
      const candidate = stripUpstreamAlias(name, model);
      if (ids.includes(model)) return { name, cfg, model };
      if (candidate && candidate !== model && ids.includes(candidate)) return { name, cfg, model: candidate };
    }
  }
  return { name: null, cfg: null, model, names };
}

function upstreamUrlFor(type: string, protocol: string, base: string, incoming: string): URL {
  const root = String(base || (DEFAULT_BASE_URL[type] ?? '')).replace(/\/+$/, '');
  let pathPart = incoming;
  if (type !== 'opencode-go' && type !== 'opencode-console') {
    const prefix = ({ openai: '/openai', anthropic: '/anthropic', google: '/google' } as any)[protocol];
    if (prefix && pathPart.startsWith(`${prefix}/`)) pathPart = pathPart.slice(prefix.length);
    if (root.endsWith('/v1') && pathPart.startsWith('/v1/')) pathPart = pathPart.slice(3);
  }
  return new URL(root + pathPart);
}

function applyUpstreamAuth(type: string, key: string, headers: Record<string, string>): Record<string, string> {
  if (type === 'anthropic') {
    const { authorization: _drop, ...rest } = headers;
    return { ...rest, 'x-api-key': key, 'anthropic-version': '2023-06-01' };
  }
  if (type === 'google') {
    const { authorization: _drop, ...rest } = headers;
    return { ...rest, 'x-goog-api-key': key };
  }
  return { ...headers, authorization: `Bearer ${key}` };
}

export async function handleRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  configPath: string,
): Promise<void> {
  const id = nextRequestId();
  const config = loadConfig(configPath) as Config;

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  const hop = String(req.headers['x-ocproxy-hop'] || '');
  const hopIds = hop
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  // instance id is per-process; keep it on globalThis
  const shared = globalThis as { __ocproxy_instance_id?: string };
  if (!shared.__ocproxy_instance_id) {
    shared.__ocproxy_instance_id = `ins_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  }
  const instanceId = shared.__ocproxy_instance_id;
  if (hopIds.includes(instanceId)) {
    sendJson(res, 508, { error: 'Loop detected' });
    return;
  }

  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  const client = m ? findClient(config, m[1] as string) : null;
  if (!client) {
    sendJson(res, 401, { error: 'Invalid or missing token' });
    return;
  }

  const clientRpm = client.rate_limit?.requests_per_minute;
  const clientRate = rateAllowed(`client:${client.name}`, clientRpm);
  if (!clientRate.ok) {
    res.setHeader('Retry-After', String(clientRate.retryAfter));
    sendJson(res, 429, {
      error: 'Rate limit exceeded',
      scope: `client:${client.name}`,
      retry_after: clientRate.retryAfter,
    });
    return;
  }

  const maxBody = client.max_body_bytes || MAX_BODY_BYTES;
  const chunks: Buffer[] = [];
  let bodySize = 0;
  let tooLarge = false;
  let proxyReq: http.ClientRequest | null = null;

  await new Promise<void>((resolve) => {
    req.on('data', (chunk: Buffer) => {
      if (tooLarge) return;
      bodySize += chunk.length;
      if (bodySize > maxBody) {
        tooLarge = true;
        sendJson(res, 413, { error: 'Request body too large' });
        req.resume();
        resolve();
        return;
      }
      chunks.push(chunk);
    });
    req.on('aborted', () => {
      if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
      resolve();
    });
    req.on('error', () => {
      if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
      resolve();
    });
    req.on('end', () => resolve());
  });

  if (tooLarge || res.headersSent) return;

  try {
    let body = Buffer.concat(chunks);
    const contentType = String(req.headers['content-type'] || '');
    let json: any = null;
    let requestedModel = '';
    if (body.length > 0 && contentType.includes('json')) {
      try {
        json = JSON.parse(body.toString('utf8'));
        requestedModel = json && typeof json.model === 'string' ? json.model : '';
      } catch {
        /* forward as-is */
      }
    }

    const bareModel = requestedModel.includes(':') ? requestedModel.split(':').slice(1).join(':') : requestedModel;
    const denied = client.denied_models || [];
    const allowed = client.allowed_models || [];
    if (bareModel && (denied.includes(bareModel) || (allowed.length && !allowed.includes(bareModel)))) {
      sendJson(res, 403, { error: 'Model not allowed for this client', model: bareModel });
      return;
    }

    const resolved = await resolveUpstream(client, config, requestedModel);
    if (!resolved || !resolved.cfg) {
      const names = resolved?.names || [];
      sendJson(res, 400, {
        error: 'Model not found in any configured upstream',
        model: requestedModel,
        upstreams: names,
        hint: 'Use <upstream>:<model> to force an upstream',
      });
      return;
    }

    const upstreamName = resolved.name;
    const upstreamCfg = resolved.cfg;
    const resolvedModel = resolved.model || requestedModel;
    if (json && requestedModel && requestedModel !== resolvedModel) {
      json.model = resolvedModel;
      body = Buffer.from(JSON.stringify(json));
    }

    const upstreamType = upstreamCfg.type || 'openai-compatible';
    const protocol = client.protocol || config.defaults?.protocol || 'openai';
    const baseUrl = upstreamCfg.base_url || DEFAULT_BASE_URL[upstreamType];
    if (!baseUrl) {
      sendJson(res, 500, { error: 'Upstream has no base URL' });
      return;
    }

    // self-url check
    try {
      const origin = new URL(baseUrl).origin;
      const selfOrigins = new Set([`http://127.0.0.1:${process.env.PORT || config.port || 8788}`]);
      if (selfOrigins.has(origin)) {
        sendJson(res, 508, { error: 'Loop detected: upstream is this proxy' });
        return;
      }
    } catch {
      /* ignore */
    }

    const upstreamKey = upstreamCfg.api_key;
    if (!upstreamKey) {
      sendJson(res, 500, { error: 'Upstream has no API key' });
      return;
    }

    const upstreamRpm = upstreamCfg.rate_limit?.requests_per_minute;
    const upstreamRate = rateAllowed(`upstream:${upstreamName}`, upstreamRpm);
    if (!upstreamRate.ok) {
      res.setHeader('Retry-After', String(upstreamRate.retryAfter));
      sendJson(res, 429, {
        error: 'Rate limit exceeded',
        scope: `upstream:${upstreamName}`,
        retry_after: upstreamRate.retryAfter,
      });
      return;
    }
    const concurrency = upstreamCfg.concurrency;
    const inFlight = UPSTREAM_INFLIGHT.get(upstreamName) || 0;
    if (concurrency && inFlight >= concurrency) {
      res.setHeader('Retry-After', '1');
      sendJson(res, 429, { error: 'Rate limit exceeded', scope: `upstream:${upstreamName}`, retry_after: 1 });
      return;
    }
    if (concurrency) UPSTREAM_INFLIGHT.set(upstreamName, inFlight + 1);
    let released = false;
    const release = () => {
      if (released || !concurrency) return;
      released = true;
      UPSTREAM_INFLIGHT.set(upstreamName, Math.max(0, (UPSTREAM_INFLIGHT.get(upstreamName) || 1) - 1));
    };

    if (json && Array.isArray(json.messages)) {
      const result = normalizeMessages(json.messages);
      json.messages = result.messages;
      body = Buffer.from(JSON.stringify(json));
    }

    const upstreamUrl = upstreamUrlFor(upstreamType, protocol, baseUrl, req.url || '/');
    const incoming: Record<string, string> = {};
    for (const [k, v] of Object.entries(req.headers)) {
      if (v === undefined) continue;
      if (HOP_BY_HOP.has(k.toLowerCase())) continue;
      incoming[k] = Array.isArray(v) ? v.join(', ') : v;
    }
    incoming.host = upstreamUrl.host;
    incoming['content-length'] = String(body.length);
    const headers = applyUpstreamAuth(upstreamType, upstreamKey, incoming);
    if (upstreamCfg.requires_session && upstreamCfg.session) headers['x-opencode-session'] = upstreamCfg.session;
    headers['user-agent'] = headers['user-agent'] || 'ocproxy/1.0';
    headers['x-ocproxy-hop'] = [...hopIds, instanceId].join(',');

    proxyReq = http.request(upstreamUrl, { method: req.method, headers }, (proxyRes) => {
      res.writeHead(proxyRes.statusCode || 502, proxyRes.headers);
      proxyRes.on('end', release);
      proxyRes.on('close', release);
      proxyRes.pipe(res);
    });
    proxyReq.on('timeout', () => {
      proxyReq?.destroy(new Error('Upstream idle timeout'));
    });
    proxyReq.setTimeout(UPSTREAM_IDLE_TIMEOUT_MS);
    proxyReq.on('error', (err) => {
      release();
      if (!res.headersSent) sendJson(res, 502, { error: 'Upstream error' });
      else res.end();
    });
    res.on('close', () => {
      release();
      if (!res.writableEnded && proxyReq && !proxyReq.destroyed) proxyReq.destroy();
    });
    proxyReq.end(body);
  } catch (e) {
    releaseSafe();
    if (!res.headersSent) sendJson(res, 500, { error: 'Internal proxy error' });
    else res.end();
  }
}

function releaseSafe(): void {
  /* no-op */
}
