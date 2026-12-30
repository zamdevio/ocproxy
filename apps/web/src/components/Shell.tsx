import type React from 'react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { machineIconKey } from '../lib/machineIcon';
import { useTheme } from '../theme';
import { BrandMark } from './BrandMark';
import { CommandPalette } from './CommandPalette';
import { ConfirmDialog } from './Dialog';
import {
  IconBackup,
  IconClients,
  IconConfig,
  IconContext,
  IconEgress,
  IconExpose,
  IconFailover,
  IconInspector,
  IconLogs,
  IconModels,
  IconNodes,
  IconOverview,
  IconPairing,
  IconPlayground,
  IconPolicies,
  IconProviders,
  IconSessions,
  IconSettings,
  IconTailscale,
  IconUsage,
} from './Icons';
import { MachineIcon } from './MachineIcon';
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
      { id: 'inspector', label: 'Inspector', icon: IconInspector },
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
      { id: 'failover', label: 'Failover', icon: IconFailover },
      { id: 'policies', label: 'Policies', icon: IconPolicies },
      { id: 'context', label: 'Context', icon: IconContext },
      { id: 'egress', label: 'Egress', icon: IconEgress },
    ],
  },
  {
    label: 'Access',
    items: [
      { id: 'sessions', label: 'Sessions', icon: IconSessions },
      { id: 'pairing', label: 'Pairing', icon: IconPairing },
      { id: 'playground', label: 'Playground', icon: IconPlayground },
    ],
  },
  {
    label: 'Exposure',
    items: [
      { id: 'tunnel', label: 'Tunnel', icon: IconExpose },
      { id: 'tailscale', label: 'Tailscale', icon: IconTailscale },
    ],
  },
  {
    label: 'System',
    items: [
      { id: 'settings', label: 'Settings', icon: IconSettings },
      { id: 'config', label: 'Config', icon: IconConfig },
      { id: 'backup', label: 'Backup', icon: IconBackup },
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

export function Shell({ currentView, onNavigate, onRefresh, children }: ShellProps) {
  const { preference, setPreference } = useTheme();
  const [isCmdOpen, setIsCmdOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [appearanceOpen, setAppearanceOpen] = useState(false);
  const [machine, setMachine] = useState<{
    hostname?: string;
    version?: string;
    port?: number;
    host?: string;
    os?: { family?: string | null; distro?: string | null; label?: string };
  }>({});
  const iconKey = machineIconKey(machine.os);
  const letter = (machine.hostname || 'M').slice(0, 1).toUpperCase();
  const profileRef = useRef<HTMLDivElement>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    const cookie = document.cookie.match(/(?:^|; )sidebar=(collapsed|expanded)(?:;|$)/);
    if (cookie?.[1] === 'collapsed') return true;
    if (cookie?.[1] === 'expanded') return false;
    return localStorage.getItem('ocp_sidebar') === 'collapsed';
  });

  useEffect(() => {
    void api
      .getStatus()
      .then((status) =>
        setMachine({
          hostname: status?.hostname,
          version: status?.version,
          port: status?.port,
          host: status?.services?.find((srv: { name?: string }) => srv.name === 'proxy')?.host,
          os: status?.os,
        }),
      )
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!profileOpen) return;
    const close = (event: MouseEvent) => {
      if (!profileRef.current?.contains(event.target as Node)) {
        setProfileOpen(false);
        setAppearanceOpen(false);
      }
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [profileOpen]);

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
        className={`hidden md:flex md:sticky md:top-0 md:h-screen md:flex-col md:overflow-hidden bg-[var(--bg)] border-r border-[var(--rule)] shrink-0 ${
          sidebarCollapsed ? 'w-14' : 'w-[220px]'
        }`}
      >
        <div
          className={`flex items-center justify-between shrink-0 bg-[var(--bg)] ${
            sidebarCollapsed ? 'pt-3 pb-1 justify-center' : 'px-4 pt-4 pb-2'
          }`}
        >
          <div className={`flex items-center overflow-hidden ${sidebarCollapsed ? '' : 'gap-2.5'}`}>
            <div className="text-[var(--ink)] shrink-0">
              <BrandMark className={sidebarCollapsed ? 'w-6 h-6' : 'w-5 h-5'} />
            </div>
            {!sidebarCollapsed && (
              <div className="flex flex-col truncate">
                <span className="font-bold text-xs tracking-tight font-mono-data">ocproxy</span>
                <span className="text-[10px] font-mono-data text-[var(--muted)]">v{version}</span>
              </div>
            )}
          </div>
        </div>

        <div className={`pb-1 shrink-0 ${sidebarCollapsed ? 'flex justify-center' : 'px-2'}`}>
          <button
            type="button"
            onClick={() => setIsCmdOpen(true)}
            title="Search (Ctrl+K)"
            aria-label="Search"
            className={`sidebar-search flex items-center rounded-lg bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] transition-colors text-xs ${
              sidebarCollapsed ? 'sidebar-search is-collapsed h-6 w-6 justify-center px-0' : 'h-8 gap-2 w-full px-2.5'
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

        <nav
          ref={navRef}
          className={`sidebar-nav flex-1 overflow-y-auto pb-2 ${sidebarCollapsed ? 'is-collapsed px-1.5' : 'px-2'}`}
        >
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
          className={`sidebar-collapse shrink-0 bg-[var(--surface)] rounded-t-2xl shadow-[0_-8px_16px_rgba(0,0,0,0.04)] ${
            sidebarCollapsed ? 'px-1 py-0.5' : 'px-2 py-1'
          }`}
        >
          <button
            type="button"
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
            title="Toggle Sidebar (Ctrl+B)"
            className={`sidebar-collapse-btn flex items-center justify-center gap-2 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--hover-fill)] text-[11px] ${
              sidebarCollapsed ? 'h-6 w-6 mx-auto' : 'w-full h-7'
            }`}
          >
            <svg
              aria-hidden="true"
              className={`w-3.5 h-3.5 ${sidebarCollapsed ? 'rotate-180' : ''}`}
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

            <div ref={profileRef} className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((open) => !open)}
                aria-expanded={profileOpen}
                aria-label="Profile menu"
                className={`${headerBtn} p-1.5 md:pl-1.5 md:pr-2 md:py-1 md:gap-2 rounded-full`}
              >
                <MachineIcon icon={iconKey} letter={letter} className="w-6 h-6" />
                <span className="hidden md:flex flex-col items-start min-w-0">
                  <span className="text-[12px] font-medium text-[var(--ink)] max-w-[140px] truncate leading-tight">
                    {machine.hostname || 'This machine'}
                  </span>
                  <span className="text-[10px] text-[var(--muted)] max-w-[140px] truncate leading-tight">
                    {machine.os?.label || 'This machine'}
                  </span>
                </span>
                <svg
                  aria-hidden="true"
                  className="hidden md:block w-3.5 h-3.5 text-[var(--muted)]"
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M19 9l-7 7-7-7" />
                </svg>
              </button>
              {profileOpen ? (
                <div className="absolute right-0 top-full mt-2 w-60 rounded-xl border border-[var(--rule)] bg-[var(--surface)] shadow-md py-1.5 z-40">
                  <div className="px-3 py-2 flex items-center gap-2.5">
                    <MachineIcon icon={iconKey} letter={letter} className="w-8 h-8" />
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[var(--ink)] truncate">
                        {machine.hostname || 'This machine'}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {machine.os?.label || 'Unknown'} · v{machine.version || '—'} · {machine.host || '127.0.0.1'}:
                        {machine.port || 7410}
                      </div>
                    </div>
                  </div>
                  <div className="my-1 border-t border-[var(--rule)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      onNavigate('settings');
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-[var(--ink)] hover:bg-[var(--hover-fill)]"
                  >
                    Settings
                  </button>
                  <div
                    className="relative"
                    onMouseEnter={() => setAppearanceOpen(true)}
                    onMouseLeave={() => setAppearanceOpen(false)}
                  >
                    <button
                      type="button"
                      onClick={() => setAppearanceOpen(true)}
                      className="w-full flex items-center justify-between px-3 py-1.5 text-[13px] text-[var(--ink)] hover:bg-[var(--hover-fill)]"
                    >
                      <span>Theme</span>
                      <span className="text-[12px] text-[var(--muted)]">
                        {preference === 'system' ? 'System' : preference === 'light' ? 'Light' : 'Dark'} ›
                      </span>
                    </button>
                    {appearanceOpen ? (
                      <div className="absolute right-full top-0 mr-1 w-32 rounded-xl border border-[var(--rule)] bg-[var(--surface)] shadow-md py-1">
                        {(['system', 'light', 'dark'] as const).map((option) => (
                          <button
                            key={option}
                            type="button"
                            onClick={() => {
                              setPreference(option);
                              setAppearanceOpen(false);
                            }}
                            className="w-full flex items-center justify-between px-3 py-1.5 text-[13px] text-[var(--ink)] hover:bg-[var(--hover-fill)]"
                          >
                            <span>{option === 'system' ? 'System' : option === 'light' ? 'Light' : 'Dark'}</span>
                            {preference === option ? <span aria-hidden="true">✓</span> : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                  </div>
                  <div className="my-1 border-t border-[var(--rule)]" />
                  <button
                    type="button"
                    onClick={() => {
                      setProfileOpen(false);
                      setLogoutOpen(true);
                    }}
                    className="w-full text-left px-3 py-1.5 text-[13px] text-[var(--ink)] hover:bg-[var(--hover-fill)]"
                  >
                    Sign out
                  </button>
                </div>
              ) : null}
            </div>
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
