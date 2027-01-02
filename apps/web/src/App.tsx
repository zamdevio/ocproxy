import { QueryClientProvider } from '@tanstack/react-query';
import React, { Suspense, useEffect, useRef, useState } from 'react';
import { api } from './api';
import { ConnectionBanner } from './components/ConnectionBanner';
import { Dialog } from './components/Dialog';
import { LoadingBlock } from './components/LoadingBlock';
import { Shell } from './components/Shell';
import { ToastProvider } from './components/Toasts';
import { ViewBoundary } from './components/ViewBoundary';
import { queryClient } from './lib/cache';
import { currentSection } from './lib/sectionLink';
import { setConfiguredTimeZone } from './lib/time';
import { type AccessCapability, accessCopy } from './useAccess';

/**
 * `React.lazy` for a named page export. The pages export named view
 * components (`OverviewView`, …), which needs the `{ default }` wrapper.
 * Typed on the loader so a wrong export name fails at compile time.
 */
function lazyNamed<M extends Record<string, React.ComponentType>, Name extends keyof M & string>(
  load: () => Promise<M>,
  name: Name,
): React.LazyExoticComponent<M[Name]> {
  return React.lazy(async () => ({ default: (await load())[name] }));
}

/**
 * Route-level code splitting: each view is its own lazy chunk so the initial
 * bundle only ships react, react-query, Shell and shared components. Views
 * stay mounted with `hidden`, so a chunk loads once on first visit.
 */
const VIEWS: Record<string, React.LazyExoticComponent<React.ComponentType>> = {
  overview: lazyNamed(() => import('./pages/Overview'), 'OverviewView'),
  onboard: lazyNamed(() => import('./pages/Onboarding'), 'OnboardingView'),
  inspector: lazyNamed(() => import('./pages/Inspector'), 'InspectorView'),
  failover: lazyNamed(() => import('./pages/Failover'), 'FailoverView'),
  tokens: lazyNamed(() => import('./pages/Tokens'), 'TokensView'),
  providers: lazyNamed(() => import('./pages/Providers'), 'ProvidersView'),
  models: lazyNamed(() => import('./pages/Models'), 'ModelsView'),
  nodes: lazyNamed(() => import('./pages/Nodes'), 'NodesView'),
  policies: lazyNamed(() => import('./pages/Policies'), 'PoliciesView'),
  context: lazyNamed(() => import('./pages/Context'), 'ContextView'),
  config: lazyNamed(() => import('./pages/Config'), 'ConfigView'),
  pairing: lazyNamed(() => import('./pages/Pairing'), 'PairingView'),
  tunnel: lazyNamed(() => import('./pages/Tunnel'), 'TunnelView'),
  tailscale: lazyNamed(() => import('./pages/Tailscale'), 'TailscaleView'),
  logs: lazyNamed(() => import('./pages/Logs'), 'LogsView'),
  usage: lazyNamed(() => import('./pages/Usage'), 'UsageView'),
  settings: lazyNamed(() => import('./pages/Settings'), 'SettingsView'),
  backup: lazyNamed(() => import('./pages/Backup'), 'BackupView'),
  sessions: lazyNamed(() => import('./pages/Sessions'), 'SessionsView'),
  playground: lazyNamed(() => import('./pages/Playground'), 'PlaygroundView'),
  egress: lazyNamed(() => import('./pages/Egress'), 'EgressView'),
};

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

export default function App() {
  const [notImpl, setNotImpl] = useState<string | null>(null);
  const [capabilityDenied, setCapabilityDenied] = useState<{
    capability: AccessCapability;
    surface: string;
    message: string;
  } | null>(null);
  const [currentView, setCurrentView] = useState<string>(viewFromHash);
  const [seen, setSeen] = useState<string[]>(() => [viewFromHash()]);
  const lastRefresh = useRef<Record<string, number>>({ [viewFromHash()]: Date.now() });
  const scrollTimer = useRef<number | null>(null);

  useEffect(() => {
    const clearPendingScroll = () => {
      if (scrollTimer.current !== null) {
        window.clearTimeout(scrollTimer.current);
        scrollTimer.current = null;
      }
    };
    const scrollToSection = (section: string, attempts = 0) => {
      const aliases: Record<string, string> = { inspector: 'inspector-capture', usage: 'usage-settings' };
      const el = document.getElementById(section) ?? document.getElementById(aliases[section] ?? '');
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (attempts < 30) {
        scrollTimer.current = window.setTimeout(() => scrollToSection(section, attempts + 1), 60);
      }
    };
    const handleHashChange = () => {
      const hash = viewFromHash();
      setCurrentView(hash);
      const raw = window.location.hash.replace(/^#\/?/, '');
      const second = raw.split('#')[1] ?? '';
      const legacyAnchor = second.split('?')[0] ?? '';
      const section = currentSection(window.location.hash) ?? legacyAnchor;
      clearPendingScroll();
      if (section) scrollToSection(section);
    };
    window.addEventListener('hashchange', handleHashChange);
    // Handle a deep-linked section on first load as well.
    handleHashChange();
    return () => {
      clearPendingScroll();
      window.removeEventListener('hashchange', handleHashChange);
    };
  }, []);

  useEffect(() => {
    void api
      .getSettings()
      .then((settings) => setConfiguredTimeZone(settings?.timezone ?? null))
      .catch(() => setConfiguredTimeZone(null));
  }, []);

  useEffect(() => {
    void api
      .getSettings()
      .then((settings) => {
        if (settings?.onboarded === false && viewFromHash() === 'overview') {
          window.location.hash = '#/onboard';
        }
      })
      .catch(() => {});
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

  useEffect(() => {
    const handler = (e: Event) => {
      const detail = (e as CustomEvent).detail as
        | { capability?: string; surface?: string; message?: string }
        | undefined;
      const capability = (detail?.capability ?? 'manage-data') as AccessCapability;
      setCapabilityDenied({
        capability,
        surface: detail?.surface ?? 'this',
        message: detail?.message ?? 'This action is not allowed on this surface.',
      });
    };
    window.addEventListener('ocp:capability-denied', handler);
    return () => window.removeEventListener('ocp:capability-denied', handler);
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
          {seen.map((view) => {
            const View = VIEWS[view] ?? VIEWS.overview;
            return (
              <div key={view} hidden={view !== currentView} className="page-enter">
                <ViewBoundary>
                  <Suspense fallback={<LoadingBlock label="Loading view…" />}>
                    <View />
                  </Suspense>
                </ViewBoundary>
              </div>
            );
          })}
        </Shell>
        <ConnectionBanner />
        <Dialog isOpen={!!notImpl} onClose={() => setNotImpl(null)} title="Not yet implemented">
          <p className="text-xs text-[var(--muted)] leading-relaxed">
            The endpoint <span className="font-mono-data text-[var(--ink)]">{notImpl}</span> is not available on this
            server build yet. This part of the dashboard is wired to the UI but the backend route still needs to be
            implemented.
          </p>
        </Dialog>
        <Dialog
          isOpen={!!capabilityDenied}
          onClose={() => setCapabilityDenied(null)}
          title="Not allowed on this surface"
        >
          {capabilityDenied ? (
            <div className="space-y-3 text-xs text-[var(--muted)] leading-relaxed">
              <p className="text-[var(--ink)]">{capabilityDenied.message}</p>
              <p>{accessCopy(capabilityDenied.capability, capabilityDenied.surface).remedy}</p>
              <p>
                <code className="font-mono-data text-[var(--ink)]">
                  {accessCopy(capabilityDenied.capability, capabilityDenied.surface).command}
                </code>
              </p>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => {
                    setCapabilityDenied(null);
                    window.location.hash = '#/settings?section=public-access';
                  }}
                >
                  Open Settings
                </button>
                <button type="button" className="btn-primary text-xs" onClick={() => setCapabilityDenied(null)}>
                  Got it
                </button>
              </div>
            </div>
          ) : null}
        </Dialog>
      </ToastProvider>
    </QueryClientProvider>
  );
}
