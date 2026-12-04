import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

const UI_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.dirname(UI_DIR);
const CONFIG = path.join(ROOT, 'config.json');
const RUN = path.join(ROOT, 'run');
const LOGS = path.join(ROOT, 'logs');
const CLI = path.join(ROOT, 'ocproxy.sh');

let port = 8787;
let host = '127.0.0.1';
for (let i = 2; i < process.argv.length; i++) {
  if (process.argv[i] === '--port') port = Number(process.argv[++i]);
  if (process.argv[i] === '--host') host = process.argv[++i];
}

const config = () => { try { return JSON.parse(fs.readFileSync(CONFIG, 'utf8')); } catch { return {}; } };
const uiToken = () => config().ui?.token || '';
const alive = (pid) => { try { process.kill(Number(pid), 0); return true; } catch { return false; } };
const readPid = (name) => { try { return fs.readFileSync(path.join(RUN, name), 'utf8').trim(); } catch { return ''; } };
const mask = (v) => !v ? '(not set)' : (String(v).length <= 6 ? '****' : String(v).slice(0, 3) + '...' + String(v).slice(-4));

function runCli(args) {
  return new Promise((resolve) => {
    execFile(CLI, args, { cwd: ROOT, timeout: 30000 }, (err, stdout, stderr) => {
      resolve({ ok: !err, output: (stdout || '') + (stderr || '') });
    });
  });
}

const HTML = `<!doctype html>
<html><head><meta charset="utf-8"><title>ocproxy</title>
<style>
body{font:14px system-ui;background:#111;color:#eee;margin:0;padding:24px;max-width:1100px;margin:auto}
h1{font-size:20px} h2{font-size:15px;margin-top:24px;color:#9cf}
button{background:#2a7;color:#000;border:0;padding:6px 12px;border-radius:5px;cursor:pointer;margin-right:6px}
table{border-collapse:collapse;width:100%} td,th{border:1px solid #333;padding:5px 8px;text-align:left}
pre{background:#000;padding:10px;overflow:auto;max-height:420px;border:1px solid #333}
input,select{background:#000;color:#eee;border:1px solid #444;padding:5px}
</style></head><body>
<h1>ocproxy</h1>
<div id="state">loading…</div>
<p><button onclick="ctl('start')">Start</button><button onclick="ctl('stop')">Stop</button><button onclick="refresh()">Refresh</button></p>
<h2>Clients</h2><table id="clients"></table>
<p><input id="cname" placeholder="name"><input id="ctoken" placeholder="token"><button onclick="addClient()">Add client</button></p>
<h2>Upstreams</h2><table id="ups"></table>
<h2>Logs</h2>
<p><select id="lclient"><option value="">all clients</option></select>
<select id="lup"><option value="">all upstreams</option></select>
<button onclick="loadLogs()">Load logs</button></p>
<pre id="logs"></pre>
<script>
const api = (p, o) => fetch(p, o).then(r => r.json());
function esc(s){return String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]))}
function refresh(){
 api('/api/state').then(s=>{
  document.getElementById('state').textContent='proxy: '+(s.proxy?'RUNNING':'STOPPED')+' | cloudflared: '+(s.cloudflared?'RUNNING':'STOPPED')+' | port: '+(s.port||'-')+' | tunnel: '+(s.tunnel||'-');
  document.getElementById('clients').innerHTML='<tr><th>name</th><th>token</th><th>upstream</th><th>protocol</th></tr>'+s.clients.map(c=>'<tr><td>'+esc(c.name)+'</td><td>'+esc(c.token)+'</td><td>'+esc(c.upstream)+'</td><td>'+esc(c.protocol)+'</td></tr>').join('');
  document.getElementById('ups').innerHTML='<tr><th>name</th><th>type</th><th>key</th><th>base url</th></tr>'+s.upstreams.map(u=>'<tr><td>'+esc(u.name)+'</td><td>'+esc(u.type)+'</td><td>'+esc(u.key)+'</td><td>'+esc(u.base_url)+'</td></tr>').join('');
  const lc=document.getElementById('lclient'), lu=document.getElementById('lup');
  lc.innerHTML='<option value="">all clients</option>'+s.clients.map(c=>'<option>'+esc(c.name)+'</option>').join('');
  lu.innerHTML='<option value="">all upstreams</option>'+s.upstreams.map(u=>'<option>'+esc(u.name)+'</option>').join('');
 });
}
function ctl(action){api('/api/control',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action})}).then(r=>{alert(r.output||r.error||'done');refresh()})}
function addClient(){const n=document.getElementById('cname').value,t=document.getElementById('ctoken').value;if(!n||!t)return;api('/api/token',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:n,token:t})}).then(r=>{alert(r.output||r.error||'done');refresh()})}
function loadLogs(){const c=document.getElementById('lclient').value,u=document.getElementById('lup').value;api('/api/logs?client='+encodeURIComponent(c)+'&upstream='+encodeURIComponent(u)).then(r=>document.getElementById('logs').textContent=(r.lines||[]).join('\\n'))}
refresh();setInterval(refresh,5000);
</script></body></html>`;

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${host}:${port}`);
  const token = uiToken();
  if (token && url.searchParams.get('token') !== token && req.headers.authorization !== `Bearer ${token}`) {
    res.writeHead(401); res.end('Unauthorized'); return;
  }
  res.setHeader('content-type', 'application/json');

  try {
    if (url.pathname === '/api/state') {
      const c = config();
      const ppid = readPid('proxy.pid');
      const cpid = readPid('cloudflared.pid');
      res.end(JSON.stringify({
        proxy: alive(ppid), cloudflared: alive(cpid),
        port: readPid('port'), tunnel: readPid('tunnel_url'),
        clients: Object.entries(c.clients || {}).map(([name, v]) => ({
          name, token: mask(v.token), upstream: v.upstream || '', protocol: v.protocol || '',
        })),
        upstreams: Object.entries(c.upstreams || {}).map(([name, v]) => ({
          name, type: v.type || '', key: mask(v.api_key), base_url: v.base_url || '',
        })),
      }));
      return;
    }

    if (url.pathname === '/api/logs') {
      const client = url.searchParams.get('client') || '';
      const upstream = url.searchParams.get('upstream') || '';
      const runId = readPid('runid');
      const file = path.join(LOGS, runId || '', 'proxy.jsonl');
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
          try { const r = JSON.parse(line); return `${r.ts} [${r.level}] ${r.msg}`; } catch { return line; }
        });
      }
      res.end(JSON.stringify({ lines }));
      return;
    }

    if (url.pathname === '/api/models') {
      const upstream = url.searchParams.get('upstream') || '';
      const refresh = url.searchParams.get('refresh') === '1';
      const args = ['models', '--json'];
      if (upstream) args.push('--upstream', upstream);
      if (refresh) args.push('--refresh');
      const result = await runCli(args);
      res.end(JSON.stringify({ output: result.output }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/control') {
      let body = ''; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body || '{}');
      const action = data.action === 'start' ? 'start' : 'stop';
      const result = await runCli([action, '--log-level', 'info']);
      res.end(JSON.stringify({ ok: result.ok, output: result.output }));
      return;
    }

    if (req.method === 'POST' && url.pathname === '/api/token') {
      let body = ''; for await (const chunk of req) body += chunk;
      const data = JSON.parse(body || '{}');
      const args = ['token', 'add', data.name, data.token];
      if (data.upstream) args.push('--upstream', data.upstream);
      if (data.protocol) args.push('--protocol', data.protocol);
      const result = await runCli(args);
      res.end(JSON.stringify({ ok: result.ok, output: result.output }));
      return;
    }

    if (req.method === 'GET' && url.pathname === '/') {
      res.setHeader('content-type', 'text/html; charset=utf-8');
      res.end(HTML);
      return;
    }

    res.writeHead(404); res.end(JSON.stringify({ error: 'Not found' }));
  } catch (e) {
    res.writeHead(500); res.end(JSON.stringify({ error: String(e.message || e) }));
  }
});

if (host !== '127.0.0.1' && !uiToken()) {
  console.error('[FATAL] Binding beyond localhost requires a UI token: ocproxy ui token set <value>');
  process.exit(1);
}

server.listen(port, host, () => {
  console.log(`ocproxy UI: http://${host}:${port}${uiToken() ? `?token=${uiToken()}` : ''}`);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
