import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { recallPage, rememberPage } from '../page-cache';
import { usePageRefresh } from '../usePageRefresh';

export function TailscaleView() {
  const cached = recallPage<any>('tailscale');
  const [data, setData] = useState<any>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const { showToast } = useToast();

  const load = async () => {
    try {
      const res = await api.getTailscale();
      setData(res);
      rememberPage('tailscale', res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load tailscale', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  usePageRefresh(() => load(), 'tailscale');

  const onServeOrigin = () => window.location.hostname.endsWith('.ts.net');
  const onTailnet = () => onServeOrigin() || /^100\./.test(window.location.hostname);

  const requestRun = (action: string) => {
    if (action === 'serve-stop' || action === 'reset' || action === 'off') {
      setPending(action);
      return;
    }
    void run(action);
  };

  const run = async (action: string) => {
    if (busy) return;
    setBusy(action);
    try {
      await api.controlTailscale(action);
      showToast(`Tailscale ${action} finished`, 'success');
      await load();
    } catch (err: any) {
      showToast(err.message || `Tailscale ${action} failed`, 'error');
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <LoadingBlock label="Loading tailscale" />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Tailscale</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">Tailnet status, serve start and stop, and on or off.</p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-3 font-mono-data text-xs">
        <div className="flex justify-between">
          <span className="text-[var(--muted)]">State</span>
          <span>{data?.state ?? 'unknown'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-[var(--muted)]">IP</span>
          <span>{data?.ip ?? '—'}</span>
        </div>
        <div className="flex justify-between gap-4">
          <span className="text-[var(--muted)]">Host</span>
          <span className="truncate">{data?.host ?? '—'}</span>
        </div>
        {data?.serve ? (
          <div className="flex justify-between gap-4">
            <span className="text-[var(--muted)]">Serve</span>
            <span className="truncate">{data.serve}</span>
          </div>
        ) : (
          <div className="flex justify-between gap-4">
            <span className="text-[var(--muted)]">Serve</span>
            <span>off</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap gap-2">
        {!data?.serve ? (
          <button
            type="button"
            className="btn-primary"
            disabled={busy !== null || data?.state !== 'Running'}
            onClick={() => void requestRun('serve-start')}
          >
            {busy === 'serve-start' ? 'Starting…' : 'Start serve'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null}
            onClick={() => void requestRun('serve-stop')}
          >
            {busy === 'serve-stop' ? 'Stopping…' : 'Stop serve'}
          </button>
        )}
        {data?.state !== 'Running' ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null}
            onClick={() => void requestRun('on')}
          >
            {busy === 'on' ? 'Turning on…' : 'Turn on'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null}
            onClick={() => void requestRun('off')}
          >
            {busy === 'off' ? 'Turning off…' : 'Turn off'}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={busy !== null || !data?.serve}
          onClick={() => void requestRun('reset')}
        >
          {busy === 'reset' ? 'Resetting…' : 'Reset serve'}
        </button>
      </div>
      <ConfirmDialog
        isOpen={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending) void run(pending);
        }}
        title={pending === 'off' ? 'Turn Tailscale off' : 'Stop Tailscale serve'}
        message={
          pending === 'off' && onTailnet()
            ? 'This browser is using Tailscale. Turning it off disconnects this page until Tailscale is on again.'
            : pending !== 'off' && onServeOrigin()
              ? 'This browser is using Tailscale serve. Stopping serve disconnects this page until serve is started again.'
              : pending === 'off'
                ? 'Turn Tailscale off?'
                : 'Stop Tailscale serve?'
        }
        confirmText={pending === 'off' ? 'Turn off' : 'Stop serve'}
        isDanger
      />
    </div>
  );
}
