import { useEffect, useState } from 'react';
import { api } from '../api';
import { ICON_BTN, ICON_BTN_DANGER, IconDelete, IconMint } from '../components/ActionIcons';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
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
  if (row.upstreams.length) parts.push(row.upstreams.join(', '));
  else parts.push('all providers');
  if (row.allowed_models?.length) parts.push(`models: ${row.allowed_models.join(', ')}`);
  if (row.denied_models?.length) parts.push(`deny: ${row.denied_models.join(', ')}`);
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
  const [mintUpstreams, setMintUpstreams] = useState('opencode-free');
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

  useEffect(() => {
    if (tab === 'nodes') void loadLinks();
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
      const upstreams = mintUpstreams
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.createNodeToken({
        name: mintName.trim() || undefined,
        url: mintUrl.trim() || undefined,
        upstreams: upstreams.length ? upstreams : undefined,
        expires: mintExpires.trim() || '30d',
      });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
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
      const res = await api.rotateNodeToken(name, {
        url: mintUrl.trim() || undefined,
        expires: mintExpires.trim() || '30d',
      });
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
                  disabled={!rows.some((row) => row.surface !== 'local')}
                  onClick={() => setRevokeRemote(true)}
                  title="Tunnel, tailnet, outside, and sessions from before surfaces were recorded"
                >
                  Revoke remote
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() => setRevokeHostOpen(true)}
                >
                  Revoke host
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() => setRevokeSurface('cloudflared')}
                  title="End sessions created through the quick or named tunnel"
                >
                  Revoke tunnel
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() => setRevokeSurface('tailscale')}
                  title="End sessions created on the tailnet"
                >
                  Revoke tailnet
                </button>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() => setRevokeOthers(true)}
                >
                  Revoke others
                </button>
                <button
                  type="button"
                  className="btn-danger text-[11px] py-1 px-2"
                  disabled={!local}
                  title={local ? undefined : LOCAL_ONLY_REASON}
                  onClick={() => setRevokeAll(true)}
                >
                  Revoke all
                </button>
              </span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                    <th className="py-2.5 px-3">Session</th>
                    <th className="py-2.5 px-3">Surface</th>
                    <th className="py-2.5 px-3">Last seen</th>
                    <th className="py-2.5 px-3">Created</th>
                    <th className="py-2.5 px-3 text-right">Requests</th>
                    <th className="py-2.5 px-3" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)]">
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <td className="py-3 px-3">
                        <div className="font-mono-data">{row.id}</div>
                        <div className="text-[var(--muted)] truncate max-w-xs">{row.label}</div>
                        {row.current ? <div className="text-[var(--live)]">This session</div> : null}
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-mono-data">{SURFACE_LABEL[row.surface ?? 'unknown'] ?? row.surface}</div>
                        {row.host ? <div className="text-[var(--muted)] truncate max-w-[12rem]">{row.host}</div> : null}
                      </td>
                      <td className="py-3 px-3 font-mono-data">{when(row.seen)}</td>
                      <td className="py-3 px-3 font-mono-data">{when(row.created)}</td>
                      <td className="py-3 px-3 text-right font-mono-data">{row.requests}</td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          className="btn-danger text-[11px] py-1 px-2"
                          disabled={row.current}
                          onClick={() => setRevokeId(row.id)}
                        >
                          Revoke
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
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
                  placeholder="auto"
                />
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
                  placeholder="https://this-host:7410"
                />
              </div>
              <div>
                <label htmlFor="sess-mint-up" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Providers allowlist
                </label>
                <input
                  id="sess-mint-up"
                  className="w-full font-mono-data"
                  value={mintUpstreams}
                  onChange={(e) => setMintUpstreams(e.target.value)}
                  placeholder="opencode-free"
                />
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
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                      <th className="py-2.5 px-3">Name</th>
                      <th className="py-2.5 px-3">Allowlist</th>
                      <th className="py-2.5 px-3">Last used</th>
                      <th className="py-2.5 px-3">Expires</th>
                      <th className="py-2.5 px-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--rule)]">
                    {links.map((row) => (
                      <tr key={row.name}>
                        <td className="py-3 px-3">
                          <div className="font-semibold">{row.name}</div>
                          <div className="font-mono-data text-[var(--muted)]">{row.prefix}…</div>
                        </td>
                        <td className="py-3 px-3 text-[var(--muted)] max-w-sm">
                          <div className="truncate" title={allowlistSummary(row)}>
                            {allowlistSummary(row)}
                          </div>
                        </td>
                        <td className="py-3 px-3 font-mono-data">{row.last_used_at ? when(row.last_used_at) : '—'}</td>
                        <td className="py-3 px-3 font-mono-data">{formatExpiry(row.expires_at)}</td>
                        <td className="py-3 px-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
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
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      <ConfirmDialog
        isOpen={Boolean(revokeId)}
        onClose={() => setRevokeId(null)}
        onConfirm={() => {
          const id = revokeId;
          if (!id) return;
          void api
            .revokeSession(id)
            .then(() => loadSessions())
            .catch((err: Error) => showToast(err.message || 'Could not revoke session', 'error'));
        }}
        title="Revoke session"
        message="That browser will need to sign in again."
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
