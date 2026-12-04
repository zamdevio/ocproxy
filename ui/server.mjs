import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { uiToken, isAuthenticated, setSessionCookie, clearSessionCookie, loginPage } from './auth.mjs';
import { createApi } from './api.mjs';

const UI_DIR = path.dirname(fileURLToPath(import.meta.url));
const DIST_DIR = path.join(UI_DIR, 'dist');
const ROOT = path.dirname(UI_DIR);
const CONFIG = path.join(ROOT, 'config.json');
const RUN_DIR = path.join(ROOT, 'run');
const LOGS_DIR = path.join(ROOT, 'logs');
const CLI = path.join(ROOT, 'ocproxy.sh');

let port = 8787;
let host = '127.0.0.1';
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--port') port = Number(process.argv[++i]);
  if (process.argv[i] === '--host') host = process.argv[++i];
}

const loadConfig = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
const token = uiToken(loadConfig());
const handleApi = createApi({ root: ROOT, configPath: CONFIG, runDir: RUN_DIR, logsDir: LOGS_DIR, cli: CLI, loadConfig });

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};

function serveStatic(res, name) {
  const clean = name.replace(/^\/+/, '');
  const file = path.resolve(DIST_DIR, clean || 'index.html');
  if (!file.startsWith(DIST_DIR) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    const fallback = path.join(DIST_DIR, 'index.html');
    if (fs.existsSync(fallback)) {
      res.setHeader('content-type', TYPES['.html']);
      return res.end(fs.readFileSync(fallback));
    }
    res.writeHead(404); res.end('Not found'); return;
  }
  res.setHeader('content-type', TYPES[path.extname(file)] || 'application/octet-stream');
  res.end(fs.readFileSync(file));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${host}:${port}`);

  if (url.pathname === '/api/ping') {
    res.setHeader('content-type', 'application/json');
    res.end('{"ok":true}');
    return;
  }

  // Consume a token from the URL once, set an HttpOnly cookie, then strip the
  // token from the address bar with a redirect.
  if (url.searchParams.has('token')) {
    if (url.searchParams.get('token') === token) {
      setSessionCookie(res, token);
      res.writeHead(302, { Location: url.pathname === '/' ? '/' : url.pathname });
      res.end();
      return;
    }
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
    res.end(loginPage('That token is not valid.'));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/login') {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const submitted = new URLSearchParams(raw).get('token') || '';
    if (submitted === token) {
      setSessionCookie(res, token);
      res.writeHead(302, { Location: '/' });
      res.end();
    } else {
      res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
      res.end(loginPage('That token is not valid.'));
    }
    return;
  }

  if (url.pathname === '/api/logout') {
    clearSessionCookie(res);
    res.writeHead(302, { Location: '/' });
    res.end();
    return;
  }

  if (!isAuthenticated(req, url, token)) {
    res.writeHead(401, { 'content-type': 'text/html; charset=utf-8' });
    res.end(loginPage());
    return;
  }

  if (url.pathname.startsWith('/api/')) return handleApi(req, res, url);

  if (req.method === 'GET') return serveStatic(res, url.pathname);

  res.writeHead(404, { 'content-type': 'text/plain' });
  res.end('Not found');
});

if (host !== '127.0.0.1' && !token) {
  console.error('[FATAL] Binding beyond localhost requires a UI token: ocproxy ui token set <value>');
  process.exit(1);
}

server.listen(port, host, () => {
  const suffix = token ? `?token=${token}` : '';
  console.log(`ocproxy UI → http://${host}:${port}${suffix}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
