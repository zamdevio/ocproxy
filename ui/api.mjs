import fs from 'node:fs';
import path from 'node:path';
import { execFile } from 'node:child_process';

const mask = (v) => !v ? '(not set)' : (String(v).length <= 6 ? '****' : `${String(v).slice(0, 3)}...${String(v).slice(-4)}`);

function runCli(cli, root, args) {
  return new Promise((resolve) => {
    execFile(cli, args, { cwd: root, timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, output: `${stdout || ''}${stderr || ''}` });
    });
  });
}

const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const readRun = (runDir, name) => { try { return fs.readFileSync(path.join(runDir, name), 'utf8').trim(); } catch { return ''; } };

export function createApi(ctx) {
  const { root, configPath, runDir, logsDir, cli, loadConfig } = ctx;

  async function state() {
    const c = loadConfig();
    const ppid = readRun(runDir, 'proxy.pid');
    const cpid = readRun(runDir, 'cloudflared.pid');
    return {
      proxy: alive(ppid),
      cloudflared: alive(cpid),
      port: readRun(runDir, 'port'),
      tunnel: readRun(runDir, 'tunnel_url'),
      runDir: readRun(runDir, 'runid'),
      clients: Object.entries(c.clients || {}).map(([name, v]) => ({
        name,
        token: mask(v.token),
        upstream: v.upstream || '',
        protocol: v.protocol || '',
        rpm: v.rate_limit?.requests_per_minute || null,
      })),
      upstreams: Object.entries(c.upstreams || {}).map(([name, v]) => ({
        name,
        type: v.type || '',
        key: mask(v.api_key),
        baseUrl: v.base_url || '',
      })),
      tunnelMode: c.cloudflared?.tunnel || 'quick',
      tunnelName: c.cloudflared?.tunnel || '',
      hostname: c.cloudflared?.hostname || '',
    };
  }

  function logs(url) {
    const client = url.searchParams.get('client') || '';
    const upstream = url.searchParams.get('upstream') || '';
    const runId = readRun(runDir, 'runid');
    const file = path.join(logsDir, runId || '', 'proxy.jsonl');
    let lines = [];
    if (fs.existsSync(file)) {
      lines = fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).filter((line) => {
        try {
          const r = JSON.parse(line);
          if (client && r.client !== client) return false;
          if (upstream && r.upstream !== upstream) return false;
          return true;
        } catch { return false; }
      }).slice(-150).map((line) => {
        try {
          const r = JSON.parse(line);
          return { ts: r.ts, level: r.level, msg: r.msg, client: r.client || '', upstream: r.upstream || '', id: r.id };
        } catch { return { ts: '', level: 'info', msg: line, client: '', upstream: '', id: '' }; }
      });
    }
    return lines;
  }

  function cloudflaredLogs() {
    const runId = readRun(runDir, 'runid');
    const file = path.join(logsDir, runId || '', 'cloudflared.log');
    if (!fs.existsSync(file)) return [];
    return fs.readFileSync(file, 'utf8').split('\n').filter(Boolean).slice(-150);
  }

  async function models(url) {
    const upstream = url.searchParams.get('upstream') || '';
    const refresh = url.searchParams.get('refresh') === '1';
    const args = ['models', '--json'];
    if (upstream) args.push('--upstream', upstream);
    if (refresh) args.push('--refresh');
    const result = await runCli(cli, root, args);
    return result.output;
  }

  async function bodyJson(req) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }

  return async function handleApi(req, res, url) {
    res.setHeader('content-type', 'application/json');

    if (url.pathname === '/api/state') return res.end(JSON.stringify(await state()));

    if (url.pathname === '/api/logs') {
      const kind = url.searchParams.get('kind') || 'proxy';
      return res.end(JSON.stringify({ lines: kind === 'cloudflared' ? cloudflaredLogs() : logs(url) }));
    }

    if (url.pathname === '/api/models') return res.end(JSON.stringify({ output: await models(url) }));

    if (req.method === 'POST' && url.pathname === '/api/control') {
      const data = await bodyJson(req);
      const action = data.action === 'start' ? 'start' : 'stop';
      const result = await runCli(cli, root, [action, '--log-level', 'info']);
      return res.end(JSON.stringify({ ok: result.ok, output: result.output }));
    }

    if (req.method === 'POST' && url.pathname === '/api/token') {
      const data = await bodyJson(req);
      const args = ['token', 'add', String(data.name || ''), String(data.token || '')];
      if (data.upstream) args.push('--upstream', data.upstream);
      if (data.protocol) args.push('--protocol', data.protocol);
      const result = await runCli(cli, root, args);
      return res.end(JSON.stringify({ ok: result.ok, output: result.output }));
    }

    if (req.method === 'POST' && url.pathname === '/api/tunnel') {
      const data = await bodyJson(req);
      const args = data.clear
        ? ['tunnel', 'clear']
        : ['tunnel', 'set', String(data.name || ''), '--hostname', String(data.hostname || '')];
      const result = await runCli(cli, root, args);
      return res.end(JSON.stringify({ ok: result.ok, output: result.output }));
    }

    res.writeHead(404);
    return res.end(JSON.stringify({ error: 'Not found' }));
  };
}
