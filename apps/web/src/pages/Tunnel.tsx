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
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';
import { usePageRefresh } from '../usePageRefresh';

interface RoutePreview {
  hostname: string;
  tunnel: string;
  target: string | null;
  zone: string | null;
  in_zone: boolean | null;
  existing: Array<{ type: string; content: string; proxied: boolean }>;
  action: 'create' | 'unchanged' | 'overwrite' | 'blocked' | 'unknown';
  detail: string;
}

export function TunnelView() {
  const cached = recallPage<any>('tunnel');
  const [data, setData] = useState<any>(cached ?? null);
  const [loading, setLoading] = useState(!cached);
  const [name, setName] = useState('');
  const [hostname, setHostname] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [overwriteDns, setOverwriteDns] = useState(false);
  const [revokeOnStop, setRevokeOnStop] = useState(false);
  const [checks, setChecks] = useState<Array<{ name: string; ok: boolean; detail: string }> | null>(null);
  const [preview, setPreview] = useState<RoutePreview | null>(null);
  const [pending, setPending] = useState<{ action: string; extra: Record<string, string | boolean> } | null>(null);
  const { showToast } = useToast();
  const access = useAccess();
  const local = useLocalControl();
  const canExposure = access.can('manage-exposure');
  const exposureCopy = access.reason('manage-exposure');
  const hostDisabled = busy !== null || !canExposure;
  const loginDisabled = busy !== null || !canExposure || !local;

  const load = async () => {
    try {
      const res = await api.getTunnel();
      setData(res);
      rememberPage('tunnel', res);
      if (res?.hostname) setHostname(res.hostname);
      if (res?.tunnel) setName(res.tunnel);
    } catch (err: any) {
      showToast(err.message || 'Failed to load tunnel status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  usePageRefresh(() => load(), 'tunnel');

  const onTunnelOrigin = () => {
    const host = window.location.hostname;
    if (host.endsWith('trycloudflare.com')) return true;
    const current = typeof data?.url === 'string' ? data.url : '';
    const named = typeof data?.hostname === 'string' ? data.hostname : '';
    return [current, named].some((value) => value && host && value.includes(host));
  };

  const replacesNamed = (action: string, extra: Record<string, string | boolean>) =>
    action === 'start' &&
    Boolean(data?.running) &&
    ((extra.quick === true && data?.mode === 'named') ||
      (extra.quick !== true && data?.mode === 'quick' && data?.configured_mode === 'named'));

  // Selecting another tunnel or hostname ends the sessions on the previous one.
  const switchesTunnel = (action: string, extra: Record<string, string | boolean>) =>
    (action === 'use' || action === 'set' || (action === 'create' && extra.use === true)) &&
    Boolean(data?.tunnel) &&
    (extra.name !== data?.tunnel || (Boolean(extra.hostname) && extra.hostname !== data?.hostname));

  const requestRun = (action: string, extra: Record<string, string | boolean> = {}) => {
    if (
      action === 'stop' ||
      action === 'rotate' ||
      action === 'clear' ||
      replacesNamed(action, extra) ||
      switchesTunnel(action, extra)
    ) {
      setPending({ action, extra });
      return;
    }
    void run(action, extra);
  };

  const run = async (action: string, extra: Record<string, string | boolean> = {}) => {
    if (busy) return;
    const key = action === 'start' && extra.quick === true ? 'start-quick' : action;
    setBusy(key);
    try {
      const res = await api.controlTunnel(action, extra);
      const sessions = res?.sessions;
      const detail =
        action === 'dns' && res?.unchanged
          ? ' (DNS already routes to this tunnel)'
          : action === 'dns' && res?.overwritten
            ? ' (replaced the existing DNS record)'
            : res?.url
              ? ` · ${res.url}`
              : sessions?.revoked
                ? ` · ${sessions.revoked} session${sessions.revoked === 1 ? '' : 's'} on ${sessions.host ?? 'the tunnel'} revoked`
                : sessions?.still_valid
                  ? ` · ${sessions.still_valid} tunnel sessions still valid (Sessions page to revoke)`
                  : '';
      const zone = res?.zone?.ok === null ? ` · ${res.zone.detail}` : '';
      showToast(`Tunnel ${action} finished${detail}${zone}`, 'success');
      if (action === 'dns' || action === 'use' || action === 'set' || action === 'clear') setPreview(null);
      await load();
    } catch (err: any) {
      showToast(err.message || `Tunnel ${action} failed`, 'error');
    } finally {
      setBusy(null);
    }
  };

  const runPreview = async () => {
    if (busy) return;
    setBusy('preview');
    try {
      const res = await api.controlTunnel('preview');
      setPreview(res.preview);
      setOverwriteDns(false);
    } catch (err: any) {
      showToast(err.message || 'Route preview failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  const runChecks = async () => {
    if (busy) return;
    setBusy('checks');
    try {
      setChecks((await api.getTunnelChecks()).checks);
    } catch (err: any) {
      showToast(err.message || 'Tunnel checks failed', 'error');
    } finally {
      setBusy(null);
    }
  };

  if (loading && !data) return <LoadingBlock label="Loading cloudflared" />;

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Cloudflare Tunnel"
        description="Quick tunnels, named tunnels, hostnames, and DNS routes."
        meta={<StatusChip tone={data?.running ? 'live' : 'muted'}>{data?.running ? 'Running' : 'Stopped'}</StatusChip>}
      />

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-sm">Tunnel status</h2>
            <p className="text-xs text-[var(--muted)] font-mono-data">
              {data?.running ? `running · ${data.mode ?? 'unknown'}` : 'stopped'} · configured{' '}
              {data?.configured_mode === 'named' ? `named ${data?.tunnel ?? ''}` : 'quick'}
              {data?.running ? ` · ${data?.connections ?? 0} connector${data?.connections === 1 ? '' : 's'}` : ''}
              {data?.logged_in === false ? ' · not logged in to Cloudflare' : ''}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!data?.running ? (
              <button
                type="button"
                className="btn-primary"
                disabled={hostDisabled}
                title={canExposure ? undefined : exposureCopy.reason}
                onClick={() => void requestRun('start')}
              >
                {busy === 'start' ? 'Starting…' : data?.configured_mode === 'named' ? 'Start named' : 'Start'}
              </button>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                disabled={hostDisabled}
                title={canExposure ? undefined : exposureCopy.reason}
                onClick={() => void requestRun('stop', revokeOnStop ? { revoke_sessions: true } : {})}
              >
                {busy === 'stop' ? 'Stopping…' : 'Stop'}
              </button>
            )}
            {data?.running ? (
              <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
                <Toggle checked={revokeOnStop} onChange={setRevokeOnStop} label="End tunnel sessions on stop" />
                End tunnel sessions on stop
              </div>
            ) : null}
            {data?.configured_mode === 'named' && data?.mode !== 'quick' ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={hostDisabled}
                title={canExposure ? undefined : exposureCopy.reason}
                onClick={() => void requestRun('start', { quick: true })}
              >
                {busy === 'start-quick' ? 'Starting…' : 'Start quick instead'}
              </button>
            ) : null}
            {data?.running && data?.mode === 'quick' ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={hostDisabled}
                title={canExposure ? undefined : exposureCopy.reason}
                onClick={() => void requestRun('rotate', data?.configured_mode === 'named' ? { quick: true } : {})}
              >
                {busy === 'rotate' ? 'Rotating…' : 'Rotate URL'}
              </button>
            ) : null}
            {data?.running && data?.mode === 'quick' && data?.configured_mode === 'named' ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={hostDisabled}
                title={canExposure ? undefined : exposureCopy.reason}
                onClick={() => void requestRun('start')}
              >
                Switch to named
              </button>
            ) : null}
            {!canExposure ? (
              <DisabledReason
                label="Tunnel controls"
                reason={exposureCopy.reason}
                remedy={exposureCopy.remedy}
                command={exposureCopy.command}
              />
            ) : null}
          </div>
        </div>
        {data?.running && data?.mode === 'quick' ? (
          <p className="text-xs text-[var(--muted)]">Quick tunnel URLs change every time the tunnel restarts.</p>
        ) : null}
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

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-semibold text-sm">Checks</h2>
            <p className="text-xs text-[var(--muted)]">
              Login, credentials, DNS, process, connectors, and /health through the public URL. Same as doctor check.
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary"
              disabled={loginDisabled}
              title={!local ? LOCAL_ONLY_REASON : canExposure ? undefined : exposureCopy.reason}
              onClick={() => {
                setBusy('login');
                void api
                  .tunnelLogin()
                  .then((res) =>
                    showToast(
                      res.ok ? 'Cloudflared login finished' : 'Cloudflared login did not complete',
                      res.ok ? 'success' : 'error',
                    ),
                  )
                  .catch((err: any) => showToast(err.message || 'Could not run cloudflared login', 'error'))
                  .finally(() => setBusy(null));
              }}
            >
              {busy === 'login' ? 'Logging in…' : 'Cloudflared login'}
            </button>
            <button type="button" className="btn-secondary" disabled={busy !== null} onClick={() => void runChecks()}>
              {busy === 'checks' ? 'Checking…' : 'Run checks'}
            </button>
            <button
              type="button"
              className="btn-secondary"
              disabled={hostDisabled}
              title={canExposure ? undefined : exposureCopy.reason}
              onClick={() => {
                setBusy('install');
                void api
                  .installCloudflared()
                  .then((res) =>
                    showToast(
                      res.installed ? `cloudflared ${res.version ?? 'present'}` : 'cloudflared missing',
                      'success',
                    ),
                  )
                  .catch((err: any) => showToast(err.message || 'Could not install cloudflared', 'error'))
                  .finally(() => setBusy(null));
              }}
            >
              {busy === 'install' ? 'Checking…' : 'Install cloudflared'}
            </button>
          </div>
        </div>
        {checks ? (
          <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg text-xs">
            {checks.map((check) => (
              <div key={check.name} className="flex gap-3 px-3 py-2">
                <span className={check.ok ? 'text-[var(--live)]' : 'text-[var(--warn)]'}>
                  {check.ok ? 'ok' : 'warn'}
                </span>
                <span className="font-mono-data w-36 shrink-0">{check.name.replace('tunnel:', '')}</span>
                <span className="text-[var(--muted)] break-all">{check.detail}</span>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-6 space-y-4">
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
            disabled={hostDisabled || !name.trim()}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => void requestRun('create', { name: name.trim() })}
          >
            Create
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={hostDisabled || !name.trim()}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() =>
              void requestRun('create', {
                name: name.trim(),
                use: true,
                ...(hostname.trim() ? { hostname: hostname.trim() } : {}),
              })
            }
          >
            Create and use
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={hostDisabled || !name.trim()}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => void requestRun('use', { name: name.trim(), hostname: hostname.trim() })}
          >
            Use
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={hostDisabled || !name.trim()}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => void requestRun('set', { name: name.trim(), hostname: hostname.trim() })}
          >
            Set hostname
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={busy !== null || !data?.tunnel || !data?.hostname}
            onClick={() => void runPreview()}
          >
            {busy === 'preview' ? 'Checking…' : 'Preview route'}
          </button>
          <button
            type="button"
            className="btn-secondary"
            disabled={hostDisabled || !data?.tunnel || preview?.action === 'blocked' || preview?.action === 'unchanged'}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => void requestRun('dns', overwriteDns ? { force: true } : {})}
          >
            {busy === 'dns' ? 'Routing…' : 'Route DNS'}
          </button>
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Toggle checked={overwriteDns} onChange={setOverwriteDns} label="Overwrite an existing record" />
            Overwrite an existing record
          </div>
          <button
            type="button"
            className="btn-secondary"
            disabled={hostDisabled || !data?.tunnel}
            title={canExposure ? undefined : exposureCopy.reason}
            onClick={() => void requestRun('clear')}
          >
            Clear selection
          </button>
        </div>
        {preview ? (
          <div className="border border-[var(--rule)] rounded-md text-xs divide-y divide-[var(--rule)]">
            {[
              ['action', preview.action],
              ['hostname', preview.hostname],
              ['target', preview.target ?? 'tunnel id unknown'],
              ['zone', preview.zone ?? 'not checked'],
              [
                'existing',
                preview.existing.length
                  ? preview.existing
                      .map((record) => `${record.type} ${record.content}${record.proxied ? ' (proxied)' : ''}`)
                      .join(', ')
                  : preview.in_zone === null
                    ? 'not checked'
                    : 'none',
              ],
            ].map(([label, value]) => (
              <div key={label} className="flex gap-3 px-3 py-2">
                <span className="font-mono-data w-20 shrink-0 text-[var(--muted)]">{label}</span>
                <span
                  className={`font-mono-data break-all ${
                    label === 'action' && (preview.action === 'blocked' || preview.action === 'overwrite')
                      ? 'text-[var(--warn)]'
                      : ''
                  }`}
                >
                  {value}
                </span>
              </div>
            ))}
            <p className="px-3 py-2 text-[var(--muted)]">
              {preview.detail}
              {preview.action === 'overwrite' ? ' Tick "Overwrite an existing record" to replace it.' : ''}
            </p>
          </div>
        ) : null}
        {(data?.tunnels?.length ?? 0) > 0 ? (
          <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg">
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
          pending?.action === 'use' || pending?.action === 'set'
            ? 'Switch tunnel'
            : pending?.action === 'clear'
              ? 'Clear named tunnel'
              : pending?.action === 'rotate'
                ? 'Rotate tunnel'
                : pending?.action === 'start'
                  ? 'Replace named tunnel'
                  : 'Stop tunnel'
        }
        message={
          pending?.action === 'use' || pending?.action === 'set'
            ? `Switch from ${data?.tunnel ?? 'the current tunnel'}${data?.hostname ? ` (${data.hostname})` : ''}? Dashboard sessions on the previous hostname are signed out${onTunnelOrigin() ? ', including this one' : ''}.`
            : pending?.action === 'clear'
              ? `Clear the selected named tunnel from this machine? Dashboard sessions on ${data?.hostname ?? 'its hostname'} are signed out.`
              : onTunnelOrigin()
                ? 'This browser is using the Cloudflare tunnel. Stopping or rotating it disconnects this page. Start the tunnel again to get a working URL.'
                : pending?.action === 'rotate'
                  ? 'Rotate the tunnel and replace the current public URL?'
                  : pending?.action === 'start'
                    ? `Stop the named tunnel${data?.hostname ? ` (${data.hostname})` : ''} and run a quick tunnel instead?`
                    : 'Stop the Cloudflare tunnel?'
        }
        confirmText={
          pending?.action === 'use' || pending?.action === 'set'
            ? 'Switch'
            : pending?.action === 'clear'
              ? 'Clear'
              : pending?.action === 'rotate'
                ? 'Rotate'
                : pending?.action === 'start'
                  ? 'Replace'
                  : 'Stop'
        }
        isDanger
      />
    </div>
  );
}
