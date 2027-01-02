import { useEffect, useState } from 'react';
import { api } from '../api';
import { ICON_BTN, ICON_BTN_DANGER, IconDelete, IconEdit, IconMint } from '../components/ActionIcons';
import { type Column, DataTable, Pager, pageSlice } from '../components/DataTable';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { ModelAllowlistPicker } from '../components/ModelAllowlistPicker';
import { PageHeader } from '../components/PageHeader';
import { type ProviderChoice, ProviderPicker, providerChoices } from '../components/ProviderPicker';
import { QrSvg } from '../components/QrSvg';
import { useToast } from '../components/Toasts';
import { formatDateTime, useTimeZone } from '../lib/time';
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';
import { usePageRefresh } from '../usePageRefresh';

type SessionTab = 'dashboard' | 'nodes';

/** Tab labels must not collide with sidebar "Nodes" (inventory). */
const TABS: { id: SessionTab; label: string }[] = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'nodes', label: 'Node tokens' },
];

interface SessionRow {
  id: string;
  created: number;
  seen: number;
  requests: number;
  label: string;
  surface?: string;
  host?: string;
  current: boolean;
}

const SURFACE_LABEL: Record<string, string> = {
  local: 'local',
  tailscale: 'tailnet',
  cloudflared: 'tunnel',
  outside: 'outside',
  unknown: 'unknown',
};

type NodeTokenRow = {
  name: string;
  prefix: string;
  upstreams: string[];
  scopes: string[];
  allowed_models?: string[];
  denied_models?: string[];
  rate_limit_rpm?: number;
  last_used_at: number | null;
  issued_at: string | null;
  expires_at: string | null;
};

type RevealPayload = { name: string; token: string; enrollment: string; url: string };

function when(value: number): string {
  if (!value) return '—';
  return formatDateTime(value);
}

function parseTab(): SessionTab {
  // Match App hash style: `#/sessions` or `#/sessions?tab=nodes` (also accept legacy `#sessions…`).
  const hash = window.location.hash.replace(/^#\/?/, '');
  const path = (hash.split('?')[0] ?? '').split('/')[0] ?? '';
  if (path !== 'sessions') return 'dashboard';
  const q = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const tab = new URLSearchParams(q).get('tab');
  return tab === 'nodes' ? 'nodes' : 'dashboard';
}

function writeTab(tab: SessionTab) {
  const next = tab === 'dashboard' ? '#/sessions' : `#/sessions?tab=${tab}`;
  if (window.location.hash !== next) window.location.hash = next;
}

function allowlistSummary(row: NodeTokenRow): string {
  const parts: string[] = [];
  parts.push(
    row.upstreams.length ? `${row.upstreams.length} provider${row.upstreams.length === 1 ? '' : 's'}` : 'all providers',
  );
  if (row.allowed_models?.length)
    parts.push(`${row.allowed_models.length} model${row.allowed_models.length === 1 ? '' : 's'} allowed`);
  if (row.denied_models?.length)
    parts.push(`${row.denied_models.length} model${row.denied_models.length === 1 ? '' : 's'} denied`);
  if (row.rate_limit_rpm != null) parts.push(`${row.rate_limit_rpm} rpm`);
  return parts.join(' · ');
}

function allowlistDetail(row: NodeTokenRow): string {
  const parts: string[] = [];
  parts.push(row.upstreams.length ? `providers: ${row.upstreams.join(', ')}` : 'providers: all');
  if (row.allowed_models?.length) parts.push(`allowed: ${row.allowed_models.join(', ')}`);
  if (row.denied_models?.length) parts.push(`denied: ${row.denied_models.join(', ')}`);
  if (row.rate_limit_rpm != null) parts.push(`${row.rate_limit_rpm} rpm`);
  return parts.join(' · ');
}

export function SessionsView() {
  useTimeZone();
  const [tab, setTab] = useState<SessionTab>(() => parseTab());
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [max, setMax] = useState(5);
  const [presets, setPresets] = useState<number[]>([3, 5, 10, 20]);
  const [custom, setCustom] = useState('5');
  const [loading, setLoading] = useState(true);
  const [sessionsPage, setSessionsPage] = useState(1);
  const [sessionsPageSize, setSessionsPageSize] = useState(25);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [revokeOthers, setRevokeOthers] = useState(false);
  const [revokeAll, setRevokeAll] = useState(false);
  const [revokeRemote, setRevokeRemote] = useState(false);
  const [revokeSurface, setRevokeSurface] = useState<'cloudflared' | 'tailscale' | 'outside' | null>(null);
  const [revokeHostOpen, setRevokeHostOpen] = useState(false);
  const [revokeHost, setRevokeHost] = useState('');

  const [links, setLinks] = useState<NodeTokenRow[]>([]);
  const [linksLoading, setLinksLoading] = useState(false);
  const [mintName, setMintName] = useState('');
  const [mintUrl, setMintUrl] = useState('');
  const [mintUpstreams, setMintUpstreams] = useState<string[]>([]);
  const [mintAllowedModels, setMintAllowedModels] = useState<string[]>([]);
  const [mintDeniedModels, setMintDeniedModels] = useState<string[]>([]);
  const [upstreamOptions, setUpstreamOptions] = useState<ProviderChoice[]>([]);
  const [upstreamsLoading, setUpstreamsLoading] = useState(false);
  const [upstreamsError, setUpstreamsError] = useState<string | null>(null);
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, string[]>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [editToken, setEditToken] = useState<NodeTokenRow | null>(null);
  const [editTokenUpstreams, setEditTokenUpstreams] = useState<string[]>([]);
  const [editTokenModels, setEditTokenModels] = useState<string[]>([]);
  const [editTokenDenied, setEditTokenDenied] = useState<string[]>([]);
  const [editTokenExpires, setEditTokenExpires] = useState('');
  const [linksPage, setLinksPage] = useState(1);
  const [linksPageSize, setLinksPageSize] = useState(10);
  const [editTokenSaving, setEditTokenSaving] = useState(false);
  const [mintExpires, setMintExpires] = useState('30d');
  const [mintBusy, setMintBusy] = useState(false);
  const [reveal, setReveal] = useState<RevealPayload | null>(null);
  const [rotateTarget, setRotateTarget] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<string | null>(null);
  const [copied, setCopied] = useState<'token' | 'enrollment' | null>(null);

  const { showToast } = useToast();
  const local = useLocalControl();

  const loadSessions = async () => {
    try {
      const res = await api.getSessions();
      setRows(res.sessions ?? []);
      setMax(res.max ?? 5);
      setCustom(String(res.max ?? 5));
      setPresets(res.presets ?? [3, 5, 10, 20]);
    } catch (err: any) {
      showToast(err.message || 'Failed to load sessions', 'error');
    } finally {
      setLoading(false);
    }
  };

  const loadLinks = async () => {
    try {
      setLinksLoading(true);
      const res = await api.getNodeTokens();
      setLinks(res.links ?? []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load node enrollment tokens', 'error');
    } finally {
      setLinksLoading(false);
    }
  };

  useEffect(() => {
    void loadSessions();
  }, []);

  const loadProviders = () => {
    setUpstreamsLoading(true);
    api
      .getUpstreams()
      .then((res) => setUpstreamOptions(providerChoices(res)))
      .catch((err: any) => setUpstreamsError(err.message || 'Failed to load providers'))
      .finally(() => setUpstreamsLoading(false));
  };

  const loadModels = () => {
    setModelsLoading(true);
    api
      .getModelsRich()
      .then((res) => {
        const map: Record<string, string[]> = {};
        for (const upstream of res?.upstreams ?? []) {
          if (upstream.enabled === false) continue;
          map[String(upstream.name)] = (upstream.models ?? [])
            .map((model: any) => String(model?.id ?? '').trim())
            .filter(Boolean);
        }
        setModelsByProvider(map);
      })
      .catch((err: any) => setModelsError(err.message || 'Failed to load provider models'))
      .finally(() => setModelsLoading(false));
  };

  useEffect(() => {
    if (tab === 'nodes') {
      void loadLinks();
      if (upstreamOptions.length === 0) loadProviders();
      if (Object.keys(modelsByProvider).length === 0) loadModels();
    }
  }, [tab]);

  useEffect(() => {
    const onHash = () => setTab(parseTab());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  usePageRefresh(() => {
    void loadSessions();
    if (tab === 'nodes') void loadLinks();
  }, 'sessions');

  const selectTab = (next: SessionTab) => {
    setTab(next);
    writeTab(next);
  };

  const saveMax = async (value: number) => {
    try {
      await api.setSessionMax(value);
      showToast(`Active session limit set to ${value}`, 'success');
      await loadSessions();
    } catch (err: any) {
      showToast(err.message || 'Could not update the session limit', 'error');
    }
  };

  const mintLink = async () => {
    try {
      setMintBusy(true);
      const res = await api.createNodeToken({
        name: mintName.trim() || undefined,
        url: mintUrl.trim() || undefined,
        upstreams: mintUpstreams.length ? mintUpstreams : undefined,
        allowed_models: mintAllowedModels.length ? mintAllowedModels : undefined,
        denied_models: mintDeniedModels.length ? mintDeniedModels : undefined,
        expires: mintExpires.trim() || '30d',
      });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      setMintName('');
      setMintAllowedModels([]);
      setMintDeniedModels([]);
      showToast(`Node session ${res.name} minted — copy or scan once`, 'success');
      await loadLinks();
    } catch (err: any) {
      showToast(err.message || 'Failed to mint node session token', 'error');
    } finally {
      setMintBusy(false);
    }
  };

  const rotateLink = async (name: string) => {
    try {
      const res = await api.rotateNodeToken(name, { expires: '30d' });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      showToast(`Minted new token ${res.name} (kept ${name}) — primary can enroll`, 'success');
      await loadLinks();
    } catch (err: any) {
      showToast(err.message || 'Failed to mint new token', 'error');
    }
  };

  const formatExpiry = (value: string | null): string => {
    if (!value) return '—';
    if (value === 'never') return 'never';
    const t = Date.parse(value);
    return Number.isFinite(t) ? formatDateTime(t) : value;
  };

  if (loading && rows.length === 0 && tab === 'dashboard') {
    return <LoadingBlock label="Loading sessions" />;
  }

  const singleCurrent = rows.length === 1 && rows[0]?.current === true;

  const sessionColumns: Array<Column<any>> = [
    {
      key: 'session',
      header: 'Session',
      render: (row: any) => (
        <>
          <div className="font-mono-data">{row.id}</div>
          <div className="text-[var(--muted)] truncate max-w-xs">{row.label}</div>
          {row.current ? <div className="text-[var(--live)]">This session</div> : null}
        </>
      ),
    },
    {
      key: 'surface',
      header: 'Surface',
      render: (row: any) => (
        <>
          <div className="font-mono-data">{SURFACE_LABEL[row.surface ?? 'unknown'] ?? row.surface}</div>
          {row.host ? <div className="text-[var(--muted)] truncate max-w-[12rem]">{row.host}</div> : null}
        </>
      ),
    },
    {
      key: 'seen',
      header: 'Last seen',
      cellClass: 'font-mono-data',
      render: (row: any) => when(row.seen),
    },
    {
      key: 'created',
      header: 'Created',
      cellClass: 'font-mono-data',
      render: (row: any) => when(row.created),
    },
    {
      key: 'requests',
      header: 'Requests',
      align: 'right',
      cellClass: 'text-right font-mono-data',
      render: (row: any) => row.requests,
    },
    {
      key: 'action',
      header: '',
      align: 'right',
      cellClass: 'text-right whitespace-nowrap',
      render: (row: any) => (
        <button
          type="button"
          className="btn-danger text-[11px] py-1 px-2"
          disabled={!singleCurrent && row.current}
          title={
            !singleCurrent && row.current
              ? 'This is your current session'
              : singleCurrent && row.current
                ? 'Revoke your only session and sign out'
                : undefined
          }
          onClick={() => setRevokeId(row.id)}
        >
          Revoke
        </button>
      ),
    },
  ];

  const nodeSessionColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Name',
      render: (row: any) => (
        <>
          <div className="font-semibold">{row.name}</div>
          <div className="font-mono-data text-[var(--muted)]">{row.prefix}…</div>
        </>
      ),
    },
    {
      key: 'allowlist',
      header: 'Allowlist',
      truncate: true,
      cellClass: 'text-[var(--muted)]',
      title: (row: any) => allowlistDetail(row),
      render: (row: any) => allowlistSummary(row),
    },
    {
      key: 'last_used',
      header: 'Last used',
      cellClass: 'font-mono-data',
      render: (row: any) => (row.last_used_at ? when(row.last_used_at) : '—'),
    },
    {
      key: 'expires',
      header: 'Expires',
      cellClass: 'font-mono-data',
      render: (row: any) => formatExpiry(row.expires_at),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cellClass: 'text-right whitespace-nowrap',
      render: (row: any) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            className={ICON_BTN}
            title={`Edit allowlist for ${row.name}`}
            aria-label={`Edit allowlist for ${row.name}`}
            onClick={() => {
              setEditToken(row);
              setEditTokenUpstreams(row.upstreams ?? []);
              setEditTokenModels(row.allowed_models ?? []);
              setEditTokenDenied(row.denied_models ?? []);
              setEditTokenExpires(row.expires_at ?? '30d');
            }}
          >
            <IconEdit />
          </button>
          <button
            type="button"
            className={ICON_BTN}
            title={`Mint new token for ${row.name}`}
            aria-label={`Mint new token for ${row.name}`}
            onClick={() => setRotateTarget(row.name)}
          >
            <IconMint />
          </button>
          <button
            type="button"
            className={ICON_BTN_DANGER}
            title={`Revoke ${row.name}`}
            aria-label={`Revoke ${row.name}`}
            onClick={() => setRevokeTarget(row.name)}
          >
            <IconDelete />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader
        title="Sessions"
        description="Browser sessions for this dashboard, plus worker node-session tokens (`nodes rotate`) when this box mints for primaries. Remote inventory stays under sidebar Nodes."
      />
      <div className="space-y-4">
        <div
          className="flex flex-wrap gap-1 p-1 rounded-md border border-[var(--rule)] bg-[var(--surface-2)] w-fit"
          role="tablist"
          aria-label="Sessions sections"
        >
          {TABS.map((item) => (
            <button
              type="button"
              role="tab"
              key={item.id}
              aria-selected={tab === item.id}
              data-session-tab={item.id}
              onClick={() => selectTab(item.id)}
              className={`px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors ${
                tab === item.id
                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>
      </div>

      {tab === 'dashboard' ? (
        <>
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-3">
            <div className="text-sm font-semibold">Maximum active sessions</div>
            <div className="flex flex-wrap gap-2">
              {presets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  className={preset === max ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
                  onClick={() => void saveMax(preset)}
                >
                  {preset}
                </button>
              ))}
            </div>
            <form
              className="flex gap-2 max-w-xs"
              onSubmit={(e) => {
                e.preventDefault();
                void saveMax(Number(custom));
              }}
            >
              <input
                type="number"
                min={1}
                max={50}
                value={custom}
                onChange={(e) => setCustom(e.target.value)}
                className="w-full font-mono-data"
                aria-label="Custom session limit"
              />
              <button type="submit" className="btn-secondary text-xs">
                Set
              </button>
            </form>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
            <div className="p-3 border-b border-[var(--rule)] flex items-center justify-between">
              <span className="text-xs font-semibold text-[var(--muted)]">
                {rows.length} active · limit {max}
              </span>
              <span className="flex gap-2">
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={singleCurrent || !rows.some((row) => row.surface !== 'local')}
                  onClick={() => setRevokeRemote(true)}
                  title={
                    singleCurrent
                      ? 'Only your current session is active — use Revoke in the row.'
                      : 'Tunnel, tailnet, outside, and sessions from before surfaces were recorded'
                  }
                >
                  Revoke remote
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={singleCurrent}
                  title={singleCurrent ? 'Only your current session is active — use Revoke in the row.' : undefined}
                  onClick={() => setRevokeHostOpen(true)}
                >
                  Revoke host
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={singleCurrent}
                  onClick={() => setRevokeSurface('cloudflared')}
                  title={
                    singleCurrent
                      ? 'Only your current session is active — use Revoke in the row.'
                      : 'End sessions created through the quick or named tunnel'
                  }
                >
                  Revoke tunnel
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={singleCurrent}
                  onClick={() => setRevokeSurface('tailscale')}
                  title={
                    singleCurrent
                      ? 'Only your current session is active — use Revoke in the row.'
                      : 'End sessions created on the tailnet'
                  }
                >
                  Revoke tailnet
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={singleCurrent}
                  title={singleCurrent ? 'Only your current session is active — use Revoke in the row.' : undefined}
                  onClick={() => setRevokeOthers(true)}
                >
                  Revoke others
                </button>
                <button
                  type="button"
                  className="btn-danger text-[11px] py-1 px-2"
                  disabled={!local || singleCurrent}
                  title={
                    singleCurrent
                      ? 'Only your current session is active — use Revoke in the row.'
                      : local
                        ? undefined
                        : LOCAL_ONLY_REASON
                  }
                  onClick={() => setRevokeAll(true)}
                >
                  Revoke all
                </button>
              </span>
            </div>
            <div className="bg-[var(--surface)] border-t border-[var(--rule)] rounded-lg overflow-hidden">
              <DataTable
                columns={sessionColumns}
                rows={pageSlice(rows, sessionsPage, sessionsPageSize)}
                rowKey={(row: any) => row.id}
              />
              <Pager
                page={sessionsPage}
                pageSize={sessionsPageSize}
                total={rows.length}
                onPage={setSessionsPage}
                onPageSize={(size: number) => {
                  setSessionsPageSize(size);
                  setSessionsPage(1);
                }}
              />
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-4">
            <div>
              <div className="text-sm font-semibold">Mint node session (`nodes rotate`)</div>
              <p className="text-xs text-[var(--muted)] mt-1">
                Worker-side session tokens for primaries. Each mint creates a new credential (rotate does not replace).
                Show-once QR; the primary never lists this table.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="sess-mint-name" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Credential name (optional)
                </label>
                <input
                  id="sess-mint-name"
                  className="w-full font-mono-data"
                  value={mintName}
                  onChange={(e) => setMintName(e.target.value)}
                  placeholder="leave blank to auto-generate"
                />
                <p className="text-[11px] text-[var(--muted)] mt-1">Shown in this list on this worker.</p>
              </div>
              <div>
                <label htmlFor="sess-mint-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Advertise URL (optional)
                </label>
                <input
                  id="sess-mint-url"
                  className="w-full font-mono-data"
                  value={mintUrl}
                  onChange={(e) => setMintUrl(e.target.value)}
                  placeholder="https://worker.example.com:7410"
                />
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  How primaries reach this worker; blank uses this page's address.
                </p>
              </div>
              <div>
                <label htmlFor="sess-mint-exp" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Expiry
                </label>
                <input
                  id="sess-mint-exp"
                  className="w-full font-mono-data"
                  value={mintExpires}
                  onChange={(e) => setMintExpires(e.target.value)}
                  placeholder="30d or never"
                />
              </div>
            </div>
            <ProviderPicker
              options={upstreamOptions}
              selected={mintUpstreams}
              onChange={setMintUpstreams}
              loading={upstreamsLoading}
              error={upstreamsError}
              emptyNote="Nothing selected: the default node allowlist is used (opencode-free when configured, else the default provider)."
            />
            <ModelAllowlistPicker
              providers={mintUpstreams}
              modelsByProvider={modelsByProvider}
              selected={mintAllowedModels}
              onChange={setMintAllowedModels}
              loading={modelsLoading}
              error={modelsError}
            />
            <ModelAllowlistPicker
              providers={mintUpstreams}
              modelsByProvider={modelsByProvider}
              selected={mintDeniedModels}
              onChange={setMintDeniedModels}
              loading={modelsLoading}
              error={modelsError}
              mode="deny"
            />
            <button type="button" className="btn-primary text-xs" disabled={mintBusy} onClick={() => void mintLink()}>
              {mintBusy ? 'Minting…' : 'Mint token (show once)'}
            </button>
          </div>

          {linksLoading && links.length === 0 ? (
            <LoadingBlock label="Loading node session tokens" />
          ) : links.length === 0 ? (
            <EmptyState
              title="No node session tokens"
              description="When this machine is a worker, mint tokens here for primaries to Scan. The primary never lists this table."
              actionText="Mint token"
              onAction={() => void mintLink()}
            />
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
              <div className="p-3 border-b border-[var(--rule)] text-xs font-semibold text-[var(--muted)]">
                {links.length} node session token{links.length === 1 ? '' : 's'} on this worker
              </div>
              <div className="overflow-hidden">
                <DataTable
                  columns={nodeSessionColumns}
                  rows={pageSlice(links, linksPage, linksPageSize)}
                  rowKey={(row: any) => row.name}
                />
              </div>
              <Pager
                page={linksPage}
                pageSize={linksPageSize}
                total={links.length}
                onPage={setLinksPage}
                onPageSize={(size) => {
                  setLinksPageSize(size);
                  setLinksPage(1);
                }}
              />
            </div>
          )}
        </>
      )}

      <Dialog
        isOpen={Boolean(editToken)}
        onClose={() => setEditToken(null)}
        title={`Edit node token · ${editToken?.name ?? ''}`}
        wide
      >
        {editToken ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editTokenUpstreams.length) {
                showToast('Pick at least one provider', 'error');
                return;
              }
              setEditTokenSaving(true);
              api
                .updateNodeToken(editToken.name, {
                  upstreams: editTokenUpstreams,
                  allowed_models: editTokenModels,
                  denied_models: editTokenDenied,
                  expires: editTokenExpires.trim() || '30d',
                })
                .then(() => {
                  showToast(`Updated ${editToken.name}`, 'success');
                  setEditToken(null);
                  return loadLinks();
                })
                .catch((err: any) => showToast(err.message || 'Failed to update node token', 'error'))
                .finally(() => setEditTokenSaving(false));
            }}
            className="space-y-4"
          >
            <p className="text-[11px] text-[var(--muted)]">
              Editing an existing node token does not reveal or replace its secret. Use the mint button on the row to
              issue a new secret.
            </p>
            <ProviderPicker
              options={upstreamOptions}
              selected={editTokenUpstreams}
              onChange={setEditTokenUpstreams}
              loading={upstreamsLoading}
              error={upstreamsError}
              emptyNote="Pick at least one provider."
            />
            <ModelAllowlistPicker
              providers={editTokenUpstreams}
              modelsByProvider={modelsByProvider}
              selected={editTokenModels}
              onChange={setEditTokenModels}
              loading={modelsLoading}
              error={modelsError}
            />
            <ModelAllowlistPicker
              providers={editTokenUpstreams}
              modelsByProvider={modelsByProvider}
              selected={editTokenDenied}
              onChange={setEditTokenDenied}
              loading={modelsLoading}
              error={modelsError}
              mode="deny"
            />
            <div>
              <label htmlFor="sess-edit-token-exp" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Expires: 30d / 12h / never or an ISO date
              </label>
              <input
                id="sess-edit-token-exp"
                type="text"
                value={editTokenExpires}
                onChange={(e) => setEditTokenExpires(e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setEditToken(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={editTokenSaving}>
                {editTokenSaving ? 'Saving…' : 'Save'}
              </button>
            </div>
          </form>
        ) : null}
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(revokeId)}
        onClose={() => setRevokeId(null)}
        onConfirm={() => {
          const id = revokeId;
          if (!id) return;
          const target = rows.find((row) => row.id === id);
          void api
            .revokeSession(id)
            .then(() => {
              if (target?.current) {
                window.location.href = '/login';
                return;
              }
              return loadSessions();
            })
            .catch((err: Error) => showToast(err.message || 'Could not revoke session', 'error'));
        }}
        title="Revoke session"
        message={
          singleCurrent
            ? 'This is your only active session. Revoking it signs you out and takes you to the login page.'
            : 'That browser will need to sign in again.'
        }
        confirmText="Revoke"
        isDanger
      />
      <ConfirmDialog
        isOpen={revokeRemote}
        onClose={() => setRevokeRemote(false)}
        onConfirm={() => {
          void api
            .revokeSessionsInScope('remote')
            .then((res) => {
              if (res.signed_out) window.location.href = '/login';
              else void loadSessions();
            })
            .catch((err: Error) => showToast(err.message || 'Could not revoke remote sessions', 'error'));
        }}
        title="Revoke remote sessions"
        message={`Ends every session created through the tunnel, the tailnet, or another machine, plus sessions from before surfaces were recorded (shown as unknown). Local sessions stay.${
          rows.find((row) => row.current)?.surface !== 'local'
            ? ' This session is one of them, so you will be signed out.'
            : ''
        }`}
        confirmText="Revoke remote"
        isDanger
      />
      <Dialog isOpen={revokeHostOpen} onClose={() => setRevokeHostOpen(false)} title="Revoke sessions by host">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            const host = revokeHost.trim();
            if (!host) return;
            void api
              .revokeSessionsByHost(host)
              .then((res) => {
                setRevokeHostOpen(false);
                setRevokeHost('');
                showToast(`${res.revoked} session(s) revoked on ${host}`, 'success');
                if (res.signed_out) window.location.href = '/login';
                else void loadSessions();
              })
              .catch((err: any) => showToast(err.message || 'Could not revoke host sessions', 'error'));
          }}
        >
          <div>
            <label htmlFor="sessions-revoke-host" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Hostname or wildcard suffix
            </label>
            <input
              id="sessions-revoke-host"
              type="text"
              required
              placeholder="my-host.trycloudflare.com or *.ts.net"
              value={revokeHost}
              onChange={(e) => setRevokeHost(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" className="btn-secondary" onClick={() => setRevokeHostOpen(false)}>
              Cancel
            </button>
            <button type="submit" className="btn-danger">
              Revoke host
            </button>
          </div>
        </form>
      </Dialog>
      <ConfirmDialog
        isOpen={Boolean(revokeSurface)}
        onClose={() => setRevokeSurface(null)}
        onConfirm={() => {
          const surface = revokeSurface;
          if (!surface) return;
          void api
            .revokeSessionsInScope(surface)
            .then((res) => {
              setRevokeSurface(null);
              showToast(`${res.revoked} session(s) revoked`, 'success');
              if (res.signed_out) window.location.href = '/login';
              else void loadSessions();
            })
            .catch((err: Error) => showToast(err.message || 'Could not revoke sessions', 'error'));
        }}
        title={`Revoke ${revokeSurface === 'tailscale' ? 'tailnet' : 'tunnel'} sessions`}
        message={`End every session created on the ${revokeSurface === 'tailscale' ? 'tailnet' : 'tunnel'} (plus legacy unknown-surface sessions)?`}
        confirmText="Revoke"
        isDanger
      />
      <ConfirmDialog
        isOpen={revokeAll}
        onClose={() => setRevokeAll(false)}
        onConfirm={() => {
          void api
            .revokeAllSessions()
            .then(() => {
              window.location.href = '/login';
            })
            .catch((err: Error) => showToast(err.message || 'Could not revoke all sessions', 'error'));
        }}
        title="Revoke all sessions"
        message="Every signed-in browser, including this one, will need to sign in again. This can only be run from this machine."
        confirmText="Revoke all"
        isDanger
      />
      <ConfirmDialog
        isOpen={revokeOthers}
        onClose={() => setRevokeOthers(false)}
        onConfirm={() => {
          void api
            .revokeOtherSessions()
            .then(() => loadSessions())
            .catch((err: Error) => showToast(err.message || 'Could not revoke other sessions', 'error'));
        }}
        title="Revoke other sessions"
        message="Every other signed-in browser will need to sign in again. This session stays active."
        confirmText="Revoke others"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(rotateTarget)}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => {
          const name = rotateTarget;
          if (!name) return;
          void rotateLink(name);
        }}
        title="Mint new node session"
        message={`Mint a new token from "${rotateTarget}"? The old token stays valid until revoked. Show-once secret for the primary to enroll.`}
        confirmText="Mint new"
      />
      <ConfirmDialog
        isOpen={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => {
          const name = revokeTarget;
          if (!name) return;
          void api
            .deleteNodeToken(name)
            .then(() => {
              showToast(`Revoked ${name}`, 'success');
              return loadLinks();
            })
            .catch((err: any) => showToast(err.message || 'Revoke failed', 'error'));
        }}
        title="Revoke node session"
        message={`Delete "${revokeTarget}" on this worker? Primaries still using that token will fail until they enroll another.`}
        confirmText="Revoke"
        isDanger
      />

      <Dialog isOpen={Boolean(reveal)} onClose={() => setReveal(null)} title="Node session (show once)">
        <div className="space-y-4">
          <p className="text-xs text-[var(--danger)] font-medium">
            Copy or scan now. Plaintext is not shown again on this list.
          </p>
          {reveal ? (
            <>
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <QrSvg text={reveal.enrollment} title="Enrollment QR" />
                <div className="space-y-2 text-xs flex-1 min-w-0">
                  <div>
                    <div className="text-[var(--muted)] mb-1">Name</div>
                    <div className="font-mono-data">{reveal.name}</div>
                  </div>
                  <div>
                    <div className="text-[var(--muted)] mb-1">Worker URL</div>
                    <div className="font-mono-data break-all">{reveal.url}</div>
                  </div>
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)] mb-1">Token</div>
                <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs break-all select-all">
                  {reveal.token}
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)] mb-1">Enrollment JSON</div>
                <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-[11px] break-all select-all max-h-32 overflow-auto">
                  {reveal.enrollment}
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => {
                    void navigator.clipboard.writeText(reveal.token);
                    setCopied('token');
                    showToast('Token copied', 'success');
                    setTimeout(() => setCopied(null), 2000);
                  }}
                >
                  {copied === 'token' ? 'Copied token' : 'Copy token'}
                </button>
                <button
                  type="button"
                  className="btn-primary text-xs"
                  onClick={() => {
                    void navigator.clipboard.writeText(reveal.enrollment);
                    setCopied('enrollment');
                    showToast('Enrollment copied', 'success');
                    setTimeout(() => setCopied(null), 2000);
                  }}
                >
                  {copied === 'enrollment' ? 'Copied enrollment' : 'Copy enrollment'}
                </button>
                <button type="button" className="btn-secondary text-xs" onClick={() => setReveal(null)}>
                  Close
                </button>
              </div>
            </>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
