const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => [...document.querySelectorAll(sel)];
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

if (location.search) history.replaceState(null, '', location.pathname);

let state = null;
let editingClient = null;
let editingUpstream = null;

/* ---------- theme ---------- */
const THEME_KEY = 'ocproxy-theme';
function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-toggle').textContent = theme === 'dark' ? '◐' : '◑';
  $('#s-theme').textContent = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
}
applyTheme(localStorage.getItem(THEME_KEY) || 'dark');
function toggleTheme() {
  const next = document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark';
  localStorage.setItem(THEME_KEY, next);
  applyTheme(next);
}

/* ---------- request helpers ---------- */
async function api(path, options = {}) {
  const res = await fetch(path, options);
  if (res.status === 401) { location.reload(); throw new Error('Unauthorized'); }
  const text = await res.text();
  try { return JSON.parse(text); } catch { return { output: text }; }
}
const jsonOpts = (method, body) => ({
  method,
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify(body),
});

function toast(message, error = false) {
  const el = $('#toast');
  el.textContent = message;
  el.classList.toggle('error', error);
  el.classList.add('show');
  clearTimeout(el._timer);
  el._timer = setTimeout(() => el.classList.remove('show'), 4200);
}

function confirmDialog(title, body) {
  return new Promise((resolve) => {
    $('#modal-title').textContent = title;
    $('#modal-body').textContent = body;
    $('#modal').hidden = false;
    const done = (value) => {
      $('#modal').hidden = true;
      $('#modal-ok').onclick = null;
      $('#modal-cancel').onclick = null;
      resolve(value);
    };
    $('#modal-ok').onclick = () => done(true);
    $('#modal-cancel').onclick = () => done(false);
  });
}

/* ---------- render ---------- */
function pill(el, on, text) {
  el.textContent = text;
  el.classList.toggle('on', on);
  el.classList.toggle('off', !on);
}

function fillSelect(el, items, allLabel, keep) {
  const value = keep ?? el.value;
  el.innerHTML = `<option value="">${allLabel}</option>` + items.map((v) => `<option value="${esc(v)}">${esc(v)}</option>`).join('');
  if (items.includes(value)) el.value = value;
}

function renderState(s) {
  state = s;
  pill($('#pill-proxy'), s.proxy, s.proxy ? 'proxy online' : 'proxy offline');
  pill($('#pill-tunnel'), s.cloudflared, s.cloudflared ? 'tunnel online' : 'tunnel offline');
  pill($('#pill-ui'), s.ui, s.ui ? 'ui online' : 'ui offline');
  $('#pill-run').textContent = s.runDir ? `logs/${s.runDir}` : 'no run';

  $('#ov-proxy').textContent = s.proxy ? 'RUNNING' : 'STOPPED';
  $('#ov-cf').textContent = s.cloudflared ? 'RUNNING' : 'STOPPED';
  $('#ov-ui').textContent = s.ui ? 'RUNNING' : 'STOPPED';
  $('#ov-url').textContent = s.tunnel ? `${s.tunnel}/openai/v1` : (s.port ? `http://127.0.0.1:${s.port}/openai/v1` : '—');

  $('#client-count').textContent = `${s.clients.length} configured`;
  $('#clients-table tbody').innerHTML = s.clients.length
    ? s.clients.map((c) => `<tr>
        <td>${esc(c.name)}</td><td><code>${esc(c.token)}</code></td>
        <td>${esc(c.upstream)}</td><td>${esc(c.protocol)}</td><td>${esc(c.rpm || '—')}</td>
        <td class="row-actions">
          <button class="btn small" data-edit-client="${esc(c.name)}">edit</button>
          <button class="btn small danger" data-del-client="${esc(c.name)}">delete</button>
        </td></tr>`).join('')
    : '<tr><td colspan="6" class="muted">No clients yet.</td></tr>';

  $('#up-count').textContent = `${s.upstreams.length} configured`;
  $('#ups-table tbody').innerHTML = s.upstreams.length
    ? s.upstreams.map((u) => `<tr>
        <td>${esc(u.name)}</td><td>${esc(u.type)}</td><td><code>${esc(u.key)}</code></td><td>${esc(u.baseUrl)}</td>
        <td class="row-actions">
          <button class="btn small" data-edit-up="${esc(u.name)}">edit</button>
          <button class="btn small danger" data-del-up="${esc(u.name)}">delete</button>
        </td></tr>`).join('')
    : '<tr><td colspan="5" class="muted">No upstreams yet.</td></tr>';

  const clientNames = s.clients.map((c) => c.name);
  const upNames = s.upstreams.map((u) => u.name);
  fillSelect($('#c-up'), upNames.length ? upNames : ['go'], 'select', s.upstreams.length ? s.upstreams[0].name : 'go');
  fillSelect($('#p-client'), clientNames, 'select client');
  fillSelect($('#p-up'), upNames, 'select upstream');
  fillSelect($('#log-client'), clientNames, 'all clients');
  fillSelect($('#log-up'), upNames, 'all upstreams');
  fillSelect($('#model-up'), upNames, 'all upstreams');
  fillSelect($('#log-run'), s.runs, 'current run');

  $('#tunnel-status').innerHTML = `
    <div class="status-item"><b>Mode</b>${esc(s.tunnelMode)}</div>
    <div class="status-item"><b>Tunnel</b>${esc(s.tunnelName || '—')}</div>
    <div class="status-item"><b>Hostname</b>${esc(s.hostname || '—')}</div>
    <div class="status-item"><b>Certificate</b>${s.certFound ? 'found' : 'missing'}</div>`;
  $('#t-name').value = s.tunnelName || '';
  $('#t-host').value = s.hostname || '';

  $('#s-token').placeholder = s.uiToken === '(not set)' ? 'generate or enter token' : 'replace UI token';
}

async function refresh() {
  try { renderState(await api('/api/state')); } catch (e) { /* handled */ }
}

/* ---------- actions ---------- */
async function control(action) {
  const r = await api('/api/control', jsonOpts('POST', { action }));
  toast(r.output?.trim().split('\n')[0] || `${action} done`, !r.ok);
  setTimeout(refresh, 600);
}

async function saveClient(e) {
  e.preventDefault();
  const body = {
    token: $('#c-token').value.trim(),
    upstream: $('#c-up').value,
    protocol: $('#c-proto').value,
    rpm: $('#c-rpm').value,
  };
  const name = $('#c-name').value.trim();
  const target = editingClient ? `/api/client/${encodeURIComponent(editingClient)}` : '/api/client';
  const r = await api(target, jsonOpts(editingClient ? 'PUT' : 'POST', { name, ...body }));
  toast(r.output?.trim() || 'client saved', !r.ok);
  editingClient = null;
  $('#client-form').reset();
  $('#c-cancel').hidden = true;
  refresh();
}

function editClient(name) {
  const c = state.clients.find((x) => x.name === name);
  if (!c) return;
  editingClient = name;
  $('#c-name').value = c.name;
  $('#c-token').value = '';
  $('#c-token').placeholder = 'leave blank to keep current token';
  $('#c-up').value = c.upstream;
  $('#c-proto').value = c.protocol;
  $('#c-rpm').value = c.rpm || '';
  $('#c-cancel').hidden = false;
  switchTab('clients');
}

async function deleteClient(name) {
  if (!await confirmDialog('Delete client', `Remove client '${name}'? Requests with its token will be rejected.`)) return;
  const r = await api(`/api/client/${encodeURIComponent(name)}`, { method: 'DELETE' });
  toast(r.output?.trim() || `deleted ${name}`, !r.ok);
  refresh();
}

async function saveUpstream(e) {
  e.preventDefault();
  const body = {
    type: $('#u-type').value,
    baseUrl: $('#u-url').value.trim(),
    apiKey: $('#u-key').value.trim(),
    session: $('#u-session').value.trim(),
    noSession: $('#u-no-session').checked,
  };
  const name = $('#u-name').value.trim();
  const target = editingUpstream ? `/api/upstream/${encodeURIComponent(editingUpstream)}` : '/api/upstream';
  const r = await api(target, jsonOpts(editingUpstream ? 'PUT' : 'POST', { name, ...body }));
  toast(r.output?.trim() || 'upstream saved', !r.ok);
  editingUpstream = null;
  $('#up-form').reset();
  $('#u-cancel').hidden = true;
  refresh();
}

function editUpstream(name) {
  const u = state.upstreams.find((x) => x.name === name);
  if (!u) return;
  editingUpstream = name;
  $('#u-name').value = u.name;
  $('#u-type').value = u.type;
  $('#u-url').value = u.baseUrl;
  $('#u-key').value = '';
  $('#u-key').placeholder = 'leave blank to keep current key';
  $('#u-session').value = '';
  $('#u-cancel').hidden = false;
  switchTab('upstreams');
}

async function deleteUpstream(name) {
  if (!await confirmDialog('Delete upstream', `Remove upstream '${name}'? Clients using it will fail until reassigned.`)) return;
  const r = await api(`/api/upstream/${encodeURIComponent(name)}`, { method: 'DELETE' });
  toast(r.output?.trim() || `deleted ${name}`, !r.ok);
  refresh();
}

async function savePolicy(scope) {
  const name = scope === 'client' ? $('#p-client').value : $('#p-up').value;
  if (!name) { toast('Select an item first', true); return; }
  const body = scope === 'client'
    ? { rpm: $('#p-rpm').value, allowed: $('#p-allow').value, denied: $('#p-deny').value, maxBody: $('#p-maxbody').value }
    : { rpm: $('#p-up-rpm').value, concurrency: $('#p-conc').value };
  const r = await api(`/api/policy/${scope}/${encodeURIComponent(name)}`, jsonOpts('PUT', body));
  toast(r.output?.trim() || 'policy saved', !r.ok);
  refresh();
}

async function tunnel(action) {
  const r = await api('/api/tunnel', jsonOpts('POST', {
    action,
    name: $('#t-name').value.trim(),
    hostname: $('#t-host').value.trim(),
  }));
  $('#t-output').textContent = r.output || '';
  toast(r.output?.trim().split('\n')[0] || `tunnel ${action}`, !r.ok);
  refresh();
}

async function loadLogs() {
  const q = new URLSearchParams({
    run: $('#log-run').value,
    file: $('#log-file').value,
    client: $('#log-client').value,
    upstream: $('#log-up').value,
  });
  const r = await api(`/api/logs?${q}`);
  $('#log-view').textContent = r.lines.map((l) => typeof l === 'string' ? l : `${l.ts} [${l.level}] ${l.msg}`).join('\n') || 'No log lines.';
}

async function clearLogs() {
  const run = $('#log-run').value || state.runDir;
  const file = $('#log-file').value;
  if (!await confirmDialog('Clear logs', `Empty '${file}' in logs/${run}? This cannot be undone.`)) return;
  const r = await api('/api/logs', jsonOpts('DELETE', { run, file, truncate: true }));
  toast(r.output?.trim() || 'logs cleared', !r.ok);
  loadLogs();
}

async function loadModels(force = false) {
  const q = new URLSearchParams({ upstream: $('#model-up').value });
  if (force) q.set('refresh', '1');
  const r = await api(`/api/models?${q}`);
  try {
    const data = JSON.parse(r.output.match(/\{[\s\S]*\}/)?.[0] || '{}');
    const rows = Object.entries(data).flatMap(([up, payload]) => (payload.data || []).map((m) => {
      const limit = m.limit || {};
      return `${up.padEnd(12)} ${String(m.id).padEnd(28)} ${String(limit.context || '').padEnd(8)} ${limit.output || ''}`;
    }));
    $('#model-view').textContent = rows.join('\n') || 'No models.';
  } catch { $('#model-view').textContent = r.output || 'No models.'; }
}

async function setUiToken(remove = false) {
  const r = await api('/api/ui-token', jsonOpts(remove ? 'DELETE' : 'POST', { token: $('#s-token').value.trim(), clear: remove }));
  toast(r.output?.trim() || 'UI token updated', !r.ok);
  $('#s-token').value = '';
  refresh();
}

/* ---------- wiring ---------- */
function switchTab(name) {
  $$('.tab').forEach((t) => t.classList.toggle('active', t.dataset.tab === name));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.id === `tab-${name}`));
}
$$('.tab').forEach((t) => t.addEventListener('click', () => switchTab(t.dataset.tab)));

$('#theme-toggle').onclick = toggleTheme;
$('#s-theme').onclick = toggleTheme;
$('#btn-start').onclick = () => control('start');
$('#btn-stop').onclick = () => control('stop');
$('#btn-restart').onclick = () => control('restart');
$('#btn-refresh').onclick = refresh;
$('#client-form').onsubmit = saveClient;
$('#c-cancel').onclick = () => { editingClient = null; $('#client-form').reset(); $('#c-cancel').hidden = true; };
$('#up-form').onsubmit = saveUpstream;
$('#u-cancel').onclick = () => { editingUpstream = null; $('#up-form').reset(); $('#u-cancel').hidden = true; };
$('#p-save-client').onclick = () => savePolicy('client');
$('#p-save-up').onclick = () => savePolicy('upstream');
$('#t-set').onclick = () => tunnel('set');
$('#t-clear').onclick = () => tunnel('clear');
$('#t-login').onclick = () => tunnel('login');
$('#t-check').onclick = () => tunnel('check');
$('#t-route').onclick = () => tunnel('route');
$('#log-load').onclick = loadLogs;
$('#log-clear').onclick = clearLogs;
$('#model-load').onclick = () => loadModels(false);
$('#model-refresh').onclick = () => loadModels(true);
$('#s-set').onclick = () => setUiToken(false);
$('#s-remove').onclick = () => setUiToken(true);

document.addEventListener('click', async (e) => {
  const editC = e.target.closest('[data-edit-client]');
  if (editC) return editClient(editC.dataset.editClient);
  const delC = e.target.closest('[data-del-client]');
  if (delC) return deleteClient(delC.dataset.delClient);
  const editU = e.target.closest('[data-edit-up]');
  if (editU) return editUpstream(editU.dataset.editUp);
  const delU = e.target.closest('[data-del-up]');
  if (delU) return deleteUpstream(delU.dataset.delUp);
});

refresh();
setInterval(refresh, 10000);
