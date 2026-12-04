import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.CONFIG || path.join(__dirname, 'config.json');
const PORT = Number(process.env.PORT || 8080);
const LOG_LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();
const MAX_BODY_BYTES = 32 * 1024 * 1024;
const UPSTREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
const RUN_ID = process.env.RUN_ID || 'manual';
const LOG_ROOT = path.join(__dirname, 'logs', RUN_ID);

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };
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

for (const sub of ['clients', 'upstreams']) {
  fs.mkdirSync(path.join(LOG_ROOT, sub), { recursive: true });
}

let requestSeq = 0;
const nextRequestId = () => `req_${Date.now().toString(36)}_${(++requestSeq).toString(36)}`;
const safeName = (s) => String(s).replace(/[^a-zA-Z0-9._-]/g, '_');

function audit(level, ts, id, fields, message) {
  try {
    const record = JSON.stringify({ ts, level, id, ...fields, msg: message });
    fs.appendFileSync(path.join(LOG_ROOT, 'proxy.jsonl'), `${record}\n`);
    if (fields.client) fs.appendFileSync(path.join(LOG_ROOT, 'clients', `${safeName(fields.client)}.log`), `${record}\n`);
    if (fields.upstream) fs.appendFileSync(path.join(LOG_ROOT, 'upstreams', `${safeName(fields.upstream)}.log`), `${record}\n`);
    if (level === 'error') fs.appendFileSync(path.join(LOG_ROOT, 'errors.log'), `${record}\n`);
  } catch { /* logging must never break the proxy */ }
}

function log(level, id, ...args) {
  if ((LEVELS[level] ?? 1) < (LEVELS[LOG_LEVEL] ?? 1)) return;
  const ts = new Date().toISOString();
  console.log(`[${ts}] [${level.toUpperCase()}] [${id || '-'}]`, ...args);

  const fields = {};
  for (const arg of args) {
    for (const token of String(arg).split(/\s+/)) {
      const m = token.match(/^(client|upstream|type|protocol|status)=(.+)$/);
      if (m) fields[m[1]] = m[2];
    }
  }
  audit(level, ts, id, fields, args.map(String).join(' '));
}

function redact(value) {
  return String(value)
    .replace(/Bearer\s+\S+/gi, 'Bearer ***')
    .replace(/(api[_-]?key|token|secret|key)=([^&\s]+)/gi, '$1=***');
}

function loadConfig(id) {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    log('warn', id, 'Could not read config:', redact(e.message));
    return {};
  }
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(body),
  });
  res.end(body);
}

// OpenCode's inference gateway rejects empty message content ("" or []).
// Cursor's agent sometimes sends empty content on assistant/tool messages,
// especially during tool loops. Normalize those before forwarding.
function normalizeMessages(messages) {
  const changes = [];
  if (!Array.isArray(messages)) return { messages, changes };

  const out = messages.map((m, i) => {
    if (!m || typeof m !== 'object') return m;

    const role = m.role;
    let content = m.content;
    let changed = false;

    if (content === '' || (content == null && role !== 'assistant')) {
      const before = content === '' ? 'empty string' : String(content);
      content = role === 'assistant' ? null : ' ';
      changed = true;
      changes.push(`messages[${i}] (${role}): ${before} -> ${content === null ? 'null' : '" "'}`);
    } else if (Array.isArray(content)) {
      const parts = content.filter((p) => {
        if (p == null) return false;
        if (typeof p === 'object' && p.type === 'text' && (p.text === '' || p.text == null)) return false;
        return true;
      });

      if (parts.length === 0) {
        content = role === 'assistant' ? null : ' ';
        changed = true;
        changes.push(`messages[${i}] (${role}): empty content array -> ${content === null ? 'null' : '" "'}`);
      } else if (parts.length !== content.length) {
        changes.push(`messages[${i}] (${role}): removed ${content.length - parts.length} empty text part(s)`);
        content = parts;
        changed = true;
      }
    }

    return changed ? { ...m, content } : m;
  });

  return { messages: out, changes };
}

// Fail fast: a public tunnel with no auth is not acceptable.
const bootConfig = loadConfig('-');
if (Object.keys(bootConfig.clients || {}).length === 0) {
  console.error('[FATAL] No client tokens configured. Run: ocproxy token add cursor <value>');
  process.exit(1);
}
if (Object.keys(bootConfig.upstreams || {}).length === 0) {
  console.error('[FATAL] No upstreams configured. Run: ocproxy upstream add go --type opencode-go --api-key oc_sk_...');
  process.exit(1);
}

const findClient = (config, token) => {
  for (const [name, client] of Object.entries(config.clients || {})) {
    if (client && client.token === token) return { name, ...client };
  }
  return null;
};

const INSTANCE_ID = `ins_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;

const RATE_WINDOWS = new Map();
const UPSTREAM_INFLIGHT = new Map();

function rateAllowed(key, limit) {
  if (!limit || limit <= 0) return { ok: true, retryAfter: 0 };
  const now = Date.now();
  const arr = RATE_WINDOWS.get(key) || [];
  while (arr.length && now - arr[0] > 60_000) arr.shift();
  if (arr.length >= limit) {
    RATE_WINDOWS.set(key, arr);
    return { ok: false, retryAfter: Math.max(1, Math.ceil((60_000 - (now - arr[0])) / 1000)) };
  }
  arr.push(now);
  RATE_WINDOWS.set(key, arr);
  return { ok: true, retryAfter: 0 };
}

function sendRateLimited(res, id, scope, retryAfter) {
  log('warn', id, `${scope}=rate-limited`, `Too many requests for ${scope}`);
  res.setHeader('Retry-After', String(retryAfter));
  sendJson(res, 429, { error: 'Rate limit exceeded', scope, retry_after: retryAfter });
}

const DEFAULT_BASE_URL = {
  'opencode-go': 'https://opencode.ai/inference/go',
  'opencode-console': 'https://opencode.ai/inference',
  openai: 'https://api.openai.com/v1',
  anthropic: 'https://api.anthropic.com/v1',
  google: 'https://generativelanguage.googleapis.com/v1beta',
};

function upstreamUrlFor(type, protocol, base, incoming) {
  const root = String(base || DEFAULT_BASE_URL[type] || '').replace(/\/+$/, '');
  let pathPart = incoming;
  if (type !== 'opencode-go' && type !== 'opencode-console') {
    const prefix = { openai: '/openai', anthropic: '/anthropic', google: '/google' }[protocol];
    if (prefix && pathPart.startsWith(`${prefix}/`)) pathPart = pathPart.slice(prefix.length);
  }
  return new URL(root + pathPart);
}

function applyUpstreamAuth(type, key, headers) {
  if (type === 'anthropic') {
    delete headers.authorization;
    headers['x-api-key'] = key;
    headers['anthropic-version'] = '2023-06-01';
  } else if (type === 'google') {
    delete headers.authorization;
    headers['x-goog-api-key'] = key;
  } else {
    headers.authorization = `Bearer ${key}`;
  }
}

function selfOrigins() {
  const origins = [`http://127.0.0.1:${PORT}`];
  const env = process.env.SELF_URLS || '';
  for (const u of env.split(',').map((s) => s.trim()).filter(Boolean)) {
    try { origins.push(new URL(u).origin); } catch { /* ignore */ }
  }
  try {
    const tunnel = fs.readFileSync(path.join(__dirname, 'run', 'tunnel_url'), 'utf8').trim();
    if (tunnel) origins.push(new URL(tunnel).origin);
  } catch { /* no tunnel yet */ }
  return new Set(origins);
}

const isSelfUrl = (url) => selfOrigins().has(new URL(url).origin);

const server = http.createServer((req, res) => {
  const id = nextRequestId();
  const config = loadConfig(id);

  // Deliberately minimal: nothing about the deployment or session leaves the proxy.
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  const hop = String(req.headers['x-ocproxy-hop'] || '');
  const hopIds = hop.split(',').map((s) => s.trim()).filter(Boolean);
  if (hopIds.includes(INSTANCE_ID)) {
    log('warn', id, 'Loop detected: request already passed through this proxy');
    sendJson(res, 508, { error: 'Loop detected' });
    return;
  }

  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  const client = m ? findClient(config, m[1]) : null;
  if (!client) {
    log('warn', id, 'Rejected request: unknown or missing client token');
    sendJson(res, 401, { error: 'Invalid or missing token' });
    return;
  }

  const upstreamName = client.upstream || config.defaults?.upstream || 'go';
  const upstreamCfg = (config.upstreams || {})[upstreamName];
  if (!upstreamCfg) {
    log('error', id, `Unknown upstream '${upstreamName}' for client '${client.name}'`);
    sendJson(res, 500, { error: 'Unknown upstream for client' });
    return;
  }
  const upstreamType = upstreamCfg.type || 'openai-compatible';
  const protocol = client.protocol || config.defaults?.protocol || 'openai';
  const baseUrl = upstreamCfg.base_url || DEFAULT_BASE_URL[upstreamType];
  if (!baseUrl) {
    log('error', id, `Upstream '${upstreamName}' has no base URL`);
    sendJson(res, 500, { error: 'Upstream has no base URL' });
    return;
  }
  if (isSelfUrl(baseUrl)) {
    log('warn', id, `Loop detected: upstream '${upstreamName}' points back at this proxy`);
    sendJson(res, 508, { error: 'Loop detected: upstream is this proxy' });
    return;
  }
  const upstreamKey = upstreamCfg.api_key;
  if (!upstreamKey) {
    log('error', id, `Upstream '${upstreamName}' has no API key`);
    sendJson(res, 500, { error: 'Upstream has no API key' });
    return;
  }
  const sessionId = upstreamCfg.requires_session ? upstreamCfg.session : null;

  const clientRpm = client.rate_limit?.requests_per_minute;
  const clientRate = rateAllowed(`client:${client.name}`, clientRpm);
  if (!clientRate.ok) return sendRateLimited(res, id, `client:${client.name}`, clientRate.retryAfter);

  const upstreamRpm = upstreamCfg.rate_limit?.requests_per_minute;
  const upstreamRate = rateAllowed(`upstream:${upstreamName}`, upstreamRpm);
  if (!upstreamRate.ok) return sendRateLimited(res, id, `upstream:${upstreamName}`, upstreamRate.retryAfter);

  const concurrency = upstreamCfg.concurrency;
  const inFlight = UPSTREAM_INFLIGHT.get(upstreamName) || 0;
  if (concurrency && inFlight >= concurrency) return sendRateLimited(res, id, `upstream:${upstreamName}`, 1);
  if (concurrency) UPSTREAM_INFLIGHT.set(upstreamName, inFlight + 1);
  let released = false;
  const release = () => {
    if (released || !concurrency) return;
    released = true;
    UPSTREAM_INFLIGHT.set(upstreamName, Math.max(0, (UPSTREAM_INFLIGHT.get(upstreamName) || 1) - 1));
  };

  const maxBody = client.max_body_bytes || MAX_BODY_BYTES;
  const chunks = [];
  let bodySize = 0;
  let tooLarge = false;
  let proxyReq = null;

  req.on('data', (chunk) => {
    if (tooLarge) return;
    bodySize += chunk.length;
    if (bodySize > maxBody) {
      tooLarge = true;
      log('warn', id, `client=${client.name}`, `Request body exceeds ${maxBody} bytes`);
      release();
      sendJson(res, 413, { error: 'Request body too large' });
      req.resume();
      return;
    }
    chunks.push(chunk);
  });

  req.on('aborted', () => {
    log('warn', id, 'Client aborted request');
    release();
    if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
  });

  req.on('error', (e) => {
    log('error', id, 'Request stream error:', redact(e.message));
    release();
    if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
  });

  req.on('end', () => {
    if (tooLarge || res.headersSent) return;

    let body = Buffer.concat(chunks);
    const contentType = String(req.headers['content-type'] || '');

    if (body.length > 0 && contentType.includes('json')) {
      try {
        const json = JSON.parse(body.toString('utf8'));
        if (json && json.model) {
          const denied = client.denied_models || [];
          const allowed = client.allowed_models || [];
          if (denied.includes(json.model) || (allowed.length && !allowed.includes(json.model))) {
            log('warn', id, `client=${client.name} status=model-denied`, `Model '${json.model}' is not allowed`);
            sendJson(res, 403, { error: 'Model not allowed for this client', model: json.model });
            release();
            return;
          }
        }
        if (json && Array.isArray(json.messages)) {
          const result = normalizeMessages(json.messages);
          json.messages = result.messages;
          if (result.changes.length) {
            log('warn', id, `client=${client.name}`, 'Normalized empty message content:', result.changes.join('; '));
          }
          body = Buffer.from(JSON.stringify(json));
        }
      } catch (e) {
        log('warn', id, 'Could not parse JSON body, forwarding as-is:', redact(e.message));
      }
    }

    const upstreamUrl = upstreamUrlFor(upstreamType, protocol, baseUrl, req.url);
    const headers = { ...req.headers };
    for (const key of Object.keys(headers)) {
      if (HOP_BY_HOP.has(key.toLowerCase())) delete headers[key];
    }
    headers.host = upstreamUrl.host;
    headers['content-length'] = String(body.length);
    applyUpstreamAuth(upstreamType, upstreamKey, headers);
    if (sessionId) headers['x-opencode-session'] = sessionId;
    headers['user-agent'] = headers['user-agent'] || 'cursor-opencode-proxy/1.0';
    headers['x-ocproxy-hop'] = [...hopIds, INSTANCE_ID].join(',');

    log('debug', id, `client=${client.name} upstream=${upstreamName} type=${upstreamType} protocol=${protocol}`, '->', req.method, upstreamUrl.pathname);

    proxyReq = https.request(upstreamUrl, { method: req.method, headers }, (proxyRes) => {
      log('info', id, `client=${client.name} upstream=${upstreamName} type=${upstreamType} protocol=${protocol} status=${proxyRes.statusCode}`, req.method, upstreamUrl.pathname);
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.on('end', release);
      proxyRes.on('close', release);
      proxyRes.pipe(res);
    });

    proxyReq.on('timeout', () => {
      log('warn', id, 'Upstream idle timeout');
      proxyReq.destroy(new Error('Upstream idle timeout'));
    });
    proxyReq.setTimeout(UPSTREAM_IDLE_TIMEOUT_MS);

    proxyReq.on('error', (err) => {
      log('error', id, `client=${client.name} upstream=${upstreamName}`, 'Upstream error:', redact(err.message));
      release();
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'Upstream error' });
      } else {
        res.end();
      }
    });

    res.on('close', () => {
      release();
      if (!res.writableEnded && proxyReq && !proxyReq.destroyed) {
        log('warn', id, `client=${client.name}`, 'Client disconnected before response completed');
        proxyReq.destroy();
      }
    });

    proxyReq.end(body);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  log('info', '-', `Proxy listening on http://0.0.0.0:${PORT}`);
  log('info', '-', `Max body: ${MAX_BODY_BYTES} bytes, upstream idle timeout: ${UPSTREAM_IDLE_TIMEOUT_MS}ms`);
});

process.on('SIGTERM', () => { log('info', '-', 'SIGTERM received, shutting down'); server.close(() => process.exit(0)); });
process.on('SIGINT', () => { log('info', '-', 'SIGINT received, shutting down'); server.close(() => process.exit(0)); });
