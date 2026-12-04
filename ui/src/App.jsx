import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api, jsonOpts } from './api.js';
import {
  Overview, Clients, Upstreams, Policies, Tunnel, Logs, Models, Settings,
} from './panels.jsx';

const AppContext = createContext(null);
export const useApp = () => useContext(AppContext);

const TABS = ['overview', 'clients', 'upstreams', 'policies', 'tunnel', 'logs', 'models', 'settings'];

const Pill = ({ on, children }) => (
  <span className={`pill ${on ? 'on' : 'off'}`}>{children}</span>
);

export default function App() {
  const [state, setState] = useState(null);
  const routeTab = () => {
    const name = window.location.pathname.replace(/^\/+/, '');
    return TABS.includes(name) ? name : 'overview';
  };
  const [tab, setTab] = useState(routeTab);
  const [toast, setToast] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [theme, setTheme] = useState(() => localStorage.getItem('ocproxy-theme') || 'dark');

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('ocproxy-theme', theme);
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0d1117' : '#f6f8fa');
  }, [theme]);

  const notify = useCallback((message, error = false) => {
    setToast({ message, error, at: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

  const refresh = useCallback(async () => {
    try { setState(await api('/api/state')); } catch { /* unauthorized reloads */ }
  }, []);

  useEffect(() => {
    refresh();
    const timer = setInterval(refresh, 10000);
    const onPop = () => setTab(routeTab());
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    window.addEventListener('popstate', onPop);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener('popstate', onPop);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [refresh]);

  const goTab = (name) => {
    setTab(name);
    window.history.pushState({}, '', `/${name}`);
  };

  const control = async (action) => {
    const r = await api('/api/control', jsonOpts('POST', { action }));
    notify(r.output?.trim().split('\n')[0] || `${action} done`, !r.ok);
    setTimeout(refresh, 700);
  };

  const ask = (title, body) => new Promise((resolve) => {
    setConfirm({ title, body, resolve });
  });

  const resolveConfirm = (value) => {
    confirm?.resolve(value);
    setConfirm(null);
  };

  const ctx = { state, refresh, api, notify, ask, theme, setTheme };

  return (
    <AppContext.Provider value={ctx}>
      <header className="topbar">
        <div className="brand"><span className="mark">◈</span> ocproxy</div>
        <div className="pills">
          <Pill on={state?.proxy}>proxy {state?.proxy ? 'online' : 'offline'}</Pill>
          <Pill on={state?.cloudflared}>tunnel {state?.cloudflared ? 'online' : 'offline'}</Pill>
          <Pill on={state?.ui}>ui {state?.ui ? 'online' : 'offline'}</Pill>
          <span className="pill pill-dim">logs/{state?.runDir || 'no run'}</span>
        </div>
        <div className="head-actions">
          <button className="icon-btn" title="Toggle theme" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}>
            {theme === 'dark' ? '◐' : '◑'}
          </button>
          <a className="logout" href="/api/logout">↗ sign out</a>
        </div>
      </header>

      <main>
        <section className="hero">
          <div>
            <h1>Control center</h1>
            <p className="muted">Clients, upstreams, policies, tunnels, logs and models — one place.</p>
          </div>
          <div className="actions">
            <button className="btn primary" onClick={() => control('start')}>Start</button>
            <button className="btn" onClick={() => control('stop')}>Stop</button>
            <button className="btn" onClick={() => control('restart')}>Restart</button>
            <button className="btn ghost" onClick={refresh}>Refresh</button>
          </div>
        </section>

        <nav className="tabs">
          {TABS.map((name) => (
            <button key={name} className={`tab ${tab === name ? 'active' : ''}`} onClick={() => goTab(name)}>
              {name[0].toUpperCase() + name.slice(1)}
            </button>
          ))}
        </nav>

        {!state ? (
          <div className="card muted">Loading state…</div>
        ) : (
          <>
            {tab === 'overview' && <Overview />}
            {tab === 'clients' && <Clients />}
            {tab === 'upstreams' && <Upstreams />}
            {tab === 'policies' && <Policies />}
            {tab === 'tunnel' && <Tunnel />}
            {tab === 'logs' && <Logs />}
            {tab === 'models' && <Models />}
            {tab === 'settings' && <Settings />}
          </>
        )}
      </main>

      {toast && <div className={`toast show ${toast.error ? 'error' : ''}`}>{toast.message}</div>}

      {confirm && (
        <div className="modal">
          <div className="modal-box">
            <h3>{confirm.title}</h3>
            <p className="muted">{confirm.body}</p>
            <div className="modal-actions">
              <button className="btn" onClick={() => resolveConfirm(false)}>Cancel</button>
              <button className="btn danger" onClick={() => resolveConfirm(true)}>Confirm</button>
            </div>
          </div>
        </div>
      )}
    </AppContext.Provider>
  );
}
