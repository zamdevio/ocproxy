import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { recallPage, rememberPage } from '../page-cache';
import { usePageRefresh } from '../usePageRefresh';

export function CloudflaredView() {
  const cached = recallPage<any>('cloudflared');
  const [data, setData] = useState<any>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [name, setName] = useState('');
  const [hostname, setHostname] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<{ action: string; extra: Record<string, string> } | null>(null);
  const { showToast } = useToast();

  const load = async () => {
    try {
      const res = await api.getTunnel();
      setData(res);
      rememberPage('cloudflared', res);
      if (res?.hostname) setHostname(res.hostname);
      if (res?.tunnel) setName(res.tunnel);
    } catch (err: any) {
      showToast(err.message || 'Failed to load cloudflared', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  usePageRefresh(() => load(), 'cloudflared');

  const onTunnelOrigin = () => {
    const host = window.location.hostname;
    if (host.endsWith('trycloudflare.com')) return true;
    const current = typeof data?.url === 'string' ? data.url : '';
    const named = typeof data?.hostname === 'string' ? data.hostname : '';
    return [current, named].some((value) => value && host && value.includes(host));
  };

  const requestRun = (action: string, extra: Record<string, string> = {}) => {
    if (action === 'stop' || action === 'rotate' || action === 'clear') {
      setPending({ action, extra });
      return;
    }
    void run(action, extra);
  };

  const run = async (action: string, extra: Record<string, string> = {}) => {
    if (busy) return;
    setBusy(action);
    try {
      if (action === 'rotate') {
        try {
          await api.controlTunnel('rotate', extra);
        } catch {
          await api.controlTunnel('stop');
          await api.controlTunnel('start');
        }
      } else {
        await api.controlTunnel(action, extra);
      }
      showToast(`Tunnel ${action} finished`, 'success');
      await load();
    } catch (err: any) {
      showToast(err.message || `Tunnel ${action} failed`, 'error');
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <LoadingBlock label="Loading cloudflared" />;

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Cloudflared</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">Quick tunnels, named tunnels, hostnames, and DNS routes.</p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-sm">Tunnel status</h2>
            <p className="text-xs text-[var(--muted)] font-mono-data">
              {data?.running ? 'running' : 'stopped'} · {data?.tunnel ? `named ${data.tunnel}` : 'quick tunnel'}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!data?.running ? (
              <button
                type="button"
                className="btn-primary"
                disabled={busy !== null}
                onClick={() => void requestRun('start')}
              >
                {busy === 'start' ? 'Starting…' : 'Start'}
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null}
                onClick={() => void requestRun('stop')}
              >
                {busy === 'stop' ? 'Stopping…' : 'Stop'}
              </button>
            )}
            <button
              type="button"
              className="btn-secondary"
              disabled={busy !== null || !data?.running}
              onClick={() => void requestRun('rotate')}
            >
              {busy === 'rotate' ? 'Rotating…' : 'Rotate'}
            </button>
          </div>
        </div>
        {data?.running && data?.url ? (
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs flex items-center justify-between gap-3">
            <span className="text-[var(--live)] break-all">{data.url}</span>
            <button
              type="button"
              className="btn-secondary text-[11px] py-1 px-2"
              onClick={() => {
                void navigator.clipboard.writeText(data.url);
                showToast('Tunnel URL copied', 'success');
              }}
            >
              Copy
            </button>
          </div>
        ) : null}
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <h2 className="font-semibold text-sm">Named tunnel</h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Tunnel name"
            className="font-mono-data"
          />
          <input
            value={hostname}
            onChange={(e) => setHostname(e.target.value)}
            placeholder="https://proxy.example.com"
            className="font-mono-data"
          />
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !name.trim()}
            onClick={() => void requestRun('create', { name: name.trim() })}
          >
            Create
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !name.trim()}
            onClick={() => void requestRun('use', { name: name.trim(), hostname: hostname.trim() })}
          >
            Use
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !name.trim()}
            onClick={() => void requestRun('set', { name: name.trim(), hostname: hostname.trim() })}
          >
            Set hostname
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !data?.tunnel}
            onClick={() => void requestRun('dns')}
          >
            {busy === 'dns' ? 'Routing…' : 'Route DNS'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !data?.tunnel}
            onClick={() => void requestRun('clear')}
          >
            Clear selection
          </button>
        </div>
        {(data?.tunnels?.length ?? 0) > 0 ? (
          <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-md">
            {data.tunnels.map((tunnel: { id: string | null; name: string | null }) => (
              <button
                type="button"
                key={`${tunnel.id}:${tunnel.name}`}
                className="w-full text-left px-3 py-2 text-xs font-mono-data hover:bg-[var(--surface-2)]"
                onClick={() => {
                  if (tunnel.name) setName(tunnel.name);
                }}
              >
                {tunnel.name ?? 'unnamed'} · {tunnel.id ?? '—'}
              </button>
            ))}
          </div>
        ) : (
          <p className="text-xs text-[var(--muted)]">No named tunnels listed. Create one, or start a quick tunnel.</p>
        )}
      </div>
      <ConfirmDialog
        isOpen={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending) void run(pending.action, pending.extra);
        }}
        title={
          pending?.action === 'clear'
            ? 'Clear named tunnel'
            : pending?.action === 'rotate'
              ? 'Rotate tunnel'
              : 'Stop tunnel'
        }
        message={
          pending?.action === 'clear'
            ? 'Clear the selected named tunnel from this machine?'
            : onTunnelOrigin()
              ? 'This browser is using the Cloudflare tunnel. Stopping or rotating it disconnects this page. Start the tunnel again to get a working URL.'
              : pending?.action === 'rotate'
                ? 'Rotate the tunnel and replace the current public URL?'
                : 'Stop the Cloudflare tunnel?'
        }
        confirmText={pending?.action === 'clear' ? 'Clear' : pending?.action === 'rotate' ? 'Rotate' : 'Stop'}
        isDanger
      />
    </div>
  );
}
