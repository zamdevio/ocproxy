import { useEffect, useState } from 'react';
import { api } from '../api';
import { Dialog } from '../components/Dialog';
import { DisabledReason } from '../components/DisabledReason';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { QrSvg } from '../components/QrSvg';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { sectionHref } from '../lib/sectionLink';
import { useAccess } from '../useAccess';
import { usePageRefresh } from '../usePageRefresh';

type Surface = 'local' | 'tailnet' | 'tunnel';

interface PairingStatus {
  configured: boolean;
  prefix: string | null;
  local: boolean;
  url: string | null;
  tailscale: string | null;
  tunnel: string | null;
  expose?: boolean;
  expose_tailscale?: boolean;
  expose_cloudflared?: boolean;
  pairing_available: boolean;
}

interface SurfaceOption {
  id: Surface;
  label: string;
  base: string | null;
  enabled: boolean;
  reason: string;
}

function originOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

function pairLink(base: string, nonce: string): string {
  const origin = originOf(base) || window.location.origin;
  return `${origin}/?pair=${encodeURIComponent(nonce)}`;
}

function surfaceOptions(data: PairingStatus | null, fallback: string): SurfaceOption[] {
  const expose = data?.expose !== false;
  const exposeTailscale = data?.expose_tailscale !== false;
  const exposeCloudflared = data?.expose_cloudflared !== false;
  return [
    {
      id: 'local',
      label: 'Local',
      base: data?.url ?? fallback,
      enabled: true,
      reason: '',
    },
    {
      id: 'tailnet',
      label: 'Tailnet',
      base: data?.tailscale ?? null,
      enabled: expose && exposeTailscale,
      reason: 'Dashboard on tailscale is off in Settings → General.',
    },
    {
      id: 'tunnel',
      label: 'Tunnel',
      base: data?.tunnel ?? null,
      enabled: expose && exposeCloudflared,
      reason: 'Dashboard on public tunnels / cloudflared is off in Settings → General.',
    },
  ];
}

/** Pairing links can only be minted from this machine (loopback control route). */
export function PairingView() {
  const access = useAccess();
  const canTokens = access.can('manage-tokens');
  const tokenCopy = access.reason('manage-tokens');
  const [data, setData] = useState<PairingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [minted, setMinted] = useState<{ nonce: string; expires_at: string } | null>(null);
  const [surface, setSurface] = useState<Surface>('local');
  const [shownToken, setShownToken] = useState<string | null>(null);
  const [confirmToken, setConfirmToken] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [tokenText, setTokenText] = useState('');
  const [revokeSessions, setRevokeSessions] = useState(false);
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();

  const load = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getPairing();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load pairing status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  usePageRefresh(() => load(true), 'pairing');

  const mint = async () => {
    try {
      setBusy(true);
      const res = await api.mintPairing();
      setMinted({ nonce: res.nonce, expires_at: res.expires_at });
      const options = surfaceOptions(data, window.location.origin).filter((option) => option.enabled && option.base);
      const preferred =
        options.find((option) => option.id === 'tailnet') ??
        options.find((option) => option.id === 'tunnel') ??
        options[0];
      setSurface(preferred?.id ?? 'local');
      showToast('Pairing link minted (single use)', 'success');
      await load(true);
    } catch (err: any) {
      showToast(err.message || 'Could not mint a pairing link', 'error');
    } finally {
      setBusy(false);
    }
  };

  const clearToken = async () => {
    try {
      setBusy(true);
      await api.clearPairToken(revokeSessions);
      setConfirmClear(false);
      setRevokeSessions(false);
      showToast(revokeSessions ? 'Dashboard token cleared and sessions ended' : 'Dashboard token cleared', 'success');
      if (revokeSessions) {
        window.location.href = '/login';
        return;
      }
      await load(true);
    } catch (err: any) {
      showToast(err.message || 'Could not clear the dashboard token', 'error');
    } finally {
      setBusy(false);
    }
  };

  const setToken = async () => {
    try {
      setBusy(true);
      const res = await api.setPairToken(tokenText.trim(), revokeSessions);
      setTokenText('');
      setRevokeSessions(false);
      setConfirmToken(false);
      setShownToken(res?.shown_once ? res.token : null);
      showToast(res?.shown_once ? 'Dashboard token minted — shown once' : 'Dashboard token saved', 'success');
      if (revokeSessions) {
        window.location.href = '/login';
        return;
      }
      await load(true);
    } catch (err: any) {
      showToast(err.message || 'Could not set the dashboard token', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <LoadingBlock label="Loading pairing status" />;

  const base = data?.url ?? window.location.origin;
  const options = surfaceOptions(data, base);
  // All enabled surface links are built from one nonce; switching surfaces
  // reuses the same pairing token instead of minting again.
  const links: Partial<Record<Surface, string>> = {};
  if (minted) {
    for (const option of options) {
      if (option.enabled && option.base) links[option.id] = pairLink(option.base, minted.nonce);
    }
  }
  const selectedLink = links[surface] ?? links.local ?? '';

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Pairing"
        description="Sign in on another device or set a dashboard token. Minting a pairing link is local-only; token controls require manage-tokens."
        actions={
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              window.location.hash = sectionHref('settings', 'general');
            }}
          >
            Manage exposure
          </button>
        }
      />

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            <h2 className="text-sm font-semibold">Dashboard URLs</h2>
            <p className="text-xs text-[var(--muted)]">Links to hand to a paired browser.</p>
          </div>
          <button
            type="button"
            disabled={busy || !data?.local}
            onClick={() => void mint()}
            className="btn-primary text-xs"
          >
            {busy ? 'Working…' : 'Mint pairing link'}
          </button>
        </div>
        {!data?.local && (
          <p className="text-xs text-[var(--warn)] bg-[var(--warn)]/10 rounded px-3 py-2">
            You are signed in on a remote surface. Open the dashboard on this machine (127.0.0.1) to mint pairing links.
          </p>
        )}
        <div className="grid gap-2 text-xs font-mono-data">
          <div className="flex justify-between py-1.5 border-b border-[var(--rule)]/60">
            <span className="text-[var(--muted)]">local</span>
            <span className="break-all">{base}</span>
          </div>
          {data?.tailscale ? (
            <div className="flex justify-between py-1.5 border-b border-[var(--rule)]/60">
              <span className="text-[var(--muted)]">tailnet</span>
              <span className="break-all">{data.tailscale}</span>
            </div>
          ) : null}
          {data?.tunnel ? (
            <div className="flex justify-between py-1.5 border-b border-[var(--rule)]/60">
              <span className="text-[var(--muted)]">tunnel</span>
              <span className="break-all">{data.tunnel}</span>
            </div>
          ) : null}
          <div className="flex justify-between py-1.5">
            <span className="text-[var(--muted)]">admin token</span>
            <span>{data?.configured ? `${data.prefix ?? 'set'}… (hash only)` : 'unset (pairing links work)'}</span>
          </div>
        </div>
      </div>

      <div
        id="dashboard-token"
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-3 shadow-xs"
      >
        <h2 className="text-sm font-semibold">Dashboard token</h2>
        <p className="text-xs text-[var(--muted)]">
          Equivalent to <span className="font-mono-data">ocproxy pair token --new</span>. Only its SHA-256 hash is
          stored; a generated token is shown once.
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={busy || !canTokens}
            title={canTokens ? undefined : tokenCopy.reason}
            className="btn-secondary text-xs"
            onClick={() => setConfirmToken(true)}
          >
            Mint or set token
          </button>
          <button
            type="button"
            disabled={busy || !data?.configured || !canTokens}
            title={canTokens ? undefined : tokenCopy.reason}
            className="btn-secondary text-xs"
            onClick={() => setConfirmClear(true)}
          >
            Clear token
          </button>
          {!canTokens ? (
            <DisabledReason
              label="Dashboard token controls"
              reason={tokenCopy.reason}
              remedy={tokenCopy.remedy}
              command={tokenCopy.command}
            />
          ) : null}
        </div>
      </div>

      <Dialog
        isOpen={Boolean(minted)}
        onClose={() => setMinted(null)}
        title="Pairing link (single use)"
        align="bottom-left"
      >
        {minted ? (
          <div className="space-y-4">
            <p className="text-xs text-[var(--muted)]">
              Open this link on the other device, or scan the QR code. It works once and then expires.
            </p>
            <div className="flex flex-wrap gap-2">
              {options.map((option) => {
                const available = option.enabled && Boolean(links[option.id]);
                return (
                  <button
                    key={option.id}
                    type="button"
                    aria-pressed={surface === option.id}
                    disabled={!available}
                    title={
                      !option.enabled
                        ? option.reason
                        : !option.base
                          ? `${option.label} URL is not available`
                          : undefined
                    }
                    onClick={() => setSurface(option.id)}
                    className={
                      surface === option.id ? 'btn-primary text-xs' : 'btn-secondary text-xs disabled:opacity-50'
                    }
                  >
                    {option.label}
                  </button>
                );
              })}
            </div>
            {/* Mount every available QR once while the mint dialog is open so
                switching surfaces reuses the generated codes. */}
            {options.map((option) => {
              const link = links[option.id];
              if (!link || !option.enabled) return null;
              return (
                <div key={option.id} hidden={surface !== option.id}>
                  <QrSvg text={link} title={`${option.label} pairing QR`} />
                </div>
              );
            })}
            <div className="space-y-2 text-xs flex-1 min-w-0">
              <div>
                <div className="text-[var(--muted)] mb-1">Link ({options.find((o) => o.id === surface)?.label})</div>
                <div className="font-mono-data break-all select-all">{selectedLink}</div>
              </div>
              {minted.expires_at ? (
                <div>
                  <div className="text-[var(--muted)] mb-1">Expires</div>
                  <div className="font-mono-data">{minted.expires_at}</div>
                </div>
              ) : null}
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={!selectedLink}
                onClick={() => {
                  void navigator.clipboard.writeText(selectedLink);
                  showToast('Pairing link copied', 'success');
                }}
              >
                Copy link
              </button>
              <button type="button" className="btn-primary text-xs" onClick={() => setMinted(null)}>
                Done
              </button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <Dialog isOpen={Boolean(shownToken)} onClose={() => setShownToken(null)} title="Dashboard token (shown once)">
        <div className="space-y-4">
          <p className="text-xs text-[var(--muted)]">
            Copy this token now. Only its SHA-256 hash is stored; it cannot be shown again.
          </p>
          <div className="font-mono-data text-xs break-all select-all rounded bg-[var(--surface-2)] p-3">
            {shownToken}
          </div>
          <div className="flex justify-end">
            <button
              type="button"
              className="btn-primary text-xs"
              onClick={() => {
                if (shownToken) void navigator.clipboard.writeText(shownToken);
                showToast('Dashboard token copied', 'success');
                setShownToken(null);
              }}
            >
              Copy &amp; done
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog
        isOpen={confirmClear}
        onClose={() => {
          setConfirmClear(false);
          setRevokeSessions(false);
        }}
        title="Clear dashboard token"
      >
        <p className="text-[13px] text-[var(--muted)] mb-4 leading-relaxed">
          Pairing links still work. Current sessions stay signed in unless you end them.
        </p>
        <div className="flex items-center gap-2 text-xs text-[var(--muted)] mb-5">
          <Toggle checked={revokeSessions} onChange={setRevokeSessions} label="End existing dashboard sessions" />
          End existing dashboard sessions
        </div>
        <div className="flex justify-end gap-3">
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              setConfirmClear(false);
              setRevokeSessions(false);
            }}
          >
            Cancel
          </button>
          <button type="button" className="btn-danger text-xs" disabled={busy} onClick={() => void clearToken()}>
            {busy ? 'Clearing…' : 'Clear token'}
          </button>
        </div>
      </Dialog>

      <Dialog isOpen={confirmToken} onClose={() => setConfirmToken(false)} title="Set dashboard token">
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void setToken();
          }}
        >
          <p className="text-xs text-[var(--muted)]">
            Leave blank to generate a fresh token and see it once. Or paste a token of at least 16 characters; custom
            tokens are stored as a hash only, with no prefix.
          </p>
          <div>
            <label htmlFor="pair-token-input" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Token (optional)
            </label>
            <input
              id="pair-token-input"
              type="password"
              autoComplete="off"
              value={tokenText}
              onChange={(e) => setTokenText(e.target.value)}
              placeholder="blank = generate a new one"
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Toggle checked={revokeSessions} onChange={setRevokeSessions} label="End existing dashboard sessions" />
            End existing dashboard sessions
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setConfirmToken(false)}>
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary">
              {busy ? 'Saving…' : 'Set token'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
