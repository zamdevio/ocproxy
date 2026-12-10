import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

export function ExposeView() {
  const [exposeData, setExposeData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [mode, setMode] = useState('local');
  const { showToast } = useToast();

  const loadExpose = async () => {
    try {
      setLoading(true);
      const res = await api.getExpose();
      setExposeData(res);
      if (res?.mode) setMode(res.mode);
    } catch (err: any) {
      showToast(err.message || 'Failed to load exposure settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadExpose();
  }, []);

  const handleModeChange = async (newMode: string) => {
    setMode(newMode);
    try {
      await api.setExposeMode(newMode);
      showToast(`Exposure mode updated to ${newMode} (takes effect on restart)`, 'success');
      loadExpose();
    } catch (err: any) {
      showToast(err.message || 'Failed to update exposure mode', 'error');
    }
  };

  const handleTunnelToggle = async () => {
    const running = exposeData?.tunnel?.running;
    const action = running ? 'stop' : 'start';
    try {
      await api.controlTunnel(action);
      showToast(`Cloudflare tunnel ${action}ed successfully`, 'success');
      loadExpose();
    } catch (err: any) {
      showToast(err.message || 'Tunnel control failed', 'error');
    }
  };

  if (loading && !exposeData) {
    return (
      <div className="py-12 text-center text-sm text-[var(--muted)] font-mono-data">Loading exposure settings...</div>
    );
  }

  const tunnel = exposeData?.tunnel || { running: false, url: null };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Exposure & Tunnels</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Configure public or network exposure for remote agents and webhooks.
        </p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <h2 className="font-semibold text-sm">Exposure Mode</h2>
        <div className="grid grid-cols-3 gap-3">
          {['local', 'tailscale', 'cloudflared'].map((m) => (
            <button
              type="button"
              key={m}
              onClick={() => handleModeChange(m)}
              className={`p-3 rounded border text-xs font-mono-data uppercase font-semibold transition-colors ${
                mode === m
                  ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)]'
                  : 'border-[var(--rule)] text-[var(--muted)] hover:border-[var(--ink)]'
              }`}
            >
              {m}
            </button>
          ))}
        </div>
        <p className="text-[11px] text-[var(--muted)]">
          Note: Mode changes take effect upon restarting the proxy service.
        </p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 flex items-center justify-between">
        <div>
          <h2 className="font-semibold text-sm mb-1">Tailscale Mesh Network</h2>
          <p className="text-xs text-[var(--muted)] font-mono-data">
            {exposeData?.tailscale || 'Tailscale not detected or inactive'}
          </p>
        </div>
        <span
          className={`text-xs px-2.5 py-1 rounded font-mono-data ${exposeData?.tailscale ? 'bg-[var(--live)]/10 text-[var(--live)]' : 'bg-[var(--surface-2)] text-[var(--muted)]'}`}
        >
          {exposeData?.tailscale ? 'Connected' : 'Unavailable'}
        </span>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md p-6 space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="font-semibold text-sm">Cloudflare Quick Tunnel</h2>
            <p className="text-xs text-[var(--muted)]">Secure public HTTPS tunnel via cloudflared</p>
          </div>
          <button type="button" onClick={handleTunnelToggle} className={tunnel.running ? 'btn-danger' : 'btn-primary'}>
            {tunnel.running ? 'Stop Tunnel' : 'Start Tunnel'}
          </button>
        </div>

        {tunnel.running && tunnel.url && (
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs flex items-center justify-between">
            <span className="text-[var(--live)]">{tunnel.url}</span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard.writeText(tunnel.url);
                showToast('Tunnel URL copied', 'success');
              }}
              className="btn-secondary text-[11px] py-1 px-2"
            >
              Copy
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
