import { useEffect, useState } from 'react';
import { api, jsonOpts } from './api.js';
import { useApp } from './App.jsx';

const escClass = (v) => String(v || '').replace(/[^A-Za-z0-9_-]/g, '_');

export function Overview() {
  const { state } = useApp();
  const base = state?.tunnel ? `${state.tunnel}/openai/v1` : (state?.port ? `http://127.0.0.1:${state.port}/openai/v1` : 'unknown — check logs/run or restart');
  return (
    <div className="grid">
      <div className="card"><div className="card-label">Proxy</div><div className="card-value">{state?.proxy ? 'RUNNING' : 'STOPPED'}</div></div>
      <div className="card"><div className="card-label">Cloudflared</div><div className="card-value">{state?.cloudflared ? 'RUNNING' : 'STOPPED'}</div></div>
      <div className="card"><div className="card-label">UI</div><div className="card-value">{state?.ui ? 'RUNNING' : 'STOPPED'}</div></div>
      <div className="card wide">
        <div className="card-label">Cursor base URL</div>
        <code className="code">{base}</code>
        <p className="muted">API key = the token of any configured client.</p>
      </div>
    </div>
  );
}

export function Clients() {
  const { state, refresh, api: request, notify, ask } = useApp();
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', token: '', upstreams: ['go'], protocol: 'openai', rpm: '' });

  useEffect(() => {
    if (state?.upstreams?.length && (!form.upstreams || !form.upstreams.length)) {
      setForm((f) => ({ ...f, upstreams: [state.upstreams[0].name] }));
    }
  }, [state?.upstreams]);

  const submit = async (e) => {
    e.preventDefault();
    const body = { ...form };
    const url = editing ? `/api/client/${encodeURIComponent(editing)}` : '/api/client';
    const r = await request(url, jsonOpts(editing ? 'PUT' : 'POST', body));
    notify(r.output?.trim() || 'client saved', !r.ok);
    setEditing(null);
    setForm({ name: '', token: '', upstreams: [state?.upstreams?.[0]?.name || 'go'], protocol: 'openai', rpm: '' });
    refresh();
  };

  const edit = (c) => {
    setEditing(c.name);
    setForm({ name: c.name, token: '', upstreams: c.upstreams?.length ? c.upstreams : [c.upstream], protocol: c.protocol, rpm: c.rpm || '' });
  };

  const remove = async (name) => {
    if (!await ask('Delete client', `Remove '${name}'? Its token will stop working.`)) return;
    const r = await request(`/api/client/${encodeURIComponent(name)}`, { method: 'DELETE' });
    notify(r.output?.trim() || 'client deleted', !r.ok);
    refresh();
  };

  return (
    <div className="card">
      <h2>Clients <span className="muted">· {(state?.clients || []).length}</span></h2>
      <p className="muted">Select multiple upstreams: the first one whose catalog contains the model wins. Force one with <code>&lt;upstream&gt;:&lt;model&gt;</code>; <code>&lt;upstream&gt;-&lt;model&gt;</code> aliases are stripped automatically.</p>
      <table>
        <thead><tr><th>Name</th><th>Token</th><th>Upstream</th><th>Protocol</th><th>RPM</th><th></th></tr></thead>
        <tbody>
          {(state?.clients || []).map((c) => (
            <tr key={c.name}>
              <td>{c.name}</td><td><code>{c.token}</code></td><td>{(c.upstreams || [c.upstream]).join(', ')}</td><td>{c.protocol}</td><td>{c.rpm || '—'}</td>
              <td className="row-actions">
                <button className="btn small" onClick={() => edit(c)}>edit</button>
                <button className="btn small danger" onClick={() => remove(c.name)}>delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="inline-form" onSubmit={submit}>
        <input placeholder="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <input placeholder={editing ? 'leave blank to keep token' : 'secret token'} required={!editing} value={form.token} onChange={(e) => setForm({ ...form, token: e.target.value })} />
        <select
          multiple
          size={Math.min(4, Math.max(2, (state?.upstreams || []).length))}
          value={form.upstreams}
          onChange={(e) => setForm({ ...form, upstreams: [...e.target.selectedOptions].map((o) => o.value) })}
          title="Multiple upstreams: first matching model wins, or use <upstream>:<model>"
        >
          {(state?.upstreams || []).map((u) => <option key={u.name}>{u.name}</option>)}
        </select>
        <select value={form.protocol} onChange={(e) => setForm({ ...form, protocol: e.target.value })}>
          <option>openai</option><option>anthropic</option><option>google</option>
        </select>
        <input type="number" min="0" placeholder="rpm" value={form.rpm} onChange={(e) => setForm({ ...form, rpm: e.target.value })} />
        <button className="btn primary" type="submit">{editing ? 'Update' : 'Add'} client</button>
        {editing && <button className="btn ghost" type="button" onClick={() => { setEditing(null); setForm({ name: '', token: '', upstreams: ['go'], protocol: 'openai', rpm: '' }); }}>Cancel</button>}
      </form>
    </div>
  );
}

export function Upstreams() {
  const { state, refresh, api: request, notify, ask } = useApp();
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ name: '', type: 'opencode-go', baseUrl: '', apiKey: '', session: '', noSession: false });

  const submit = async (e) => {
    e.preventDefault();
    const url = editing ? `/api/upstream/${encodeURIComponent(editing)}` : '/api/upstream';
    const r = await request(url, jsonOpts(editing ? 'PUT' : 'POST', form));
    notify(r.output?.trim() || 'upstream saved', !r.ok);
    setEditing(null);
    setForm({ name: '', type: 'opencode-go', baseUrl: '', apiKey: '', session: '', noSession: false });
    refresh();
  };

  const edit = (u) => {
    setEditing(u.name);
    setForm({ name: u.name, type: u.type, baseUrl: u.baseUrl, apiKey: '', session: '', noSession: false });
  };

  const remove = async (name) => {
    if (!await ask('Delete upstream', `Remove '${name}'? Clients pointing at it will fail.`)) return;
    const r = await request(`/api/upstream/${encodeURIComponent(name)}`, { method: 'DELETE' });
    notify(r.output?.trim() || 'upstream deleted', !r.ok);
    refresh();
  };

  return (
    <div className="card">
      <h2>Upstreams <span className="muted">· {(state?.upstreams || []).length}</span></h2>
      <table>
        <thead><tr><th>Name</th><th>Type</th><th>Key</th><th>Base URL</th><th></th></tr></thead>
        <tbody>
          {(state?.upstreams || []).map((u) => (
            <tr key={u.name}>
              <td>{u.name}</td><td>{u.type}</td><td><code>{u.key}</code></td><td>{u.baseUrl}</td>
              <td className="row-actions">
                <button className="btn small" onClick={() => edit(u)}>edit</button>
                <button className="btn small danger" onClick={() => remove(u.name)}>delete</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <form className="inline-form" onSubmit={submit}>
        <input placeholder="name" required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
        <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })}>
          <option>opencode-go</option><option>opencode-console</option><option>openai</option>
          <option>anthropic</option><option>google</option><option>openai-compatible</option>
        </select>
        <input placeholder="base URL (optional)" value={form.baseUrl} onChange={(e) => setForm({ ...form, baseUrl: e.target.value })} />
        <input placeholder={editing ? 'keep current key' : 'API key'} value={form.apiKey} onChange={(e) => setForm({ ...form, apiKey: e.target.value })} />
        <input placeholder="session id" value={form.session} onChange={(e) => setForm({ ...form, session: e.target.value })} />
        <label className="check"><input type="checkbox" checked={form.noSession} onChange={(e) => setForm({ ...form, noSession: e.target.checked })} /> no session</label>
        <button className="btn primary" type="submit">{editing ? 'Update' : 'Add'} upstream</button>
        {editing && <button className="btn ghost" type="button" onClick={() => setEditing(null)}>Cancel</button>}
      </form>
    </div>
  );
}

export function Policies() {
  const { state, api: request, notify, refresh } = useApp();
  const [client, setClient] = useState('');
  const [up, setUp] = useState('');
  const [c, setC] = useState({ rpm: '', allowed: '', denied: '', maxBody: '' });
  const [u, setU] = useState({ rpm: '', concurrency: '' });

  const saveClient = async () => {
    if (!client) return notify('Select a client', true);
    const r = await request(`/api/policy/client/${encodeURIComponent(client)}`, jsonOpts('PUT', c));
    notify(r.output?.trim() || 'policy saved', !r.ok);
    refresh();
  };
  const saveUp = async () => {
    if (!up) return notify('Select an upstream', true);
    const r = await request(`/api/policy/upstream/${encodeURIComponent(up)}`, jsonOpts('PUT', u));
    notify(r.output?.trim() || 'policy saved', !r.ok);
    refresh();
  };

  return (
    <div className="grid two">
      <div className="card">
        <h2>Client policy</h2>
        <select value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="">select client</option>
          {(state?.clients || []).map((x) => <option key={x.name}>{x.name}</option>)}
        </select>
        <div className="inline-form">
          <input type="number" min="0" placeholder="rpm" value={c.rpm} onChange={(e) => setC({ ...c, rpm: e.target.value })} />
          <input placeholder="allowed models (comma)" value={c.allowed} onChange={(e) => setC({ ...c, allowed: e.target.value })} />
          <input placeholder="denied models (comma)" value={c.denied} onChange={(e) => setC({ ...c, denied: e.target.value })} />
          <input type="number" min="0" placeholder="max body bytes" value={c.maxBody} onChange={(e) => setC({ ...c, maxBody: e.target.value })} />
        </div>
        <button className="btn primary save-row" onClick={saveClient}>Save client policy</button>
      </div>
      <div className="card">
        <h2>Upstream policy</h2>
        <select value={up} onChange={(e) => setUp(e.target.value)}>
          <option value="">select upstream</option>
          {(state?.upstreams || []).map((x) => <option key={x.name}>{x.name}</option>)}
        </select>
        <div className="inline-form">
          <input type="number" min="0" placeholder="rpm" value={u.rpm} onChange={(e) => setU({ ...u, rpm: e.target.value })} />
          <input type="number" min="0" placeholder="concurrency" value={u.concurrency} onChange={(e) => setU({ ...u, concurrency: e.target.value })} />
        </div>
        <button className="btn primary save-row" onClick={saveUp}>Save upstream policy</button>
      </div>
    </div>
  );
}

export function Tunnel() {
  const { state, api: request, notify, refresh } = useApp();
  const [name, setName] = useState('');
  const [hostname, setHostname] = useState('');
  const [output, setOutput] = useState('');

  useEffect(() => { setName(state?.tunnelName || ''); setHostname(state?.hostname || ''); }, [state?.tunnelName, state?.hostname]);

  const action = async (act) => {
    const r = await request('/api/tunnel', jsonOpts('POST', { action: act, name, hostname }));
    setOutput(r.output || '');
    notify(r.output?.trim().split('\n')[0] || `tunnel ${act}`, !r.ok);
    refresh();
  };

  return (
    <div className="card">
      <h2>Cloudflared tunnel</h2>
      <p className="muted">Quick tunnels are random. A custom URL needs a named tunnel and a domain managed by the logged-in Cloudflare account. DNS is not automatic — use Route DNS.</p>
      <div className="status-grid">
        <div className="status-item"><b>Mode</b>{state?.tunnelMode}</div>
        <div className="status-item"><b>Tunnel</b>{state?.tunnelName || '—'}</div>
        <div className="status-item"><b>Hostname</b>{state?.hostname || '—'}</div>
        <div className="status-item"><b>Certificate</b>{state?.certFound ? 'found' : 'missing'}</div>
      </div>
      <div className="inline-form">
        <input placeholder="tunnel name (e.g. oc-proxy)" value={name} onChange={(e) => setName(e.target.value)} />
        <input placeholder="https://oc.example.com" value={hostname} onChange={(e) => setHostname(e.target.value)} />
        <button className="btn primary" onClick={() => action('use')}>Use / create tunnel</button>
        <button className="btn" onClick={() => action('route')}>Route DNS</button>
        <button className="btn" onClick={() => action('list')}>List tunnels</button>
      </div>
      <div className="inline-form">
        <button className="btn" onClick={() => action('login')}>Login</button>
        <button className="btn" onClick={() => action('check')}>Check account</button>
        <button className="btn ghost" onClick={() => action('clear')}>Use quick tunnel</button>
      </div>
      <pre className="log-view short">{output}</pre>
    </div>
  );
}

export function Logs() {
  const { state, api: request, notify, ask } = useApp();
  const [run, setRun] = useState('');
  const [file, setFile] = useState('proxy.jsonl');
  const [client, setClient] = useState('');
  const [up, setUp] = useState('');
  const [lines, setLines] = useState([]);

  const load = async () => {
    const q = new URLSearchParams({ run, file, client, upstream: up });
    const r = await request(`/api/logs?${q}`);
    setLines(r.lines || []);
  };

  const clear = async () => {
    const target = run || state?.runDir;
    if (!await ask('Clear logs', `Empty '${file}' in logs/${target}? This cannot be undone.`)) return;
    const r = await request('/api/logs', jsonOpts('DELETE', { run: target, file, truncate: true }));
    notify(r.output?.trim() || 'logs cleared', !r.ok);
    load();
  };

  return (
    <div className="card">
      <div className="inline-form">
        <select value={run} onChange={(e) => setRun(e.target.value)}>
          <option value="">current run</option>
          {(state?.runs || []).map((r) => <option key={r}>{r}</option>)}
        </select>
        <select value={file} onChange={(e) => setFile(e.target.value)}>
          <option>proxy.jsonl</option><option>proxy.log</option><option>cloudflared.log</option><option>errors.log</option>
        </select>
        <select value={client} onChange={(e) => setClient(e.target.value)}>
          <option value="">all clients</option>
          {(state?.clients || []).map((c) => <option key={c.name}>{c.name}</option>)}
        </select>
        <select value={up} onChange={(e) => setUp(e.target.value)}>
          <option value="">all upstreams</option>
          {(state?.upstreams || []).map((u) => <option key={u.name}>{u.name}</option>)}
        </select>
        <button className="btn primary" onClick={load}>Load</button>
        <button className="btn danger" onClick={clear}>Clear file</button>
      </div>
      <pre className="log-view">{lines.map((l) => typeof l === 'string' ? l : `${l.ts} [${l.level}] ${l.msg}`).join('\n') || 'No log lines.'}</pre>
    </div>
  );
}

export function Models() {
  const { state, api: request } = useApp();
  const [upstream, setUpstream] = useState('');
  const [text, setText] = useState('');
  const load = async (refreshCache = false) => {
    const q = new URLSearchParams({ upstream });
    if (refreshCache) q.set('refresh', '1');
    const r = await request(`/api/models?${q}`);
    try {
      const data = JSON.parse(r.output.match(/\{[\s\S]*\}/)?.[0] || '{}');
      const rows = Object.entries(data).flatMap(([up, payload]) => (payload.data || []).map((m) => (
        `${up.padEnd(12)} ${String(m.id).padEnd(28)} ${String(m.limit?.context || '').padEnd(8)} ${m.limit?.output || ''}`
      )));
      setText(rows.join('\n') || 'No models.');
    } catch { setText(r.output || 'No models.'); }
  };
  return (
    <div className="card">
      <div className="inline-form">
        <select value={upstream} onChange={(e) => setUpstream(e.target.value)}>
          <option value="">all upstreams</option>
          {(state?.upstreams || []).map((u) => <option key={u.name}>{u.name}</option>)}
        </select>
        <button className="btn primary" onClick={() => load(false)}>Load models</button>
        <button className="btn" onClick={() => load(true)}>Refresh cache</button>
      </div>
      <pre className="log-view">{text}</pre>
    </div>
  );
}

export function Settings() {
  const { api: request, notify, refresh, theme, setTheme } = useApp();
  const [token, setToken] = useState('');
  const set = async () => {
    const r = await request('/api/ui-token', jsonOpts('POST', { token }));
    notify(r.output?.trim() || 'UI token saved', !r.ok);
    setToken('');
    refresh();
  };
  const remove = async () => {
    const r = await request('/api/ui-token', { method: 'DELETE' });
    notify(r.output?.trim() || 'UI token removed', !r.ok);
    refresh();
  };
  return (
    <div className="card">
      <h2>UI access</h2>
      <p className="muted">The <code>?token=...</code> link is consumed once and replaced with an HttpOnly cookie. Tokens always get the <code>ui_</code> prefix.</p>
      <div className="inline-form">
        <input placeholder="new UI token" value={token} onChange={(e) => setToken(e.target.value)} />
        <button className="btn primary" onClick={set}>Set token</button>
        <button className="btn danger" onClick={remove}>Remove token</button>
      </div>
      <div className="inline-form">
        <button className="btn ghost" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
          Switch to {theme === 'dark' ? 'light' : 'dark'} theme
        </button>
      </div>
    </div>
  );
}
