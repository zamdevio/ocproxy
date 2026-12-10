import React, { useEffect, useState } from 'react';
import { Dialog } from './components/Dialog';
import { Shell } from './components/Shell';
import { ToastProvider } from './components/Toasts';

import { ClientsView } from './pages/Clients';
import { ContextView } from './pages/Context';
import { EgressView } from './pages/Egress';
import { ExposeView } from './pages/Expose';
import { FailoverView } from './pages/Failover';
import { InspectorView } from './pages/Inspector';
import { LogsView } from './pages/Logs';
import { ModelsView } from './pages/Models';
import { NodesView } from './pages/Nodes';
import { OverviewView } from './pages/Overview';
import { PlaygroundView } from './pages/Playground';
import { PoliciesView } from './pages/Policies';
import { SettingsView } from './pages/Settings';
import { UpstreamsView } from './pages/Upstreams';
import { UsageView } from './pages/Usage';

export default function App() {
  const [notImpl, setNotImpl] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState<string>(() => {
    const hash = window.location.hash.replace('#/', '');
    if (hash) return hash;
    return 'overview';
  });

  useEffect(() => {
    const handleHashChange = () => {
      const hash = window.location.hash.replace('#/', '');
      if (hash) setCurrentView(hash);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      const path = (e as CustomEvent).detail?.path;
      setNotImpl(typeof path === 'string' ? path : 'this feature');
    };
    window.addEventListener('ocp:not-implemented', handler);
    return () => window.removeEventListener('ocp:not-implemented', handler);
  }, []);

  const handleNavigate = (view: string) => {
    setCurrentView(view);
    window.location.hash = `#/${view}`;
  };

  const renderView = () => {
    switch (currentView) {
      case 'overview':
        return <OverviewView />;
      case 'inspector':
        return <InspectorView />;
      case 'failover':
        return <FailoverView />;
      case 'clients':
        return <ClientsView />;
      case 'upstreams':
        return <UpstreamsView />;
      case 'models':
        return <ModelsView />;
      case 'nodes':
        return <NodesView />;
      case 'policies':
        return <PoliciesView />;
      case 'context':
        return <ContextView />;
      case 'expose':
        return <ExposeView />;
      case 'logs':
        return <LogsView />;
      case 'usage':
        return <UsageView />;
      case 'settings':
        return <SettingsView />;
      case 'playground':
        return <PlaygroundView />;
      case 'egress':
        return <EgressView />;
      default:
        return <OverviewView />;
    }
  };

  return (
    <ToastProvider>
      <Shell currentView={currentView} onNavigate={handleNavigate}>
        {renderView()}
      </Shell>
      <Dialog isOpen={!!notImpl} onClose={() => setNotImpl(null)} title="Not yet implemented">
        <p className="text-xs text-[var(--muted)] leading-relaxed">
          The endpoint <span className="font-mono-data text-[var(--ink)]">{notImpl}</span> is not available on this
          server build yet. This part of the dashboard is wired to the UI but the backend route still needs to be
          implemented.
        </p>
      </Dialog>
    </ToastProvider>
  );
}
