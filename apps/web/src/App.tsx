import { QueryClientProvider } from '@tanstack/react-query';
import React, { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { ConnectionBanner } from './components/ConnectionBanner';
import { Dialog } from './components/Dialog';
import { Shell } from './components/Shell';
import { ToastProvider } from './components/Toasts';
import { queryClient } from './lib/cache';
import { setConfiguredTimeZone } from './lib/time';

import { BackupView } from './pages/Backup';
import { ConfigView } from './pages/Config';
import { ContextView } from './pages/Context';
import { EgressView } from './pages/Egress';
import { FailoverView } from './pages/Failover';
import { InspectorView } from './pages/Inspector';
import { LogsView } from './pages/Logs';
import { ModelsView } from './pages/Models';
import { NodesView } from './pages/Nodes';
import { OverviewView } from './pages/Overview';
import { PairingView } from './pages/Pairing';
import { PlaygroundView } from './pages/Playground';
import { PoliciesView } from './pages/Policies';
import { ProvidersView } from './pages/Providers';
import { SessionsView } from './pages/Sessions';
import { SettingsView } from './pages/Settings';
import { TailscaleView } from './pages/Tailscale';
import { TokensView } from './pages/Tokens';
import { TunnelView } from './pages/Tunnel';
import { UsageView } from './pages/Usage';

const REFRESH_MS = 30_000;

/** Older hash routes, so saved links keep working. */
const VIEW_ALIASES: Record<string, string> = {
  clients: 'tokens',
  cloudflared: 'tunnel',
  expose: 'tunnel',
  upstreams: 'providers',
};

function canonicalView(view: string): string {
  return VIEW_ALIASES[view] ?? view;
}

function viewFromHash(): string {
  const raw = window.location.hash.replace(/^#\/?/, '');
  const path = (raw.split('?')[0] ?? '').split('/')[0] ?? '';
  return canonicalView(path || 'overview');
}

function renderNamed(view: string) {
  switch (view) {
    case 'overview':
      return <OverviewView />;
    case 'inspector':
      return <InspectorView />;
    case 'failover':
      return <FailoverView />;
    case 'tokens':
      return <TokensView />;
    case 'providers':
      return <ProvidersView />;
    case 'models':
      return <ModelsView />;
    case 'nodes':
      return <NodesView />;
    case 'policies':
      return <PoliciesView />;
    case 'context':
      return <ContextView />;
    case 'config':
      return <ConfigView />;
    case 'pairing':
      return <PairingView />;
    case 'tunnel':
      return <TunnelView />;
    case 'tailscale':
      return <TailscaleView />;
    case 'logs':
      return <LogsView />;
    case 'usage':
      return <UsageView />;
    case 'settings':
      return <SettingsView />;
    case 'backup':
      return <BackupView />;
    case 'sessions':
      return <SessionsView />;
    case 'playground':
      return <PlaygroundView />;
    case 'egress':
      return <EgressView />;
    default:
      return <OverviewView />;
  }
}

export default function App() {
  const [notImpl, setNotImpl] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<string>(viewFromHash);
  const [seen, setSeen] = useState<string[]>(() => [viewFromHash()]);
  const lastRefresh = useRef<Record<string, number>>({ [viewFromHash()]: Date.now() });

  useEffect(() => {
    const handleHashChange = () => {
      const hash = viewFromHash();
      setCurrentView(hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    void api
      .getSettings()
      .then((settings) => setConfiguredTimeZone(settings?.timezone ?? null))
      .catch(() => setConfiguredTimeZone(null));
  }, []);

  useEffect(() => {
    setSeen((prev) => (prev.includes(currentView) ? prev : [...prev, currentView]));
    if (!lastRefresh.current[currentView]) lastRefresh.current[currentView] = Date.now();
  }, [currentView]);

  useEffect(() => {
    const handler = (e: Event) => {
      const path = (e as CustomEvent).detail?.path;
      setNotImpl(typeof path === 'string' ? path : 'this feature');
    };
    window.addEventListener('ocp:not-implemented', handler);
    return () => window.removeEventListener('ocp:not-implemented', handler);
  }, []);

  const refreshCurrent = async () => {
    lastRefresh.current[currentView] = Date.now();
    window.dispatchEvent(new CustomEvent('ocp:refresh', { detail: { view: currentView } }));
    await queryClient.invalidateQueries({ queryKey: ['page', currentView] });
    // Soft-refresh listeners may still be mid-fetch; brief settle so the button state is visible.
    await new Promise((resolve) => window.setTimeout(resolve, 450));
  };

  useEffect(() => {
    const id = window.setInterval(() => {
      const last = lastRefresh.current[currentView] ?? Date.now();
      if (Date.now() - last >= REFRESH_MS) refreshCurrent();
    }, 5000);
    return () => window.clearInterval(id);
  }, [currentView]);

  const handleNavigate = (view: string) => {
    const next = canonicalView(view);
    setCurrentView(next);
    window.location.hash = `#/${next}`;
  };

  return (
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <Shell currentView={currentView} onNavigate={handleNavigate} onRefresh={refreshCurrent}>
          {seen.map((view) => (
            <div key={view} hidden={view !== currentView} className="page-enter">
              {renderNamed(view)}
            </div>
          ))}
        </Shell>
        <ConnectionBanner />
        <Dialog isOpen={!!notImpl} onClose={() => setNotImpl(null)} title="Not yet implemented">
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            The endpoint <span className="font-mono-data text-[var(--ink)]">{notImpl}</span> is not available on this
            server build yet. This part of the dashboard is wired to the UI but the backend route still needs to be
            implemented.
          </p>
        </Dialog>
      </ToastProvider>
    </QueryClientProvider>
  );
}
