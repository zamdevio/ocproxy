import { Component, type ReactNode, Suspense, lazy, useCallback, useEffect, useState } from 'react';
import { Badge, DataTable, EmptyState } from './kitchen';
import { Shell, useShell } from './shell';

type Tab =
  | 'overview'
  | 'clients'
  | 'upstreams'
  | 'config'
  | 'nodes'
  | 'egress'
  | 'models'
  | 'logs'
  | 'usage'
  | 'context'
  | 'playground'
  | 'policies'
  | 'expose'
  | 'settings';

interface Status {
  version: string;
  platform: string;
  paths: Record<string, string>;
  services: Array<{ name: string; running: boolean; pid: number | null; port: number | null }>;
}

interface Totals {
  requests: number;
  errors: number;
  ms: number;
  bytesIn: number;
  bytesOut: number;
}

interface Usage {
  totals: Totals;
  byClient: Record<string, Totals>;
  byUpstream: Record<string, Totals>;
}

interface NodeRow {
  name: string;
  url: string;
  enabled: boolean;
  usedToday: number;
  softCap: number;
}

const TABS: Tab[] = [
  'overview',
  'clients',
  'upstreams',
  'config',
  'nodes',
  'egress',
  'models',
  'logs',
  'usage',
  'context',
];
const SERVICES = ['proxy', 'gateway', 'cloudflared'];

function checkAuth(res: Response): void {
  // An expired or revoked dashboard session: back to the login page with a
  // notice instead of leaving the SPA on a wall of failed requests.
  if (res.status === 401 && !location.pathname.startsWith('/login')) {
    location.href = '/login?expired=1';
  }
}

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin' });
  checkAuth(res);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

async function sendJson<T>(method: 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const session = await getJson<{ csrf: string }>('/api/session');
  const res = await fetch(path, {
    method,
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-ocproxy-csrf': session.csrf },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  checkAuth(res);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

const postJson = <T,>(path: string, body: unknown) => sendJson<T>('POST', path, body);

type Theme = 'system' | 'dark' | 'light';
const THEME_ORDER: Theme[] = ['system', 'dark', 'light'];

function useTheme(): [Theme, () => void] {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('ocproxy-theme') as Theme | null) ?? 'system');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('ocproxy-theme', theme);
  }, [theme]);
  return [
    theme,
    () => setTheme((value) => THEME_ORDER[(THEME_ORDER.indexOf(value) + 1) % THEME_ORDER.length] as Theme),
  ];
}

function ServiceCard({
  service,
  onAction,
}: {
  service: Status['services'][number];
  onAction: (name: string, action: 'start' | 'stop') => void;
}) {
  const controllable = service.name === 'proxy' || service.name === 'gateway';
  return (
    <div className="card">
      <div className="card-title">
        <span className={service.running ? 'dot on' : 'dot'} />
        {service.name}
      </div>
      <div className="muted">{service.running ? `pid ${service.pid} · :${service.port}` : 'stopped'}</div>
      {controllable && (
        <div className="row">
          <button type="button" onClick={() => onAction(service.name, 'start')} disabled={service.running}>
            start
          </button>
          <button type="button" onClick={() => onAction(service.name, 'stop')} disabled={!service.running}>
            stop
          </button>
        </div>
      )}
    </div>
  );
}

function Overview({ status, refresh }: { status: Status | null; refresh: () => void }) {
  const { toast } = useShell();
  const act = async (name: string, action: 'start' | 'stop') => {
    try {
      const result = await postJson<{ exitCode: number; stdout: string; stderr: string }>('/api/service', {
        name,
        action,
      });
      toast(
        result.exitCode === 0 ? `${action} ${name}: ok` : `${action} ${name}: ${result.stderr || 'failed'}`,
        result.exitCode === 0 ? 'ok' : 'error',
      );
    } catch (e) {
      toast(String((e as Error).message), 'error');
    }
    refresh();
  };
  return (
    <section>
      <div className="cards">
        {(status?.services ?? SERVICES.map((name) => ({ name, running: false, pid: null, port: null }))).map(
          (service) => (
            <ServiceCard key={service.name} service={service} onAction={act} />
          ),
        )}
      </div>
      {status && (
        <>
          <h3>Paths</h3>
          <table>
            <tbody>
              {Object.entries(status.paths).map(([name, dir]) => (
                <tr key={name}>
                  <th>{name}</th>
                  <td className="mono">{dir}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="muted">
            ocproxy {status.version} · {status.platform}
          </p>
        </>
      )}
    </section>
  );
}

function JsonPanel({ title, value }: { title: string; value: unknown }) {
  if (value === null) return <p className="muted">loading {title}…</p>;
  return <pre className="panel">{JSON.stringify(value, null, 2)}</pre>;
}

function Nodes() {
  const { confirm, toast } = useShell();
  const [nodes, setNodes] = useState<NodeRow[] | null>(null);
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const load = useCallback(() => {
    getJson<{ nodes: NodeRow[] }>('/api/nodes')
      .then((data) => setNodes(data.nodes))
      .catch(() => setNodes([]));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name || !url) return;
    await postJson('/api/nodes', { name, url });
    setName('');
    setUrl('');
    load();
  };

  const remove = async (target: string) => {
    if (!(await confirm(`Remove node ${target}?`))) return;
    const session = await getJson<{ csrf: string }>('/api/session');
    await fetch(`/api/nodes/${encodeURIComponent(target)}`, {
      method: 'DELETE',
      headers: { 'x-ocproxy-csrf': session.csrf },
    });
    toast(`removed ${target}`);
    load();
  };

  return (
    <section>
      <form className="row" onSubmit={add}>
        <input aria-label="node name" placeholder="name" value={name} onChange={(e) => setName(e.target.value)} />
        <input
          aria-label="node url"
          placeholder="http://host:7410"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button type="submit">add node</button>
      </form>
      {!nodes ? (
        <p className="muted">loading nodes…</p>
      ) : nodes.length === 0 ? (
        <p className="muted">No nodes yet.</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th>name</th>
              <th>url</th>
              <th>enabled</th>
              <th>used</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {nodes.map((node) => (
              <tr key={node.name}>
                <td>{node.name}</td>
                <td className="mono">{node.url}</td>
                <td>{node.enabled ? 'yes' : 'no'}</td>
                <td>
                  {node.usedToday}/{node.softCap}
                </td>
                <td>
                  <button type="button" onClick={() => remove(node.name)}>
                    remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

function Clients() {
  const { confirm, toast } = useShell();
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [name, setName] = useState('');
  const [fresh, setFresh] = useState<{ name: string; token: string } | null>(null);
  const load = useCallback(() => {
    getJson<Record<string, unknown>>('/api/config')
      .then(setConfig)
      .catch(() => setConfig({}));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const csrfToken = async () => (await getJson<{ csrf: string }>('/api/session')).csrf;
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name) return;
    const created = await postJson<{ name: string; token: string }>('/api/clients', { name });
    setFresh(created);
    toast(`created ${created.name}`);
    setName('');
    load();
  };
  const remove = async (target: string) => {
    if (!(await confirm(`Remove client ${target}? Its token stops working.`))) return;
    const token = await csrfToken();
    await fetch(`/api/clients/${encodeURIComponent(target)}`, {
      method: 'DELETE',
      headers: { 'x-ocproxy-csrf': token },
    });
    toast(`removed ${target}`);
    load();
  };
  const rotate = async (target: string) => {
    const token = await csrfToken();
    const res = await fetch(`/api/clients/${encodeURIComponent(target)}/rotate`, {
      method: 'POST',
      headers: { 'x-ocproxy-csrf': token },
    });
    const data = (await res.json()) as { token: string };
    setFresh({ name: target, token: data.token });
    toast(`rotated ${target}`);
    load();
  };

  const clients = Object.entries(
    (config?.clients ?? {}) as Record<string, { token_prefix?: string; expires_at?: string }>,
  );
  return (
    <section>
      <form className="row" onSubmit={add}>
        <input
          aria-label="client name"
          placeholder="client name"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <button type="submit">add client</button>
      </form>
      {fresh && (
        <div className="card" style={{ marginTop: 12 }}>
          <div className="card-title">token for {fresh.name} (shown once)</div>
          <p className="mono">{fresh.token}</p>
          <button type="button" onClick={() => navigator.clipboard.writeText(fresh.token)}>
            copy
          </button>
        </div>
      )}
      <table>
        <thead>
          <tr>
            <th>name</th>
            <th>prefix</th>
            <th>expires</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {clients.map(([clientName, client]) => (
            <tr key={clientName}>
              <td>{clientName}</td>
              <td className="mono">{client.token_prefix ?? '-'}</td>
              <td>{client.expires_at ?? 'never'}</td>
              <td className="row">
                <button type="button" onClick={() => rotate(clientName)}>
                  rotate
                </button>
                <button type="button" className="danger" onClick={() => remove(clientName)}>
                  remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Upstreams() {
  const { confirm, toast } = useShell();
  const [config, setConfig] = useState<Record<string, any> | null>(null);
  const [form, setForm] = useState({ name: '', type: 'openai-compatible', base_url: '', api_key: '' });
  const load = useCallback(() => {
    getJson<Record<string, any>>('/api/config')
      .then(setConfig)
      .catch(() => setConfig({}));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const csrfToken = async () => (await getJson<{ csrf: string }>('/api/session')).csrf;
  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!form.name) return;
    await postJson('/api/upstreams', form);
    toast(`added ${form.name}`);
    setForm({ name: '', type: 'openai-compatible', base_url: '', api_key: '' });
    load();
  };
  const remove = async (target: string) => {
    if (!(await confirm(`Remove upstream ${target}?`))) return;
    await fetch(`/api/upstreams/${encodeURIComponent(target)}`, {
      method: 'DELETE',
      headers: { 'x-ocproxy-csrf': await csrfToken() },
    });
    toast(`removed ${target}`);
    load();
  };
  const makeDefault = async (target: string) => {
    await fetch(`/api/upstreams/${encodeURIComponent(target)}/default`, {
      method: 'POST',
      headers: { 'x-ocproxy-csrf': await csrfToken() },
    });
    toast(`default upstream is ${target}`);
    load();
  };

  const upstreams = Object.entries((config?.upstreams ?? {}) as Record<string, { type: string; base_url?: string }>);
  return (
    <section>
      <form className="row" onSubmit={add}>
        <input
          aria-label="upstream name"
          placeholder="name"
          value={form.name}
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
        <select
          aria-label="upstream type"
          value={form.type}
          onChange={(e) => setForm({ ...form, type: e.target.value })}
        >
          {[
            'opencode-free',
            'opencode-go',
            'opencode-console',
            'openai',
            'anthropic',
            'google',
            'openai-compatible',
          ].map((type) => (
            <option key={type}>{type}</option>
          ))}
        </select>
        <input
          aria-label="base url"
          placeholder="base url (optional)"
          value={form.base_url}
          onChange={(e) => setForm({ ...form, base_url: e.target.value })}
        />
        <input
          aria-label="api key"
          type="password"
          placeholder="api key"
          value={form.api_key}
          onChange={(e) => setForm({ ...form, api_key: e.target.value })}
        />
        <button type="submit">add upstream</button>
      </form>
      <table>
        <thead>
          <tr>
            <th>name</th>
            <th>type</th>
            <th>base</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {upstreams.map(([name, upstream]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{upstream.type}</td>
              <td className="mono">{upstream.base_url ?? '-'}</td>
              <td className="row">
                <button type="button" onClick={() => makeDefault(name)} disabled={config?.defaults?.upstream === name}>
                  default
                </button>
                <button type="button" className="danger" onClick={() => remove(name)}>
                  remove
                </button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

function Models() {
  const [models, setModels] = useState<Record<string, string[]> | null>(null);
  useEffect(() => {
    getJson<{ models: Record<string, string[]> }>('/api/models')
      .then((data) => setModels(data.models))
      .catch(() => setModels({}));
  }, []);
  if (!models) return <p className="muted">loading models…</p>;
  const entries = Object.entries(models);
  if (entries.length === 0) {
    return <EmptyState title="No cached catalogs" hint="Run `ocproxy models --refresh` to discover upstream models." />;
  }
  return (
    <>
      {entries.map(([upstream, ids]) => (
        <section key={upstream}>
          <h3>{upstream}</h3>
          <div className="row">
            {ids.map((id) => (
              <Badge key={id}>{id}</Badge>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

function Egress() {
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    getJson<Record<string, unknown>>('/api/config')
      .then(setConfig)
      .catch(() => setConfig({}));
  }, []);
  const list = String(config?.egress ?? 'direct')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
  return <DataTable head={['#', 'egress']} rows={list.map((url, index) => ({ '#': String(index), egress: url }))} />;
}

function Logs() {
  const [name, setName] = useState('proxy');
  const [lines, setLines] = useState<string[]>([]);
  const load = useCallback(() => {
    getJson<{ lines: string[] }>(`/api/logs?name=${name}&lines=300`).then((data) => setLines(data.lines));
  }, [name]);
  useEffect(() => {
    load();
  }, [load]);
  return (
    <section>
      <div className="row">
        <select value={name} onChange={(e) => setName(e.target.value)}>
          {SERVICES.map((service) => (
            <option key={service}>{service}</option>
          ))}
        </select>
        <button type="button" onClick={load}>
          refresh
        </button>
      </div>
      <pre className="panel logs">{lines.join('\n') || '(empty)'}</pre>
    </section>
  );
}

function Usage() {
  const [usage, setUsage] = useState<Usage | null>(null);
  useEffect(() => {
    getJson<Usage>('/api/usage')
      .then(setUsage)
      .catch(() => setUsage(null));
  }, []);
  if (!usage) return <p className="muted">loading usage…</p>;
  return (
    <section>
      <p>
        {usage.totals.requests} requests · {usage.totals.errors} errors · in{' '}
        {(usage.totals.bytesIn / 1048576).toFixed(1)}M · out {(usage.totals.bytesOut / 1048576).toFixed(1)}M
      </p>
      <h3>By client</h3>
      <table>
        <thead>
          <tr>
            <th>name</th>
            <th>requests</th>
            <th>errors</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(usage.byClient).map(([name, totals]) => (
            <tr key={name}>
              <td>{name}</td>
              <td>{totals.requests}</td>
              <td>{totals.errors}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

interface ContextConfig {
  configured: boolean;
  enabled: boolean;
  strategy: string;
  max_tokens: number | null;
  reserve_output: number;
  safety_margin: number;
  keep_turns: number;
  keep_tail: number;
}

const STRATEGIES = ['passthrough', 'drop-tool-results', 'trim-oldest', 'truncate-middle'];

function Context() {
  const [cfg, setCfg] = useState<ContextConfig | null>(null);
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    getJson<ContextConfig>('/api/context')
      .then(setCfg)
      .catch(() => setCfg(null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!cfg) return <p className="muted">loading context…</p>;
  const patch = (next: Partial<ContextConfig>) => setCfg({ ...cfg, ...next });
  const save = async () => {
    try {
      await postJson('/api/context', cfg);
      setNotice('saved');
      load();
    } catch (e) {
      setNotice(String(e));
    }
  };
  const reset = async () => {
    try {
      await sendJson('DELETE', '/api/context');
      setNotice('reset');
      load();
    } catch (e) {
      setNotice(String(e));
    }
  };
  const number = (key: keyof ContextConfig, label: string) => (
    <label>
      {label}{' '}
      <input
        type="number"
        value={String(cfg[key] ?? '')}
        onChange={(e) => patch({ [key]: e.target.value === '' ? null : Number(e.target.value) })}
      />
    </label>
  );
  return (
    <section>
      <h3>context</h3>
      <p className="muted">
        Trims conversations to the upstream window before forwarding. {cfg.configured ? '' : 'No settings yet.'}
      </p>
      <div className="row">
        <label>
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => patch({ enabled: e.target.checked })} /> enabled
        </label>
        <label>
          strategy{' '}
          <select value={cfg.strategy} onChange={(e) => patch({ strategy: e.target.value })}>
            {STRATEGIES.map((strategy) => (
              <option key={strategy}>{strategy}</option>
            ))}
          </select>
        </label>
      </div>
      <div className="row">
        {number('max_tokens', 'max tokens')}
        {number('reserve_output', 'reserve output')}
        {number('safety_margin', 'safety margin')}
        {number('keep_turns', 'keep turns')}
        {number('keep_tail', 'keep tail')}
      </div>
      <div className="row">
        <button type="button" onClick={save}>
          save
        </button>
        <button type="button" onClick={reset}>
          reset
        </button>
        {notice && <span className="muted">{notice}</span>}
      </div>
    </section>
  );
}

function Playground() {
  const [token, setToken] = useState('');
  const [model, setModel] = useState('');
  const [message, setMessage] = useState('Say hello in one short sentence.');
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  const [models, setModels] = useState<string[]>([]);

  useEffect(() => {
    getJson<{ models: Record<string, string[]> }>('/api/models')
      .then((data) => {
        const ids = [...new Set(Object.values(data.models).flat())].sort();
        setModels(ids);
        setModel((current) => current || (ids[0] ?? ''));
      })
      .catch(() => setModels([]));
  }, []);

  const send = async () => {
    setBusy(true);
    setReply('');
    try {
      const res = await fetch('/openai/v1/chat/completions', {
        method: 'POST',
        headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: message }], max_completion_tokens: 512 }),
      });
      const text = await res.text();
      if (!res.ok) {
        setReply(`HTTP ${res.status}\n${text}`);
      } else {
        const data = JSON.parse(text) as { choices?: Array<{ message?: { content?: string } }> };
        setReply(data.choices?.[0]?.message?.content ?? '(empty reply)');
      }
    } catch (e) {
      setReply(String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h3>playground</h3>
      <p className="muted">
        Send a chat through the data plane. The token is a client token and stays in this page only.
      </p>
      <div className="row">
        <input
          type="password"
          placeholder="client token (ocp_…)"
          value={token}
          onChange={(e) => setToken(e.target.value)}
        />
        {models.length ? (
          <select value={model} onChange={(e) => setModel(e.target.value)}>
            {models.map((id) => (
              <option key={id}>{id}</option>
            ))}
          </select>
        ) : (
          <input placeholder="model id" value={model} onChange={(e) => setModel(e.target.value)} />
        )}
      </div>
      <textarea rows={4} value={message} onChange={(e) => setMessage(e.target.value)} />
      <div className="row">
        <button type="button" disabled={busy || !token || !model} onClick={send}>
          {busy ? 'sending…' : 'send'}
        </button>
      </div>
      {reply && <pre className="panel logs">{reply}</pre>}
    </section>
  );
}

interface Rule {
  id: string;
  match: { client?: string; model?: string };
  action: 'allow' | 'deny' | 'limit';
  limit?: { rpm?: number; max_output_tokens?: number };
}

function Policies() {
  const [rules, setRules] = useState<Rule[] | null>(null);
  const [action, setAction] = useState('deny');
  const [matchClient, setMatchClient] = useState('');
  const [matchModel, setMatchModel] = useState('');
  const [rpm, setRpm] = useState('');
  const [maxOut, setMaxOut] = useState('');
  const [notice, setNotice] = useState('');

  const load = useCallback(() => {
    getJson<{ rules: Rule[] }>('/api/policies')
      .then((data) => setRules(data.rules))
      .catch(() => setRules([]));
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const add = async () => {
    try {
      await postJson('/api/policies', {
        action,
        match: { client: matchClient || undefined, model: matchModel || undefined },
        limit:
          action === 'limit'
            ? { rpm: Number(rpm) || undefined, max_output_tokens: Number(maxOut) || undefined }
            : undefined,
      });
      setNotice('added');
      setMatchClient('');
      setMatchModel('');
      setRpm('');
      setMaxOut('');
      load();
    } catch (e) {
      setNotice(String(e));
    }
  };
  const remove = async (id: string) => {
    try {
      await sendJson('DELETE', `/api/policies/${encodeURIComponent(id)}`);
      setNotice('removed');
      load();
    } catch (e) {
      setNotice(String(e));
    }
  };

  return (
    <section>
      <h3>policies</h3>
      <p className="muted">Ordered rules: first match wins. Empty match fields match everything.</p>
      {rules === null ? (
        <p className="muted">loading rules…</p>
      ) : rules.length === 0 ? (
        <EmptyState title="No rules" hint="Requests flow unrestricted." />
      ) : (
        <table>
          <thead>
            <tr>
              <th>#</th>
              <th>id</th>
              <th>action</th>
              <th>client</th>
              <th>model</th>
              <th>limit</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rules.map((rule, index) => (
              <tr key={rule.id}>
                <td>{index}</td>
                <td>{rule.id}</td>
                <td>
                  <Badge>{rule.action}</Badge>
                </td>
                <td>{rule.match.client ?? '*'}</td>
                <td>{rule.match.model ?? '*'}</td>
                <td>
                  {rule.limit
                    ? [
                        rule.limit.rpm ? `${rule.limit.rpm} rpm` : '',
                        rule.limit.max_output_tokens ? `${rule.limit.max_output_tokens} out` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')
                    : '-'}
                </td>
                <td>
                  <button type="button" onClick={() => remove(rule.id)}>
                    remove
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <h4>add a rule</h4>
      <div className="row">
        <select value={action} onChange={(e) => setAction(e.target.value)}>
          <option>deny</option>
          <option>allow</option>
          <option>limit</option>
        </select>
        <input placeholder="client (any)" value={matchClient} onChange={(e) => setMatchClient(e.target.value)} />
        <input placeholder="model glob (any)" value={matchModel} onChange={(e) => setMatchModel(e.target.value)} />
        {action === 'limit' && (
          <>
            <input placeholder="rpm" value={rpm} onChange={(e) => setRpm(e.target.value)} />
            <input placeholder="max output tokens" value={maxOut} onChange={(e) => setMaxOut(e.target.value)} />
          </>
        )}
        <button type="button" onClick={add}>
          add
        </button>
        {notice && <span className="muted">{notice}</span>}
      </div>
    </section>
  );
}

interface ExposeState {
  mode: 'local' | 'tailscale' | 'cloudflared';
  tailscale: string | null;
  cloudflared: boolean;
  tunnel: { running: boolean; url: string | null };
}

const EXPOSE_MODES = ['local', 'tailscale', 'cloudflared'];

function Expose() {
  const [state, setState] = useState<ExposeState | null>(null);
  const [notice, setNotice] = useState('');
  const load = useCallback(() => {
    getJson<ExposeState>('/api/expose')
      .then(setState)
      .catch(() => setState(null));
  }, []);
  useEffect(() => {
    load();
  }, [load]);
  if (!state) return <p className="muted">loading expose state…</p>;

  const act = async (fn: () => Promise<unknown>, message: string) => {
    try {
      await fn();
      setNotice(message);
      load();
    } catch (e) {
      setNotice(String(e));
    }
  };

  return (
    <section>
      <h3>expose</h3>
      <p className="muted">How the dashboard is reachable from other devices.</p>
      <div className="row">
        <select
          value={state.mode}
          onChange={(e) =>
            act(
              () => postJson('/api/expose', { mode: e.target.value }),
              'mode saved (applies on the next service restart)',
            )
          }
        >
          {EXPOSE_MODES.map((mode) => (
            <option key={mode}>{mode}</option>
          ))}
        </select>
        <Badge>tailscale {state.tailscale ?? 'not available'}</Badge>
        <Badge>cloudflared {state.cloudflared ? 'available' : 'not available'}</Badge>
      </div>
      <h4>quick tunnel</h4>
      <div className="row">
        <Badge>{state.tunnel.running ? 'running' : 'stopped'}</Badge>
        {state.tunnel.url && <code>{state.tunnel.url}</code>}
        {state.tunnel.running ? (
          <button
            type="button"
            onClick={() => act(() => postJson('/api/tunnel', { action: 'stop' }), 'tunnel stopped')}
          >
            stop
          </button>
        ) : (
          <button
            type="button"
            onClick={() => act(() => postJson('/api/tunnel', { action: 'start' }), 'tunnel started')}
          >
            start
          </button>
        )}
        {notice && <span className="muted">{notice}</span>}
      </div>
    </section>
  );
}

interface SettingsConfig {
  port: number;
  host: string;
  metrics: boolean;
  session_ttl_ms: number | null;
}

function Settings() {
  const [cfg, setCfg] = useState<SettingsConfig | null>(null);
  const [notice, setNotice] = useState('');
  useEffect(() => {
    getJson<SettingsConfig>('/api/settings')
      .then(setCfg)
      .catch(() => setCfg(null));
  }, []);
  if (!cfg) return <p className="muted">loading settings…</p>;
  const patch = (next: Partial<SettingsConfig>) => setCfg({ ...cfg, ...next });
  const save = async () => {
    try {
      await postJson('/api/settings', cfg);
      setNotice('saved (port and host apply on the next service restart)');
    } catch (e) {
      setNotice(String(e));
    }
  };
  return (
    <section>
      <h3>settings</h3>
      <div className="row">
        <label>
          port <input type="number" value={cfg.port} onChange={(e) => patch({ port: Number(e.target.value) })} />
        </label>
        <label>
          host <input value={cfg.host} onChange={(e) => patch({ host: e.target.value })} />
        </label>
        <label>
          <input type="checkbox" checked={cfg.metrics} onChange={(e) => patch({ metrics: e.target.checked })} /> metrics
          endpoint
        </label>
        <label>
          session ttl (ms){' '}
          <input
            type="number"
            value={cfg.session_ttl_ms ?? ''}
            onChange={(e) => patch({ session_ttl_ms: e.target.value === '' ? null : Number(e.target.value) })}
          />
        </label>
      </div>
      <div className="row">
        <button type="button" onClick={save}>
          save
        </button>
        {notice && <span className="muted">{notice}</span>}
      </div>
      <h4>paths</h4>
      <p className="muted">Config lives in the XDG config dir; run `ocproxy config path` for the exact file.</p>
    </section>
  );
}

const KitchenSink = lazy(() => import('./kitchen').then((module) => ({ default: module.KitchenSink })));

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | null }> {
  state: { error: Error | null } = { error: null };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  render() {
    if (this.state.error) {
      return (
        <section>
          <h3>something broke</h3>
          <pre className="panel logs">{String(this.state.error)}</pre>
          <button type="button" onClick={() => location.reload()}>
            reload
          </button>
        </section>
      );
    }
    return this.props.children;
  }
}

export function App() {
  const [tab, setTab] = useState<Tab>('overview');
  const [hash, setHash] = useState(() => location.hash);
  useEffect(() => {
    const onChange = () => setHash(location.hash);
    addEventListener('hashchange', onChange);
    return () => removeEventListener('hashchange', onChange);
  }, []);
  const [theme, toggleTheme] = useTheme();
  const [status, setStatus] = useState<Status | null>(null);
  const [config, setConfig] = useState<unknown>(null);
  const [csrf, setCsrf] = useState('');

  const refresh = useCallback(() => {
    getJson<Status>('/api/status')
      .then(setStatus)
      .catch(() => setStatus(null));
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    getJson<{ csrf: string }>('/api/session').then((session) => setCsrf(session.csrf));
  }, []);
  useEffect(() => {
    if (tab === 'config' && config === null)
      getJson('/api/config')
        .then(setConfig)
        .catch(() => setConfig({}));
  }, [tab, config]);

  if (hash === '#kitchen-sink') {
    return (
      <Suspense fallback={<p className="muted">loading…</p>}>
        <KitchenSink />
      </Suspense>
    );
  }

  return (
    <Shell onNavigate={(target) => setTab(target as Tab)}>
      <div className="app">
        <header>
          <div className="brand">
            <span className="mark" /> ocproxy
          </div>
          <nav aria-label="sections">
            {TABS.map((item) => (
              <button
                type="button"
                key={item}
                className={item === tab ? 'tab active' : 'tab'}
                aria-current={item === tab ? 'page' : undefined}
                onClick={() => setTab(item)}
              >
                {item}
              </button>
            ))}
          </nav>
          <div className="row">
            <button type="button" onClick={toggleTheme}>
              {theme === 'dark' ? 'light' : 'dark'}
            </button>
            <form method="post" action="/logout">
              <input type="hidden" name="_csrf" value={csrf} />
              <button type="submit">logout</button>
            </form>
          </div>
        </header>
        <main>
          <ErrorBoundary key={tab}>
            {tab === 'overview' && <Overview status={status} refresh={refresh} />}
            {tab === 'clients' && <Clients />}
            {tab === 'upstreams' && <Upstreams />}
            {tab === 'config' && <JsonPanel title="config" value={config} />}
            {tab === 'nodes' && <Nodes />}
            {tab === 'egress' && <Egress />}
            {tab === 'models' && <Models />}
            {tab === 'logs' && <Logs />}
            {tab === 'usage' && <Usage />}
            {tab === 'context' && <Context />}
            {tab === 'playground' && <Playground />}
            {tab === 'policies' && <Policies />}
            {tab === 'expose' && <Expose />}
            {tab === 'settings' && <Settings />}
          </ErrorBoundary>
        </main>
      </div>
    </Shell>
  );
}
