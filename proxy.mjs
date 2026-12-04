import http from 'node:http';
import https from 'node:https';
import fs from 'node:fs';

const CONFIG_PATH = process.env.CONFIG || `${process.env.HOME}/opencode/config.json`;
const PORT = Number(process.env.PORT || 8080);
const LOG_LEVEL = (process.env.LOG_LEVEL || 'info').toLowerCase();
const TARGET = 'https://opencode.ai/inference/go';

const LEVELS = { debug: 0, info: 1, warn: 2, error: 3 };

function log(level, ...args) {
  if ((LEVELS[level] ?? 1) < (LEVELS[LOG_LEVEL] ?? 1)) return;
  const ts = new Date().toISOString();
  console.log(`[${ts}] [${level.toUpperCase()}]`, ...args);
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'));
  } catch (e) {
    log('warn', 'Could not read config:', e.message);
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

const server = http.createServer((req, res) => {
  const config = loadConfig();
  const cursorToken = config.cursor_token;
  const opencodeKey = config.opencode_api_key;
  const sessionId = config.session_id;

  if (req.method === 'GET' && req.url === '/health') {
    sendJson(res, 200, { ok: true, port: PORT, session: sessionId || null });
    return;
  }

  if (cursorToken) {
    const auth = req.headers.authorization || '';
    const m = auth.match(/^Bearer\s+(.+)$/i);
    if (!m || m[1] !== cursorToken) {
      log('warn', 'Rejected request: bad/missing cursor token', req.method, req.url);
      sendJson(res, 401, { error: 'Invalid or missing cursor token' });
      return;
    }
  }

  if (!opencodeKey) {
    log('error', 'No opencode_api_key configured');
    sendJson(res, 500, { error: 'opencode_api_key not configured on proxy' });
    return;
  }

  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('error', (e) => log('error', 'Request stream error:', e.message));

  req.on('end', () => {
    let body = Buffer.concat(chunks);
    const contentType = String(req.headers['content-type'] || '');

    if (body.length > 0 && contentType.includes('json')) {
      try {
        const json = JSON.parse(body.toString('utf8'));
        if (json && Array.isArray(json.messages)) {
          const result = normalizeMessages(json.messages);
          json.messages = result.messages;
          if (result.changes.length) {
            log('warn', 'Normalized empty message content:', result.changes.join('; '));
          }
          body = Buffer.from(JSON.stringify(json));
        }
      } catch (e) {
        log('warn', 'Could not parse JSON body, forwarding as-is:', e.message);
      }
    }

    const upstreamUrl = new URL(TARGET + req.url);
    const headers = { ...req.headers };
    delete headers.host;
    delete headers.connection;
    delete headers['transfer-encoding'];
    headers.host = new URL(TARGET).host;
    headers['content-length'] = body.length;
    headers.authorization = `Bearer ${opencodeKey}`;
    if (sessionId) headers['x-opencode-session'] = sessionId;
    headers['user-agent'] = headers['user-agent'] || 'cursor-opencode-proxy/1.0';

    log('debug', '->', req.method, req.url);

    const proxyReq = https.request(upstreamUrl, { method: req.method, headers }, (proxyRes) => {
      log('info', req.method, req.url, '->', proxyRes.statusCode);
      res.writeHead(proxyRes.statusCode, proxyRes.headers);
      proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
      log('error', 'Upstream error:', err.message);
      if (!res.headersSent) {
        sendJson(res, 502, { error: 'Upstream error', detail: err.message });
      } else {
        res.end();
      }
    });

    proxyReq.end(body);
  });
});

server.listen(PORT, '0.0.0.0', () => {
  log('info', `Proxy listening on http://0.0.0.0:${PORT}`);
  log('info', `Target: ${TARGET}`);
});

process.on('SIGTERM', () => { log('info', 'SIGTERM received, shutting down'); server.close(() => process.exit(0)); });
process.on('SIGINT', () => { log('info', 'SIGINT received, shutting down'); server.close(() => process.exit(0)); });
