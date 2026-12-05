import fs from 'node:fs';
import path from 'node:path';
import { execFile, execFileSync } from 'node:child_process';

const mask = (v) => !v ? '(not set)' : (String(v).length <= 6 ? '****' : `${String(v).slice(0, 3)}...${String(v).slice(-4)}`);

function runCli(cli, root, args) {
  return new Promise((resolve) => {
    execFile(cli, args, { cwd: root, timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, output: `${stdout || ''}${stderr || ''}` });
    });
  });
}

const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const readRun = (dir, name) => { try { return fs.readFileSync(path.join(dir, name), 'utf8').trim(); } catch { return ''; } };
const normalizeHost = (v) => String(v || '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');

function processPort() {
  try {
    const out = execFileSync('ps', ['-eo', 'args'], { encoding: 'utf8', timeout: 2000 });
    const m = out.match(/cloudflared[^\n]*--url\s+http:\/\/127\.0\.0\.1:(\d+)/);
    if (m) return m[1];
    const p = out.match(/proxy\.mjs[^\n]*--port[=\s]+(\d+)/);
    return p ? p[1] : '';
  } catch { return ''; }
}

function latestRunDir(logsDir) {
  try {
    return fs.readdirSync(logsDir, { withFileTypes: true })
      .filter((e) => e.isDirectory() && e.name.startsWith('run_'))
      .map((e) => e.name).sort().reverse()[0] || '';
  } catch { return ''; }
}

function logTunnel(logsDir, run) {
  if (!run) return '';
  const file = path.join(logsDir, run, 'cloudflared.log');
  try {
    const text = fs.readFileSync(file, 'utf8');
    const m = text.match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
    return m ? m[0] : '';
  } catch { return ''; }
}

export function createApi(ctx) {
  const { root, configPath, runDir, logsDir, cli, loadConfig } = ctx;

  async function bodyJson(req) {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    try { return JSON.parse(raw || '{}'); } catch { return {}; }
  }

  function send(res, data, status = 200) {
    res.statusCode = status;
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify(data));
  }

  function state() {
    const c = loadConfig();
    const ppid = readRun(runDir, 'proxy.pid');
    const cpid = readRun(runDir, 'cloudflared.pid');
    const upid = readRun(runDir, 'ui.pid');
    const cert = process.env.CLOUDFLARED_CERT || path.join(process.env.HOME || '', '.cloudflared/cert.pem');
    const runs = fs.existsSync(logsDir)
      ? fs.readdirSync(logsDir, { withFileTypes: true }).filter((e) => e.isDirectory() && e.name.startsWith('run_')).map((e) => e.name).sort().reverse()
      : [];
    const run = readRun(runDir, 'runid') || latestRunDir(logsDir);
    const port = readRun(runDir, 'port') || processPort();
    const tunnel = readRun(runDir, 'tunnel_url')
      || normalizeHost(c.cloudflared?.hostname || '')
      || logTunnel(logsDir, run);
    return {
      proxy: alive(ppid),
      cloudflared: alive(cpid),
      ui: alive(upid),
      port,
      uiPort: readRun(runDir, 'ui.port'),
      tunnel,
      runDir: run,
      runs,
      certFound: fs.existsSync(cert),
      clients: Object.entries(c.clients || {}).map(([name, v]) => ({
        name,
        token: mask(v.token),
        upstream: v.upstream || '',
        upstreams: v.upstreams || (v.upstream ? [v.upstream] : []),
        protocol: v.protocol || '',
        rpm: v.rate_limit?.requests_per_minute || null,
        allowed: v.allowed_models || [],
        denied: v.denied_models || [],
        maxBody: v.max_body_bytes || null,
      })),
      upstreams: Object.entries(c.upstreams || {}).map(([name, v]) => ({
        name,
        type: v.type || '',
        key: mask(v.api_key),
        baseUrl: v.base_url || '',
        rpm: v.rate_limit?.requests_per_minute || null,
        concurrency: v.concurrency || null,
      })),
      tunnelMode: c.cloudflared?.tunnel || 'quick',
      tunnelName: c.cloudflared?.tunnel || '',
      hostname: normalizeHost(c.cloudflared?.hostname || ''),
      uiToken: mask(c.ui?.token || ''),
    };
  }

  function logFiles(run) {
    const dir = path.join(logsDir, run || '');
    if (!run || !run.startsWith('run_') || !fs.existsSync(dir)) return [];
    const out = [];
    for (const name of ['proxy.jsonl', 'proxy.log', 'cloudflared.log', 'errors.log']) {
      if (fs.existsSync(path.join(dir, name))) out.push(name);
    }
    for (const sub of ['clients', 'upstreams']) {
      const p = path.join(dir, sub);
      if (fs.existsSync(p)) {
        for (const f of fs.readdirSync(p)) if (f.endsWith('.log')) out.push(`${sub}/${f}`);
      }
    }
    return out;
  }

  function logLines(url) {
    const run = url.searchParams.get('run') || readRun(runDir, 'runid');
    const file = url.searchParams.get('file') || 'proxy.jsonl';
    const kind = url.searchParams.get('kind') || 'proxy';
    const target = kind === 'cloudflared' ? 'cloudflared.log' : file;
    if (!run.startsWith('run_')) return [];
    const full = path.join(logsDir, run, target);
    if (!full.startsWith(path.join(logsDir, run)) || !fs.existsSync(full)) return [];
    const client = url.searchParams.get('client') || '';
    const upstream = url.searchParams.get('upstream') || '';
    const rows = fs.readFileSync(full, 'utf8').split('\n').filter(Boolean).filter((line) => {
      if (kind === 'cloudflared' || target.endsWith('.log') && !target.endsWith('.jsonl')) return true;
      try {
        const r = JSON.parse(line);
        if (client && r.client !== client) return false;
        if (upstream && r.upstream !== upstream) return false;
        return true;
      } catch { return false; }
    }).slice(-200);
    return rows.map((line) => {
      try {
        const r = JSON.parse(line);
        return { ts: r.ts, level: r.level, msg: r.msg, client: r.client || '', upstream: r.upstream || '', id: r.id };
      } catch { return { ts: '', level: 'info', msg: line, client: '', upstream: '', id: '' }; }
    });
  }

  async function models(url) {
    const upstream = url.searchParams.get('upstream') || '';
    const refresh = url.searchParams.get('refresh') === '1';
    const args = ['models', '--json'];
    if (upstream) args.push('--upstream', upstream);
    if (refresh) args.push('--refresh');
    return (await runCli(cli, root, args)).output;
  }

  async function clientAction(name, data) {
    const results = [];
    const upstreams = Array.isArray(data.upstreams) ? data.upstreams : (data.upstream ? [data.upstream] : []);
    if (data.token) {
      const args = ['token', 'add', name, data.token];
      for (const u of upstreams) args.push('--upstream', u);
      if (data.protocol) args.push('--protocol', data.protocol);
      results.push(await runCli(cli, root, args));
    } else if (upstreams.length || data.protocol) {
      const args = ['token', 'update', name];
      for (const u of upstreams) args.push('--upstream', u);
      if (data.protocol) args.push('--protocol', data.protocol);
      results.push(await runCli(cli, root, args));
    }
    const policy = ['policy', 'client', name];
    if (data.rpm) policy.push('--rpm', String(data.rpm));
    if (data.maxBody) policy.push('--max-body', String(data.maxBody));
    if (data.allowed) policy.push('--allow', String(data.allowed));
    if (data.denied) policy.push('--deny', String(data.denied));
    if (policy.length > 3) results.push(await runCli(cli, root, policy));
    return { ok: results.every((r) => r.ok), output: results.map((r) => r.output).join('\n') };
  }

  async function upstreamAction(name, data, update = false) {
    if (update) {
      const results = [];
      for (const [field, value] of Object.entries(data)) {
        if (!value) continue;
        results.push(await runCli(cli, root, ['upstream', 'set', name, field, String(value)]));
      }
      return { ok: results.every((r) => r.ok), output: results.map((r) => r.output).join('\n') };
    }
    const args = ['upstream', 'add', name, '--type', data.type || 'openai-compatible'];
    if (data.baseUrl) args.push('--base-url', data.baseUrl);
    if (data.apiKey) args.push('--api-key', data.apiKey);
    if (data.session) args.push('--session', data.session);
    if (data.noSession) args.push('--no-session');
    return runCli(cli, root, args);
  }

  return async function handleApi(req, res, url) {
    const p = url.pathname;
    const method = req.method;

    if (p === '/api/state') return send(res, state());

    if (p === '/api/logs' && method === 'GET') {
      const run = url.searchParams.get('run') || readRun(runDir, 'runid');
      return send(res, { lines: logLines(url), files: logFiles(run), runs: state().runs });
    }

    if (p === '/api/logs' && method === 'DELETE') {
      const data = await bodyJson(req);
      const run = String(data.run || '');
      const file = String(data.file || '');
      const full = path.join(logsDir, run, file);
      const allowed = ['proxy.jsonl', 'proxy.log', 'cloudflared.log', 'errors.log',
        'clients/x.log', 'upstreams/x.log'];
      const safe = allowed.includes(file) || /^(clients|upstreams)\/[A-Za-z0-9._-]+\.log$/.test(file);
      if (!run.startsWith('run_') || !safe || !full.startsWith(path.join(logsDir, run)) || !fs.existsSync(full)) {
        return send(res, { ok: false, error: 'Invalid log target' }, 400);
      }
      if (data.truncate) fs.writeFileSync(full, ''); else fs.unlinkSync(full);
      return send(res, { ok: true, output: `Cleared ${run}/${file}` });
    }

    if (p === '/api/models') {
      const raw = await models(url);
      return send(res, { output: raw });
    }

    if (p === '/api/control' && method === 'POST') {
      const data = await bodyJson(req);
      const action = ['start', 'stop', 'restart'].includes(data.action) ? data.action : 'status';
      const result = await runCli(cli, root, [action, '--log-level', 'info'].filter((x, i) => !(action === 'status' && i === 1)));
      return send(res, { ok: result.ok, output: result.output });
    }

    if (p === '/api/client' && method === 'POST') {
      const data = await bodyJson(req);
      return send(res, await clientAction(String(data.name || ''), data));
    }

    if (p.startsWith('/api/client/')) {
      const name = decodeURIComponent(p.slice('/api/client/'.length));
      if (method === 'PUT') return send(res, await clientAction(name, await bodyJson(req)));
      if (method === 'DELETE') return send(res, await runCli(cli, root, ['token', 'remove', name]));
    }

    if (p === '/api/upstream' && method === 'POST') {
      const data = await bodyJson(req);
      return send(res, await upstreamAction(String(data.name || ''), data));
    }

    if (p.startsWith('/api/upstream/')) {
      const name = decodeURIComponent(p.slice('/api/upstream/'.length));
      if (method === 'PUT') return send(res, await upstreamAction(name, await bodyJson(req), true));
      if (method === 'DELETE') return send(res, await runCli(cli, root, ['upstream', 'remove', name]));
    }

    if (p.startsWith('/api/policy/') && method === 'PUT') {
      const parts = p.split('/').filter(Boolean);
      const scope = parts[1], name = decodeURIComponent(parts[2] || '');
      const data = await bodyJson(req);
      const args = ['policy', scope, name];
      if (data.rpm) args.push('--rpm', String(data.rpm));
      if (data.concurrency) args.push('--concurrency', String(data.concurrency));
      if (data.maxBody) args.push('--max-body', String(data.maxBody));
      if (data.allowed) args.push('--allow', String(data.allowed));
      if (data.denied) args.push('--deny', String(data.denied));
      const result = await runCli(cli, root, args);
      return send(res, { ok: result.ok, output: result.output });
    }

    if (p === '/api/tunnel' && method === 'POST') {
      const data = await bodyJson(req);
      const action = data.action || 'status';
      let args = ['tunnel', action];
      if (['set', 'use', 'create'].includes(action)) {
        args = ['tunnel', action, String(data.name || '')];
        if (data.hostname) args.push('--hostname', String(data.hostname));
      }
      if (action === 'route') args = ['tunnel', 'route'];
      const result = await runCli(cli, root, args);
      return send(res, { ok: result.ok, output: result.output });
    }

    if (p === '/api/ui-token' && method === 'POST') {
      const data = await bodyJson(req);
      const result = await runCli(cli, root, data.clear ? ['ui', 'token', 'remove'] : ['ui', 'token', 'set', String(data.token || '')]);
      return send(res, { ok: result.ok, output: result.output });
    }
    if (p === '/api/ui-token' && method === 'DELETE') {
      const result = await runCli(cli, root, ['ui', 'token', 'remove']);
      return send(res, { ok: result.ok, output: result.output });
    }

    return send(res, { error: 'Not found' }, 404);
  };
}
