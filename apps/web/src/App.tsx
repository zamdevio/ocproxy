import { useCallback, useEffect, useState } from 'react';

type Tab = 'overview' | 'config' | 'nodes' | 'logs' | 'usage';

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

const TABS: Tab[] = ['overview', 'config', 'nodes', 'logs', 'usage'];
const SERVICES = ['proxy', 'ui', 'gateway', 'cloudflared'];

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(path, { credentials: 'same-origin' });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const session = await getJson<{ csrf: string }>('/api/session');
  const res = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json', 'x-ocproxy-csrf': session.csrf },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText}`);
  return (await res.json()) as T;
}

function useTheme(): [string, () => void] {
  const [theme, setTheme] = useState(() => localStorage.getItem('ocproxy-theme') ?? 'dark');
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('ocproxy-theme', theme);
  }, [theme]);
  return [theme, () => setTheme((value) => (value === 'dark' ? 'light' : 'dark'))];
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
  const [message, setMessage] = useState('');
  const act = async (name: string, action: 'start' | 'stop') => {
    setMessage(`${action} ${name}…`);
    try {
      const result = await postJson<{ exitCode: number; stdout: string; stderr: string }>('/api/service', {
        name,
        action,
      });
      setMessage(result.exitCode === 0 ? `${action} ${name}: ok` : `${action} ${name}: ${result.stderr || 'failed'}`);
    } catch (e) {
      setMessage(String((e as Error).message));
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
      {message && <p className="muted">{message}</p>}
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
  const [nodes, setNodes] = useState<NodeRow[] | null>(null);
  useEffect(() => {
    getJson<{ nodes: NodeRow[] }>('/api/nodes')
      .then((data) => setNodes(data.nodes))
      .catch(() => setNodes([]));
  }, []);
  if (!nodes) return <p className="muted">loading nodes…</p>;
  if (nodes.length === 0) return <p className="muted">No nodes yet. Add one with `ocproxy nodes add`.</p>;
  return (
    <table>
      <thead>
        <tr>
          <th>name</th>
          <th>url</th>
          <th>enabled</th>
          <th>used</th>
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
          </tr>
        ))}
      </tbody>
    </table>
  );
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

export function App() {
  const [tab, setTab] = useState<Tab>('overview');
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

  return (
    <div className="app">
      <header>
        <div className="brand">
          <span className="mark" /> ocproxy
        </div>
        <nav>
          {TABS.map((item) => (
            <button
              type="button"
              key={item}
              className={item === tab ? 'tab active' : 'tab'}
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
        {tab === 'overview' && <Overview status={status} refresh={refresh} />}
        {tab === 'config' && <JsonPanel title="config" value={config} />}
        {tab === 'nodes' && <Nodes />}
        {tab === 'logs' && <Logs />}
        {tab === 'usage' && <Usage />}
      </main>
    </div>
  );
}
