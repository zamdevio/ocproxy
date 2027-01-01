import { useEffect, useState } from 'react';
import { api } from '../api';
import { Dialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { QrSvg } from '../components/QrSvg';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { sectionHref } from '../lib/sectionLink';
import { usePageRefresh } from '../usePageRefresh';

interface PairingStatus {
  configured: boolean;
  prefix: string | null;
  local: boolean;
  url: string | null;
  tailscale: string | null;
  tunnel: string | null;
  pairing_available: boolean;
}

function originOf(url: string | null): string {
  if (!url) return '';
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

/** Pairing links can only be minted from this machine (loopback control route). */
export function PairingView() {
  const [data, setData] = useState<PairingStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [minted, setMinted] = useState<{ nonce: string; expires_at: string; url: string } | null>(null);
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
      const origin = originOf(data?.url ?? null) || window.location.origin;
      setMinted({ ...res, url: `${origin}/?pair=${encodeURIComponent(res.nonce)}` });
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
      if (!revokeSessions) await load(true);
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
      showToast(res?.shown_once ? 'Dashboard token minted — shown once' : 'Dashboard token saved', 'success');
      if (res?.token) setMinted({ nonce: res.token, expires_at: '', url: res.url ?? '' });
      if (!revokeSessions) await load(true);
    } catch (err: any) {
      showToast(err.message || 'Could not set the dashboard token', 'error');
    } finally {
      setBusy(false);
    }
  };

  if (loading && !data) return <LoadingBlock label="Loading pairing status" />;

  const base = data?.url ?? window.location.origin;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Pairing"
        description="Sign in on another device or set a dashboard token. Minting a link or a token is local-only — it cannot be done through a tunnel or tailnet session."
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
            You are signed in on a remote surface. Open the dashboard on this machine (127.0.0.1) to mint pairing links
            or dashboard tokens.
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
            disabled={busy || !data?.local}
            className="btn-secondary text-xs"
            onClick={() => setConfirmToken(true)}
          >
            Mint or set token
          </button>
          <button
            type="button"
            disabled={busy || !data?.local || !data?.configured}
            className="btn-secondary text-xs"
            onClick={() => setConfirmClear(true)}
          >
            Clear token
          </button>
        </div>
      </div>

      <Dialog isOpen={Boolean(minted)} onClose={() => setMinted(null)} title="Pairing link (single use)">
        {minted ? (
          <div className="space-y-4">
            <p className="text-xs text-[var(--muted)]">
              Open this link on the other device, or scan the QR code. It works once and then expires.
            </p>
            <div className="flex flex-col sm:flex-row gap-4 items-start">
              <QrSvg text={minted.url} title="Pairing QR" />
              <div className="space-y-2 text-xs flex-1 min-w-0">
                <div>
                  <div className="text-[var(--muted)] mb-1">Link</div>
                  <div className="font-mono-data break-all select-all">{minted.url}</div>
                </div>
                {minted.expires_at ? (
                  <div>
                    <div className="text-[var(--muted)] mb-1">Expires</div>
                    <div className="font-mono-data">{minted.expires_at}</div>
                  </div>
                ) : null}
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                onClick={() => {
                  void navigator.clipboard.writeText(minted.url);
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
