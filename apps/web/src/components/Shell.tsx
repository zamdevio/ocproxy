import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { type ThemeMode, useTheme } from '../theme';
import { BrandMark } from './BrandMark';
import { CommandPalette } from './CommandPalette';
import { ConfirmDialog } from './Dialog';
import {
  IconClients,
  IconContext,
  IconEgress,
  IconExpose,
  IconLogs,
  IconModels,
  IconNodes,
  IconOverview,
  IconPlayground,
  IconPolicies,
  IconProviders,
  IconSettings,
  IconUsage,
} from './Icons';
import { useToast } from './Toasts';

interface ShellProps {
  currentView: string;
  onNavigate: (view: string) => void;
  onRefresh?: () => void | Promise<void>;
  children: React.ReactNode;
}

function pageTitle(view: string): string {
  const item = NAV_ITEMS.find((n) => n.id === view);
  return item ? `${item.label} · ocproxy` : 'ocproxy';
}

type NavIcon = (props: { className?: string }) => React.ReactElement;

interface NavItem {
  id: string;
  label: string;
  icon: NavIcon;
}

const NAV_GROUPS: Array<{ label: string; items: NavItem[] }> = [
  {
    label: 'Monitor',
    items: [
      { id: 'overview', label: 'Overview', icon: IconOverview },
      { id: 'inspector', label: 'Inspector', icon: IconLogs },
      { id: 'logs', label: 'Service logs', icon: IconLogs },
      { id: 'usage', label: 'Usage', icon: IconUsage },
    ],
  },
  {
    label: 'Routing',
    items: [
      { id: 'tokens', label: 'API tokens', icon: IconClients },
      { id: 'providers', label: 'Providers', icon: IconProviders },
      { id: 'models', label: 'Models', icon: IconModels },
      { id: 'nodes', label: 'Nodes', icon: IconNodes },
      { id: 'failover', label: 'Failover', icon: IconPolicies },
      { id: 'policies', label: 'Policies', icon: IconPolicies },
      { id: 'context', label: 'Context', icon: IconContext },
      { id: 'egress', label: 'Egress', icon: IconEgress },
    ],
  },
  {
    label: 'Access',
    items: [
      { id: 'sessions', label: 'Sessions', icon: IconClients },
      { id: 'pairing', label: 'Pairing', icon: IconClients },
      { id: 'playground', label: 'Playground', icon: IconPlayground },
    ],
  },
  {
    label: 'Exposure',
    items: [
      { id: 'tunnel', label: 'Tunnel', icon: IconExpose },
      { id: 'tailscale', label: 'Tailscale', icon: IconExpose },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'settings', label: 'Settings', icon: IconSettings },
      { id: 'config', label: 'Config', icon: IconSettings },
      { id: 'backup', label: 'Backup', icon: IconSettings },
    ],
  },
];

const NAV_ITEMS: NavItem[] = NAV_GROUPS.flatMap((group) => group.items);

const MOBILE_PRIMARY = ['overview', 'inspector', 'failover', 'tokens', 'providers', 'playground'];

function IconRefresh({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
      />
    </svg>
  );
}

function IconSun({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z"
      />
    </svg>
  );
}

function IconMoon({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z"
      />
    </svg>
  );
}

function IconCommand({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z"
      />
    </svg>
  );
}

function IconSearch({ className = 'w-3.5 h-3.5' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M21 21l-4.35-4.35M17 10.5a6.5 6.5 0 11-13 0 6.5 6.5 0 0113 0z"
      />
    </svg>
  );
}

function IconLogout({ className = 'w-4 h-4' }: { className?: string }) {
  return (
    <svg aria-hidden="true" className={className} fill="none" viewBox="0 0 24 24" stroke="currentColor">
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={1.75}
        d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a2 2 0 01-2 2H5a2 2 0 01-2-2V7a2 2 0 012-2h6a2 2 0 012 2v1"
      />
    </svg>
  );
}

export function Shell({ currentView, onNavigate, onRefresh, children }: ShellProps) {
  const { theme, setTheme, toggleTheme } = useTheme();
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const cookie = document.cookie.match(/(?:^|; )sidebar=(collapsed|expanded)(?:;|$)/);
    if (cookie?.[1] === 'collapsed') return true;
    if (cookie?.[1] === 'expanded') return false;
    return localStorage.getItem('ocp_sidebar') === 'collapsed';
  });

  useEffect(() => {
    const value = sidebarCollapsed ? 'collapsed' : 'expanded';
    localStorage.setItem('ocp_sidebar', value);
    document.cookie = `sidebar=${value}; Path=/; Max-Age=31536000; SameSite=Lax`;
  }, [sidebarCollapsed]);
  const [version, setVersion] = useState('0.9.4');
  const [moreOpen, setMoreOpen] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const { showToast } = useToast();
  const navRef = useRef<HTMLElement>(null);

  const handleRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh?.();
    } finally {
      setRefreshing(false);
    }
  };

  useEffect(() => {
    document.title = pageTitle(currentView);
  }, [currentView]);

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      const active = navRef.current?.querySelector('[aria-current="page"]');
      active?.scrollIntoView({ block: 'nearest' });
    });
    return () => cancelAnimationFrame(frame);
  }, [currentView, sidebarCollapsed]);

  useEffect(() => {
    api
      .getStatus()
      .then((s) => {
        if (s?.version) setVersion(s.version);
      })
      .catch(() => {});
  }, []);

  // Ctrl/Cmd+B sidebar · Ctrl/Cmd+K command menu
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === 'b') {
        e.preventDefault();
        setSidebarCollapsed((prev) => !prev);
        return;
      }
      if (key === 'k') {
        e.preventDefault();
        setIsCmdOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleLogoutConfirm = async () => {
    try {
      await api.logout();
    } catch (err: any) {
      showToast(`Sign out failed: ${err.message || 'unknown error'}. This session is still valid.`, 'error');
      return;
    }
    window.location.href = '/login?logged_out=1';
  };

  const headerBtn =
    'rounded-md text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--hover-fill)] transition-colors inline-flex items-center';

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden flex flex-col md:flex-row bg-[var(--bg)] text-[var(--ink)]">
      <CommandPalette isOpen={isCmdOpen} onClose={() => setIsCmdOpen(false)} onNavigate={onNavigate} />

      <ConfirmDialog
        isOpen={logoutOpen}
        onClose={() => setLogoutOpen(false)}
        onConfirm={() => {
          void handleLogoutConfirm();
        }}
        title="Sign out"
        message="End this browser's dashboard session? Other signed-in browsers stay signed in (the Sessions page signs those out)."
        confirmText="Sign out"
        isDanger
      />

      <aside
        className={`hidden md:flex md:sticky md:top-0 md:h-screen md:flex-col md:overflow-hidden bg-[var(--bg)] border-r border-[var(--rule)] shrink-0 transition-all duration-200 ease-out ${
          sidebarCollapsed ? 'w-14' : 'w-[220px]'
        }`}
      >
        <div
          className={`flex items-center justify-between shrink-0 bg-[var(--bg)] ${
            sidebarCollapsed ? 'p-2.5 justify-center' : 'px-4 pt-4 pb-2'
          }`}
        >
          <div className={`flex items-center overflow-hidden ${sidebarCollapsed ? '' : 'gap-2.5'}`}>
            <div className="text-[var(--ink)] shrink-0">
              <BrandMark className="w-5 h-5" />
            </div>
            {!sidebarCollapsed && (
              <div className="flex flex-col truncate">
                <span className="font-bold text-xs tracking-tight font-mono-data">ocproxy</span>
                <span className="text-[10px] font-mono-data text-[var(--muted)]">v{version}</span>
              </div>
            )}
          </div>
        </div>

        <div className="px-2 pb-1 shrink-0">
          <button
            type="button"
            onClick={() => setIsCmdOpen(true)}
            title="Search (Ctrl+K)"
            aria-label="Search"
            className={`h-8 flex items-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] transition-colors text-xs ${
              sidebarCollapsed ? 'justify-center w-full px-0' : 'gap-2 w-full px-2.5'
            }`}
          >
            <IconSearch className="w-3.5 h-3.5 shrink-0" />
            {!sidebarCollapsed && (
              <>
                <span>Search</span>
                <span className="ml-auto font-mono-data text-[10px] text-[var(--muted)]">⌘K</span>
              </>
            )}
          </button>
        </div>

        <nav ref={navRef} className={`flex-1 overflow-y-auto pb-2 ${sidebarCollapsed ? 'px-1.5' : 'px-2'}`}>
          {NAV_GROUPS.map((group) => (
            <div key={group.label}>
              {!sidebarCollapsed && (
                <div className="px-2.5 pt-3 pb-1 text-[11px] font-medium text-[var(--muted)] select-none">
                  {group.label}
                </div>
              )}
              {sidebarCollapsed && <div className="mx-2 my-1.5 border-t border-[var(--rule)]" />}
              <div className="space-y-0.5">
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentView === item.id;
                  return (
                    <button
                      type="button"
                      key={item.id}
                      onClick={() => onNavigate(item.id)}
                      aria-current={isActive ? 'page' : undefined}
                      title={item.label}
                      className={`h-8 flex items-center rounded-lg text-[13px] transition-colors ${
                        sidebarCollapsed ? 'justify-center w-full px-0' : 'gap-2.5 px-2.5 w-full'
                      } ${
                        isActive
                          ? 'text-[var(--ink)] bg-[var(--surface-2)]'
                          : 'text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--hover-fill)]'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`} />
                      {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        <div
          className={`border-t border-[var(--rule)] space-y-2 shrink-0 bg-[var(--surface)] ${
            sidebarCollapsed ? 'p-1.5' : 'p-3 space-y-2.5'
          }`}
        >
          {!sidebarCollapsed && (
            <div className="flex items-center bg-[var(--surface-2)] p-0.5 rounded-md border border-[var(--rule)]">
              {(['light', 'dark'] as ThemeMode[]).map((m) => (
                <button
                  type="button"
                  key={m}
                  onClick={() => setTheme(m)}
                  className={`flex-1 py-1 text-[10px] font-mono-data uppercase font-semibold rounded-[4px] transition-colors ${
                    theme === m
                      ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                      : 'text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {m === 'light' ? 'Light' : 'Dark'}
                </button>
              ))}
            </div>
          )}

          {/* Expanded: Cmds + Logout. Collapsed: logout icon only (Ctrl+K still opens the menu). */}
          {sidebarCollapsed ? (
            <button
              type="button"
              onClick={() => setLogoutOpen(true)}
              title="Logout"
              aria-label="Logout"
              className="w-full h-8 flex items-center justify-center text-[var(--danger)] hover:bg-[var(--danger)]/10 rounded-lg transition-colors"
            >
              <IconLogout />
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsCmdOpen(true)}
                title="Command Menu (Ctrl+K)"
                className="h-8 flex items-center justify-center px-2 rounded-lg bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] transition-colors text-xs"
              >
                Cmds
              </button>
              <button
                type="button"
                onClick={() => setLogoutOpen(true)}
                title="Logout"
                className="h-8 flex items-center justify-center px-2 text-xs text-[var(--danger)] hover:bg-[var(--danger)]/10 bg-[var(--surface-2)] rounded-lg transition-colors"
              >
                Logout
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title="Toggle Sidebar (Ctrl+B)"
            className="w-full h-8 flex items-center justify-center gap-2 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--hover-fill)] transition-colors text-[11px]"
          >
            <svg
              aria-hidden="true"
              className={`w-3.5 h-3.5 transition-transform duration-200 ${sidebarCollapsed ? 'rotate-180' : ''}`}
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
            </svg>
            {!sidebarCollapsed && <span>Collapse</span>}
          </button>
        </div>
      </aside>

      <div className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[var(--surface)] border-t border-[var(--rule)] flex items-center justify-around py-2 px-1">
        {MOBILE_PRIMARY.map((id) => {
          const item = NAV_ITEMS.find((x) => x.id === id);
          if (!item) return null;
          const Icon = item.icon;
          const isActive = currentView === id;
          return (
            <button
              type="button"
              key={id}
              onClick={() => onNavigate(id)}
              className={`flex flex-col items-center gap-1 p-1 text-[10px] font-medium ${
                isActive ? 'text-[var(--accent)] font-semibold' : 'text-[var(--muted)]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
        <button
          type="button"
          onClick={() => setMoreOpen(!moreOpen)}
          className="flex flex-col items-center gap-1 p-1 text-[10px] font-medium text-[var(--muted)]"
        >
          <svg aria-hidden="true" className="w-4 h-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h16M4 18h16" />
          </svg>
          <span>More</span>
        </button>
      </div>

      {moreOpen && (
        <div className="md:hidden fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex flex-col justify-end">
          <div className="drawer-enter bg-[var(--surface)] border-t border-[var(--rule)] rounded-t-xl p-4 max-h-[70vh] overflow-y-auto space-y-2 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-[var(--rule)]">
              <span className="font-semibold text-xs uppercase tracking-wider text-[var(--muted)]">All Views</span>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    setLogoutOpen(true);
                  }}
                  className="text-xs font-medium text-[var(--danger)] px-2 py-1"
                >
                  Logout
                </button>
                <button
                  type="button"
                  onClick={() => setMoreOpen(false)}
                  className="text-xs font-mono-data text-[var(--muted)] px-2 py-1"
                >
                  Close
                </button>
              </div>
            </div>
            <div className="space-y-4">
              {NAV_GROUPS.map((group) => (
                <div key={group.label} className="space-y-1.5">
                  <div className="text-[11px] font-medium text-[var(--muted)] px-1">{group.label}</div>
                  <div className="grid grid-cols-2 gap-2">
                    {group.items.map((item) => {
                      const Icon = item.icon;
                      const isActive = currentView === item.id;
                      return (
                        <button
                          type="button"
                          key={item.id}
                          onClick={() => {
                            onNavigate(item.id);
                            setMoreOpen(false);
                          }}
                          className={`flex items-center gap-2 p-2.5 rounded-md text-xs font-medium text-left ${
                            isActive ? 'bg-[var(--surface-2)] text-[var(--ink)] font-semibold' : 'text-[var(--muted)]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                          <span>{item.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="flex-1 flex flex-col md:h-screen md:overflow-y-auto min-w-0 pb-16 md:pb-0">
        <header className="h-14 border-b border-[var(--rule)] bg-[var(--bg)] px-4 md:px-6 flex items-center justify-between shrink-0 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-medium text-[var(--ink)] truncate">
              {NAV_ITEMS.find((n) => n.id === currentView)?.label || currentView}
            </span>
          </div>

          <div className="flex items-center gap-2 md:gap-3">
            {/* Mobile: icons only. Desktop: text labels. */}
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              title={refreshing ? 'Refreshing…' : 'Refresh'}
              aria-label={refreshing ? 'Refreshing' : 'Refresh'}
              aria-busy={refreshing}
              className={`${headerBtn} p-2 md:hidden disabled:opacity-40 disabled:pointer-events-none`}
            >
              <IconRefresh className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing}
              aria-busy={refreshing}
              className="btn-secondary text-xs hidden md:inline-flex disabled:opacity-40 disabled:pointer-events-none"
            >
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>

            <button
              type="button"
              onClick={toggleTheme}
              title={`Theme: ${theme}. Click to switch.`}
              aria-label={`Theme ${theme}. Click to switch.`}
              className={`${headerBtn} p-2 md:px-2.5 md:py-1.5 md:gap-1.5`}
            >
              {theme === 'dark' ? <IconMoon /> : <IconSun />}
              <span className="hidden md:inline text-[10px] font-mono-data uppercase tracking-wide">{theme}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsCmdOpen(true)}
              title="Command Menu (Ctrl+K)"
              aria-label="Command Menu"
              className={`${headerBtn} p-2 md:hidden`}
            >
              <IconCommand />
            </button>
            <button
              type="button"
              onClick={() => setIsCmdOpen(true)}
              className="hidden md:flex text-xs px-2.5 py-1.5 rounded-md font-mono-data text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--hover-fill)] transition-colors items-center gap-2"
            >
              <span>Command Menu</span>
              <span className="text-[10px] px-1 py-0.5 bg-[var(--surface-2)] border border-[var(--rule)] rounded">
                Ctrl+K
              </span>
            </button>
          </div>
        </header>

        <main className="flex-1 px-6 md:px-8 py-8 max-w-[1280px] w-full mx-auto space-y-8">
          <div key={currentView} className="page-enter">
            {children}
          </div>
        </main>
      </div>
    </div>
  );
}
