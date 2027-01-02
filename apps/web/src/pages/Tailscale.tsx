import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { DisabledReason } from '../components/DisabledReason';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { recallPage, rememberPage } from '../lib/cache';
import { useAccess } from '../useAccess';
import { usePageRefresh } from '../usePageRefresh';

type Action = 'serve-start' | 'serve-stop' | 'reset' | 'on' | 'off' | 'rebind' | 'widen' | 'narrow';

const CONFIRM: Partial<Record<Action, { title: string; confirm: string }>> = {
  'serve-stop': { title: 'Stop Tailscale serve', confirm: 'Stop serve' },
  reset: { title: 'Reset all serve config', confirm: 'Reset all' },
  off: { title: 'Turn Tailscale off', confirm: 'Turn off' },
  rebind: { title: 'Move the proxy back', confirm: 'Restart proxy' },
};

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex justify-between gap-4">
      <span className="text-[var(--muted)] shrink-0">{label}</span>
      <span className="truncate text-right">{children}</span>
    </div>
  );
}

export function TailscaleView() {
  const cached = recallPage<any>('tailscale');
  const [data, setData] = useState<any>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [busy, setBusy] = useState<Action | null>(null);
  const [pending, setPending] = useState<Action | null>(null);
  const [keepTailnet, setKeepTailnet] = useState(false);
  const [rebindOnOff, setRebindOnOff] = useState(true);
  const [revokeOnOff, setRevokeOnOff] = useState(false);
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

  const running = data?.state === 'Running';
  const access = useAccess();
  const canExposure = access.can('manage-exposure');
  const exposureCopy = access.reason('manage-exposure');
  const proxy = data?.proxy ?? {};
  const rebindSuggested = Boolean(proxy.rebind_suggested);
  const directTailnet =
    Boolean(proxy.direct_tailnet) || proxy.host === '0.0.0.0' || proxy.configured_host === '0.0.0.0';
  const rebindTarget = proxy.tailnet_stale ? (data?.ip ?? 'the current tailnet IP') : proxy.configured_host;
  const hostname = window.location.hostname;
  const onServeOrigin = hostname.endsWith('.ts.net');
  const onTailnet = onServeOrigin || /^100\./.test(hostname);
  const onLoopback = hostname === '127.0.0.1' || hostname === 'localhost' || hostname === '[::1]';

  const offMessage = () => {
    const steps = [
      "Removes ocproxy's serve handler",
      keepTailnet ? 'keeps the tailnet connected' : 'disconnects the tailnet',
    ];
    if (rebindSuggested && rebindOnOff) steps.push(`restarts the proxy on ${rebindTarget}`);
    if (revokeOnOff) steps.push('ends tailnet dashboard sessions');
    const lead = `${steps.join(', ')}.`;
    if (onTailnet && (!keepTailnet || onServeOrigin))
      return `${lead} This browser is using Tailscale, so this page disconnects.`;
    if (rebindSuggested && rebindOnOff && !onLoopback)
      return `${lead} This page is not on loopback, so it disconnects after the restart.`;
    return lead;
  };

  const message = (action: Action) => {
    if (action === 'off') return offMessage();
    if (action === 'serve-stop')
      return onServeOrigin
        ? 'This browser is using Tailscale serve. Stopping serve disconnects this page.'
        : "Remove ocproxy's serve handler? Other serve config on this machine stays.";
    if (action === 'reset')
      return 'Wipes ALL tailscale serve config on this machine, not just ocproxy. Prefer Stop serve.';
    return `Restart the proxy on ${rebindTarget}? Pairing links change${onLoopback ? '' : ' and this page disconnects'}.`;
  };

  const run = async (action: Action) => {
    if (busy) return;
    setBusy(action);
    try {
      const extra: Record<string, boolean> =
        action === 'off'
          ? {
              keep_tailnet: keepTailnet,
              rebind: rebindSuggested && rebindOnOff,
              ...(revokeOnOff ? { revoke_sessions: true } : {}),
            }
          : {};
      const res = await api.controlTailscale(action, extra);
      if (action === 'off') {
        const removed = res.serve_removed?.length ?? 0;
        const parts = [removed ? `serve removed (${removed})` : 'no serve to remove', `tailnet ${res.tailnet}`];
        if (res.rebind === 'scheduled') parts.push(`proxy restarting on ${proxy.configured_host}`);
        if (res.sessions?.revoked) parts.push(`${res.sessions.revoked} tailnet sessions revoked`);
        else if (res.sessions?.still_valid) parts.push(`${res.sessions.still_valid} tailnet sessions still valid`);
        showToast(parts.join(' · '), res.serve_error ? 'error' : 'success');
      } else if (action === 'on') {
        showToast(res.login_url ? `Login needed: ${res.login_url}` : 'Tailnet connected; serve stays off', 'success');
      } else if (action === 'rebind') {
        showToast(`Proxy restarting on ${res.host}`, 'success');
      } else if (action === 'serve-start') {
        showToast(`Serving ${res.url}`, 'success');
      } else {
        showToast(`Tailscale ${action} finished`, 'success');
      }
      await load();
    } catch (err: any) {
      showToast(err.message || `Tailscale ${action} failed`, 'error');
    } finally {
      setBusy(null);
    }
  };

  /** Persist an explicit bind choice (current tailnet IP / 127.0.0.1) via the tailscale API. */
  const setBind = async (direction: 'widen' | 'narrow') => {
    if (busy) return;
    setBusy(direction as Action);
    try {
      const res = await api.setProxyBind(direction);
      showToast(
        res.restarted
          ? `Config set to ${res.host} — the proxy restarts to apply it`
          : `Config set to ${res.host} (applies on the next start)`,
        'success',
      );
      await load();
    } catch (err: any) {
      showToast(err.message || 'Could not change the bind', 'error');
    } finally {
      setBusy(null);
    }
  };

  const requestRun = (action: Action) => {
    if (CONFIRM[action]) setPending(action);
    else void run(action);
  };

  if (loading && !data) return <LoadingBlock label="Loading tailscale" />;

  const serveText = () => {
    if (!data?.serve) return 'off';
    const target = data.serve_port ? ` → 127.0.0.1:${data.serve_port}` : '';
    return `${data.serve}${target}`;
  };

  const bindText = () => {
    if (!proxy.running) return `stopped (config ${proxy.configured_host ?? '—'})`;
    if (proxy.host === proxy.configured_host) return `${proxy.host} (config)`;
    return `${proxy.host} (config ${proxy.configured_host}${proxy.bind_reason ? `, ${proxy.bind_reason}` : ''})`;
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Tailscale"
        description="Tailnet connection, ocproxy's serve handler, and where the proxy listens."
        meta={
          <StatusChip tone={running ? 'live' : 'muted'}>
            {data?.installed === false ? 'Not installed' : running ? 'Running' : (data?.state ?? 'Unknown')}
          </StatusChip>
        }
      />

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-3 font-mono-data text-xs">
        <Row label="State">{data?.installed === false ? 'not installed' : (data?.state ?? 'unknown')}</Row>
        <Row label="Device">
          {data?.host ?? '—'}
          {data?.ip ? ` (${data.ip})` : ''}
        </Row>
        <Row label="Tailnet">{data?.tailnet ?? '—'}</Row>
        <Row label="Serve">{serveText()}</Row>
        {data?.serve && !running && (
          <p className="text-[var(--muted)]">
            Serve is configured but dormant; it comes back when the tailnet connects.
          </p>
        )}
        {data?.serve_matches_port === false && (
          <p className="text-[var(--warn)]">
            Serve targets port {data.serve_port} but the proxy runs on {proxy.port}. Start serve again to fix.
          </p>
        )}
        {data?.stale_serve?.length > 0 && (
          <Row label="Stale serve">
            {data.stale_serve.map((h: any) => h.url).join(', ')} (old device name; removed by Turn off)
          </Row>
        )}
        <Row label="Proxy bind">{bindText()}</Row>
        {proxy.tailnet_stale && (
          <p className="text-[var(--warn)]">
            Tailscale now reports {data?.ip ?? 'a new address'}, but the saved bind is {proxy.configured_host}. Refresh
            the tailnet bind to restart on the current IP.
          </p>
        )}
        {rebindSuggested && !proxy.tailnet_stale && (
          <p className="text-[var(--muted)]">
            The proxy bind differs from config ({proxy.configured_host}). Move it back to follow the saved host.
          </p>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        {!data?.serve ? (
          <button
            type="button"
            className="btn-primary"
            disabled={busy !== null || !running || !canExposure}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => requestRun('serve-start')}
          >
            {busy === 'serve-start' ? 'Starting…' : 'Start serve'}
          </button>
        ) : (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !running || !canExposure}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => requestRun('serve-stop')}
          >
            {busy === 'serve-stop' ? 'Stopping…' : 'Stop serve'}
          </button>
        )}
        {!running ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || data?.installed === false || !canExposure}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => requestRun('on')}
          >
            {busy === 'on' ? 'Connecting…' : 'Turn on'}
          </button>
        ) : null}
        {running || data?.serve || data?.stale_serve?.length > 0 ? (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !canExposure}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => requestRun('off')}
          >
            {busy === 'off' ? 'Turning off…' : running ? 'Turn off' : 'Remove dormant serve'}
          </button>
        ) : null}
        {!canExposure ? (
          <DisabledReason
            label="Tailscale controls"
            reason={exposureCopy.reason}
            remedy={exposureCopy.remedy}
            command={exposureCopy.command}
          />
        ) : null}
        {rebindSuggested && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !canExposure}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => requestRun('rebind')}
          >
            {busy === 'rebind'
              ? 'Restarting…'
              : proxy.tailnet_stale
                ? `Refresh tailnet IP (${rebindTarget})`
                : `Move proxy to ${proxy.configured_host}`}
          </button>
        )}
        {!rebindSuggested && !directTailnet && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !running || !data?.ip || !canExposure}
            onClick={() => void setBind('widen')}
            title={
              !canExposure
                ? exposureCopy.reason
                : !running || !data?.ip
                  ? 'Tailscale must be connected with an IPv4 address before binding the tailnet IP'
                  : `Writes host: ${data.ip} in config and restarts the proxy — the direct tailnet-IP link answers without exposing LAN interfaces; loopback stays available`
            }
          >
            {busy === 'widen' ? 'Binding…' : 'Bind tailnet IP (direct tailnet link)'}
          </button>
        )}
        {!rebindSuggested && directTailnet && (
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !canExposure}
            onClick={() => void setBind('narrow')}
            title={
              canExposure
                ? 'Writes host: 127.0.0.1 in config and restarts the proxy — tailscale serve keeps working; only the direct tailnet-IP link goes away'
                : exposureCopy.reason
            }
          >
            {busy === 'narrow' ? 'Narrowing…' : 'Bind 127.0.0.1 (loopback)'}
          </button>
        )}
        <button
          type="button"
          className="btn-secondary"
          disabled={busy !== null || !running || !data?.serve || !canExposure}
          title={canExposure ? undefined : exposureCopy.reason}
          onClick={() => requestRun('reset')}
        >
          {busy === 'reset' ? 'Resetting…' : 'Reset all serve'}
        </button>
      </div>

      <div className="space-y-2 text-xs text-[var(--muted)]">
        <p className="font-medium text-[var(--ink)]">Turn off options</p>
        <div className="flex items-center gap-2">
          <Toggle
            checked={keepTailnet}
            onChange={setKeepTailnet}
            label="Keep the tailnet connected (only remove ocproxy's exposure)"
          />
          Keep the tailnet connected (only remove ocproxy's exposure)
        </div>
        {rebindSuggested && (
          <div className="flex items-center gap-2">
            <Toggle checked={rebindOnOff} onChange={setRebindOnOff} label={`Move the proxy back to ${rebindTarget}`} />
            Move the proxy back to {rebindTarget}
          </div>
        )}
        <div className="flex items-center gap-2">
          <Toggle
            checked={revokeOnOff}
            onChange={setRevokeOnOff}
            label="End dashboard sessions created over the tailnet"
          />
          End dashboard sessions created over the tailnet
        </div>
        <p>Turning on never re-publishes serve.</p>
      </div>

      <ConfirmDialog
        isOpen={Boolean(pending)}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (pending) void run(pending);
        }}
        title={pending ? (CONFIRM[pending]?.title ?? '') : ''}
        message={pending ? message(pending) : ''}
        confirmText={pending ? (CONFIRM[pending]?.confirm ?? 'Confirm') : 'Confirm'}
        isDanger
      />
    </div>
  );
}
