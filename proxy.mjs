import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CONFIG_PATH = process.env.CONFIG || path.join(__dirname, 'config.json');
const PORT = Number(process.env.PORT || 8080);
const LOG_LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();
const TARGET = 'https://opencode.ai/inference/go';

const MAX_BODY_BYTES = 32 * 1024 * 1024;
const UPSTREAM_IDLE_TIMEOUT_MS = 10 * 60 * 1000;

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

let requestSeq = 0;
const nextRequestId = () => `req_${Date.now().toString(36)}_${(++requestSeq).toString(36)}`;

function log(level, id, ...args) {
  if ((LEVELS[level] ?? 1) < (LEVELS[LOG_LEVEL] ?? 1)) return;
  const ts = new Date().toISOString();
  console.log(`[${ts}] [${level.toUpperCase()}] [${id || '-'}]`, ...args);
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
if (!bootConfig.cursor_token) {
  console.error('[FATAL] No client token configured. Run: ocproxy token set cursor <value>');
  process.exit(1);
}
if (!bootConfig.opencode_api_key) {
  console.error('[FATAL] No OpenCode API key configured. Run: ocproxy token set opencode oc_sk_...');
  process.exit(1);
}

const server = http.createServer((req, res) => {
  const id = nextRequestId();
  const config = loadConfig(id);
  const cursorToken = config.cursor_token;
  const opencodeKey = config.opencode_api_key;
  const sessionId = config.session_id;

  // Deliberately minimal: nothing about the deployment or session leaves the proxy.
  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true });
    return;
  }

  if (!cursorToken) {
    log('error', id, 'No client token configured');
    sendJson(res, 500, { error: 'Proxy has no client token configured' });
    return;
  }

  const auth = req.headers.authorization || '';
  const m = auth.match(/^Bearer\s+(.+)$/i);
  if (!m || m[1] !== cursorToken) {
    log('warn', id, 'Rejected request: bad or missing token');
    sendJson(res, 401, { error: 'Invalid or missing token' });
    return;
  }

  if (!opencodeKey) {
    log('error', id, 'No OpenCode API key configured');
    sendJson(res, 500, { error: 'Proxy has no upstream key configured' });
    return;
  }

  const chunks = [];
  let bodySize = 0;
  let tooLarge = false;
  let proxyReq = null;

  req.on('data', (chunk) => {
    if (tooLarge) return;
    bodySize += chunk.length;
    if (bodySize > MAX_BODY_BYTES) {
      tooLarge = true;
      log('warn', id, `Request body exceeds ${MAX_BODY_BYTES} bytes`);
      sendJson(res, 413, { error: 'Request body too large' });
      req.resume();
      return;
    }
    chunks.push(chunk);
  });

  req.on('aborted', () => {
    log('warn', id, 'Client aborted request');
    if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
  });

  req.on('error', (e) => {
    log('error', id, 'Request stream error:', redact(e.message));
    if (proxyReq && !proxyReq.destroyed) proxyReq.destroy();
  });

  req.on('end', () => {
    if (tooLarge || res.headersSent) return;

    let body = Buffer.concat(chunks);
    const contentType = String(req.headers['content-type'] || '');

    if (body.length > 0 && contentType.includes('json')) {
      try {
        const json = JSON.parse(body.toString('utf8'));
        if (json && Array.isArray(json.messages)) {
          const result = normalizeMessages(json.messages);
          json.messages = result.messages;
          if (result.changes.length) {
            log('warn', id, 'Normalized empty message content:', result.changes.join('; '));
          }
          body = Buffer.from(JSON.stringify(json));
        }
      } catch (e) {
        log('warn', id, 'Could not parse JSON body, forwarding as-is:', redact(e.message));
      }
    }

    const upstreamUrl = new URL(TARGET + req.url);
    const headers = { ...req.headers };
    for (const key of Object.keys(headers)) {
      if (HOP_BY_HOP.has(key.toLowerCase())) delete headers[key];
    }
    headers.host = new URL(TARGET).host;
    headers['content-length'] = String(body.length);
    headers.authorization = `Bearer ${opencodeKey}`;
    if (sessionId) headers['x-opencode-session'] = sessionId;
    headers['user-agent'] = headers['user-agent'] || 'cursor-opencode-proxy/1.0';

    log('debug', id, '->', req.method, req.url);

    proxyReq = https.request(upstreamUrl, { method: req.method, headers }, (proxyRes) => {
      log('info', id, req.method, req.url, '->', proxyRes.statusCode);
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('timeout', () => {
      log('warn', id, 'Upstream idle timeout');
      proxyReq.destroy(new Error('Upstream idle timeout'));
    });
    proxyReq.setTimeout(UPSTREAM_IDLE_TIMEOUT_MS);

    proxyReq.on('error', (err) => {
      log('error', id, 'Upstream error:', redact(err.message));
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'Upstream error' });
      } else {
        res.end();
      }
    });

    res.on('close', () => {
      if (!res.writableEnded && proxyReq && !proxyReq.destroyed) {
        log('warn', id, 'Client disconnected before response completed');
        proxyReq.destroy();
      }
    });

    proxyReq.end(body);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  log('info', '-', `Proxy listening on http://0.0.0.0:${PORT}`);
  log('info', '-', `Target: ${TARGET}`);
  log('info', '-', `Max body: ${MAX_BODY_BYTES} bytes, upstream idle timeout: ${UPSTREAM_IDLE_TIMEOUT_MS}ms`);
});

process.on('SIGTERM', () => { log('info', '-', 'SIGTERM received, shutting down'); server.close(() => process.exit(0)); });
process.on('SIGINT', () => { log('info', '-', 'SIGINT received, shutting down'); server.close(() => process.exit(0)); });
