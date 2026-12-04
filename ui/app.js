const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// The server normally strips ?token via redirect; clear it here too.
if (location.search) history.replaceState(null, '', location.pathname);

let state = null;

async function api(path, options = {}) {
  const res = await fetch(path, options);
  if (res.status === 401) { location.reload(); throw new Error('Unauthorized'); }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { output: text }; }
}

function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 4000);
}

function pill(el, on, text) {
  el.textContent = text;
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
}

function renderState(s) {
  state = s;
  pill($('#pill-proxy'), s.proxy, s.proxy ? 'proxy online' : 'proxy offline');
  pill($('#pill-tunnel'), s.cloudflared, s.cloudflared ? 'tunnel online' : 'tunnel offline');
  $('#pill-run').textContent = s.runDir ? `logs/${s.runDir}` : 'no run';
  $('#ov-proxy').textContent = s.proxy ? 'RUNNING' : 'STOPPED';
  $('#ov-cf').textContent = s.cloudflared ? 'RUNNING' : 'STOPPED';
  $('#ov-port').textContent = s.port || '—';
  $('#ov-url').textContent = s.tunnel ? `${s.tunnel}/openai/v1` : (s.port ? `http://127.0.0.1:${s.port}/openai/v1` : '—');

  $('#clients-table tbody').innerHTML = s.clients.length
    ? s.clients.map((c) => `<tr><td>${esc(c.name)}</td><td><code>${esc(c.token)}</code></td><td>${esc(c.upstream)}</td><td>${esc(c.protocol)}</td><td>${esc(c.rpm || '—')}</td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No clients yet.</td></tr>';

  $('#ups-table tbody').innerHTML = s.upstreams.length
    ? s.upstreams.map((u) => `<tr><td>${esc(u.name)}</td><td>${esc(u.type)}</td><td><code>${esc(u.key)}</code></td><td>${esc(u.baseUrl)}</td></tr>`).join('')
    : '<tr><td colspan="4" class="muted">No upstreams yet.</td></tr>';

  for (const id of ['#log-client', '#log-up', '#model-up']) {
    const el = $(id);
    const keep = el.value;
    const all = id === '#model-up' ? '<option value="">all upstreams</option>' : '<option value="">all</option>';
    const items = id === '#model-up' || id === '#log-up'
      ? s.upstreams.map((u) => u.name)
      : s.clients.map((c) => c.name);
    el.innerHTML = all + items.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join('');
    if (items.includes(keep)) el.value = keep;
  }

  $('#t-name').value = s.tunnelName || '';
  $('#t-host').value = s.hostname || '';
}

async function refresh() {
  try { renderState(await api('/api/state')); } catch (e) { /* toast handled */ }
}

async function control(action) {
  const r = await api('/api/control', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ action }),
  });
  toast(r.output?.trim().split('\n')[0] || `${action} done`, !r.ok);
  refresh();
}

async function addClient(e) {
  e.preventDefault();
  const body = {
    name: $('#c-name').value.trim(),
    token: $('#c-token').value.trim(),
    upstream: $('#c-up').value.trim(),
    protocol: $('#c-proto').value.trim(),
  };
  const r = await api('/api/token', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  toast(r.output?.trim() || 'client added', !r.ok);
  e.target.reset();
  refresh();
}

async function setTunnel(clear) {
  const r = await api('/api/tunnel', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(clear ? { clear: true } : { name: $('#t-name').value.trim(), hostname: $('#t-host').value.trim() }),
  });
  toast(r.output?.trim() || 'tunnel updated', !r.ok);
  refresh();
}

async function loadLogs() {
  const q = new URLSearchParams({
    client: $('#log-client').value,
    upstream: $('#log-up').value,
    kind: $('#log-kind').value,
  });
  const r = await api(`/api/logs?${q}`);
  $('#log-view').textContent = r.lines.map((line) => typeof line === 'string' ? line : `${line.ts} [${line.level}] ${line.msg}`).join('\n') || 'No log lines.';
}

async function loadModels(refreshCache = false) {
  const q = new URLSearchParams({ upstream: $('#model-up').value });
  if (refreshCache) q.set('refresh', '1');
  const r = await api(`/api/models?${q}`);
  try {
    const data = JSON.parse(r.output.match(/\{[\s\S]*\}/)?.[0] || '{}');
    const rows = Object.entries(data).flatMap(([up, payload]) => (payload.data || []).map((m) => {
      const limit = m.limit || {};
      return { up, id: m.id, ctx: limit.context, out: limit.output };
    }));
    $('#model-view').textContent = rows.map((r2) => `${r2.up.padEnd(12)} ${String(r2.id).padEnd(28)} ${String(r2.ctx || '').padEnd(8)} ${r2.out || ''}`).join('\n') || 'No models.';
  } catch {
    $('#model-view').textContent = r.output || 'No models.';
  }
}

for (const tab of $$('.tab')) {
  tab.addEventListener('click', () => {
    $$('.tab').forEach((t) => t.classList.remove('active'));
    $$('.panel').forEach((p) => p.classList.remove('active'));
    tab.classList.add('active');
    $(`#tab-${tab.dataset.tab}`).classList.add('active');
  });
}

$('#btn-start').onclick = () => control('start');
$('#btn-stop').onclick = () => control('stop');
$('#btn-refresh').onclick = refresh;
$('#client-form').onsubmit = addClient;
$('#t-set').onclick = () => setTunnel(false);
$('#t-clear').onclick = () => setTunnel(true);
$('#log-load').onclick = loadLogs;
$('#model-load').onclick = () => loadModels(false);
$('#model-refresh').onclick = () => loadModels(true);

refresh();
setInterval(refresh, 8000);
