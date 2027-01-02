import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { DisabledReason } from '../components/DisabledReason';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { formatBytes } from '../lib/bytes';
import { navigateToSection } from '../lib/sectionLink';
import { setConfiguredTimeZone, timezoneChoices } from '../lib/time';
import { useAccess } from '../useAccess';
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';

const LOCAL_DIALOG = {
  reason: LOCAL_ONLY_REASON,
  remedy:
    'Host-level controls change the machine running ocproxy (service, files, and local settings), so they are only offered on the loopback dashboard. Nothing is wrong with your session — public and tailnet surfaces remain read-only for these actions.',
};

import { usePageRefresh } from '../usePageRefresh';

type StoreName = 'usage' | 'logs' | 'audit' | 'inspector';
type ClearStore = StoreName | 'all';

const STORE_LABELS: Record<ClearStore, string> = {
  usage: 'Usage records (request history behind Overview and Usage charts)',
  logs: 'Service logs (proxy, cloudflared, rotated files)',
  audit: 'Audit trail (who changed what, no secrets)',
  inspector: 'Inspector traces and their captured media',
  all: 'Every store: usage, logs, audit, and inspector',
};

const CLEAR_WINDOWS = ['7d', '14d', '30d', '90d', '6mo'] as const;

/**
 * Destructive control that stays disabled on remote surfaces but still opens a
 * detailed reason dialog when the user clicks it (native disabled buttons don't
 * fire click events, so we render the disabled state with aria-disabled instead).
 */
function LocalOnlyAction({
  label,
  detail,
  busy,
  local,
  className = 'btn-secondary text-xs',
  reason = LOCAL_ONLY_REASON,
  command,
  onClick,
}: {
  label: string;
  detail: string;
  busy?: boolean;
  local: boolean;
  className?: string;
  reason?: string;
  command?: string;
  onClick: () => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        className={className}
        aria-disabled={!local || busy}
        title={local ? undefined : reason}
        onClick={() => {
          if (!local) {
            setOpen(true);
            return;
          }
          if (busy) return;
          onClick();
        }}
      >
        {label}
      </button>
      {!local ? <DisabledReason label={label} reason={reason} remedy={detail} command={command} /> : null}
      {open && (
        <Dialog isOpen={open} onClose={() => setOpen(false)} title={`Why is ${label} disabled?`}>
          <div className="space-y-3 text-[13px] leading-relaxed">
            <p className="text-[var(--ink)]">{reason}</p>
            <p className="text-[var(--muted)]">{detail}</p>
            {command ? (
              <p>
                <code className="font-mono-data text-xs bg-[var(--surface-2)] px-1.5 py-0.5 rounded">{command}</code>
              </p>
            ) : null}
            <div className="flex justify-end pt-2">
              <button type="button" className="btn-secondary text-xs" onClick={() => setOpen(false)}>
                Got it
              </button>
            </div>
          </div>
        </Dialog>
      )}
    </span>
  );
}

/**
 * Dashboard-exposure toggles. Turning one off from a public surface can lock the
 * user out of the dashboard on that surface, so a remote session must confirm it.
 */
const EXPOSE_TOGGLES = {
  expose: {
    label: 'Allow dashboard on remote surfaces',
    hint: 'Master switch for every remote surface (`ui.expose`). Turning on a surface below also enables this.',
    key: 'expose' as const,
  },
  expose_tailscale: {
    label: 'Dashboard on tailscale',
    hint: 'Allow the dashboard and its API on the tailnet (needs the master switch; turning it on enables it)',
    key: 'expose_tailscale' as const,
  },
  expose_cloudflared: {
    label: 'Dashboard on cloudflared',
    hint: 'Allow the dashboard and its API through the tunnel (needs the master switch; turning it on enables it)',
    key: 'expose_cloudflared' as const,
  },
} as const;

type ExposeToggleKey = keyof typeof EXPOSE_TOGGLES;

export function SettingsView() {
  const [settings, setSettings] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [port, setPort] = useState(7410);
  const [host, setHost] = useState('127.0.0.1');
  const [metrics, setMetrics] = useState(true);
  const [expose, setExpose] = useState(true);
  const [exposeTailscale, setExposeTailscale] = useState(true);
  const [exposeCloudflared, setExposeCloudflared] = useState(true);
  const [sessionTtlHours, setSessionTtlHours] = useState('');
  const [sessionRemoteHours, setSessionRemoteHours] = useState('');
  const [sessionMaxAgeHours, setSessionMaxAgeHours] = useState('');
  const [revokeOnUnexpose, setRevokeOnUnexpose] = useState(false);
  const [toolsMode, setToolsMode] = useState('client');
  const [harnessPrompt, setHarnessPrompt] = useState(true);
  const [timezone, setTimezone] = useState('');
  const [autostart, setAutostart] = useState(false);
  const [corsOrigins, setCorsOrigins] = useState<string[]>([]);
  const [corsOrigin, setCorsOrigin] = useState('');
  const [corsPolicy, setCorsPolicy] = useState('any');
  const [corsRemove, setCorsRemove] = useState<string | null>(null);
  const [corsReset, setCorsReset] = useState(false);
  const [storage, setStorage] = useState<{
    config: number;
    usage: number;
    inspector: number;
    media: number;
    logs: number;
    audit: number;
    database: number;
    total: number;
    inspector_enabled?: boolean;
    inspector_trace_cap?: number | null;
    orphan_media?: { count: number; bytes: number };
    retention?: { usage: string; logs: string; audit: string; inspector: string };
  } | null>(null);
  const [savingCapture, setSavingCapture] = useState(false);
  const [savingTraceCap, setSavingTraceCap] = useState(false);
  const [clearTracesOpen, setClearTracesOpen] = useState(false);
  const [sweepConfirmOpen, setSweepConfirmOpen] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null);
  const [exposeConfirm, setExposeConfirm] = useState<keyof typeof EXPOSE_TOGGLES | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [savingRetention, setSavingRetention] = useState<string | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);
  const [clearOpen, setClearOpen] = useState(false);
  const [clearStoreSel, setClearStoreSel] = useState<ClearStore>('usage');
  const [clearWindow, setClearWindow] = useState<(typeof CLEAR_WINDOWS)[number]>('30d');

  const { showToast } = useToast();
  const local = useLocalControl();
  const accessState = useAccess();
  const canData = accessState.can('manage-data');
  const dataCopy = accessState.reason('manage-data');
  const [accessSettings, setAccessSettings] = useState<Record<string, Record<string, boolean>>>({});
  const [dirty, setDirty] = useState(false);
  const loadSettings = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const [s, st, cors, auto, disk, harness] = await Promise.all([
        api.getSettings(),
        api.getStatus(),
        api.getCors(),
        api.getAutostart(),
        api.getStorage(),
        api.getConfigKey('free_lane.harness_prompt').catch(() => null),
      ]);
      setStorage(disk ?? null);
      setCorsOrigins(cors?.origins ?? []);
      setCorsPolicy(cors?.policy ?? 'any');
      setSettings(s);
      setAutostart(Boolean(auto?.enabled));
      setStatus(st);
      setHarnessPrompt(harness?.value === true);
      if (s && !(soft && dirty)) {
        applySettings(s);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadSettings(false);
  }, []);

  usePageRefresh(() => loadSettings(true), 'settings');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const updated = await api.saveSettings({
        port: Number(port),
        host,
        session_ttl_ms: sessionTtlHours.trim() === '' ? null : Math.round(Number(sessionTtlHours) * 3_600_000),
        session_ttl_remote_ms:
          sessionRemoteHours.trim() === '' ? null : Math.round(Number(sessionRemoteHours) * 3_600_000),
        session_max_age_ms:
          sessionMaxAgeHours.trim() === '' ? null : Math.round(Number(sessionMaxAgeHours) * 3_600_000),
      });
      applySettings(updated);
      showToast('Settings saved successfully (port/host apply on restart)', 'success');
      setDirty(false);
    } catch (err: any) {
      showToast(err.message || 'Failed to save settings', 'error');
    }
  };

  /** Refresh form state from a settings object (the server returns the full view after each write). */
  const applySettings = (raw: any) => {
    // POST /api/settings answers {ok, settings}; GET answers the view directly.
    const s =
      raw && typeof raw === 'object' && 'settings' in raw && typeof raw.settings === 'object' ? raw.settings : raw;
    if (!s) return;
    setPort(s.port || 7410);
    setHost(s.host || '127.0.0.1');
    setMetrics(s.metrics ?? true);
    setExpose(s.expose !== false);
    setExposeTailscale(s.expose_tailscale !== false);
    setExposeCloudflared(s.expose_cloudflared !== false);
    setSessionTtlHours(s.session_ttl_ms ? String(s.session_ttl_ms / 3_600_000) : '');
    setSessionRemoteHours(s.session_ttl_remote_ms ? String(s.session_ttl_remote_ms / 3_600_000) : '');
    setSessionMaxAgeHours(s.session_max_age_ms ? String(s.session_max_age_ms / 3_600_000) : '');
    setRevokeOnUnexpose(s.revoke_on_unexpose === true);
    setToolsMode(s.tools_mode ?? 'client');
    setTimezone(s.timezone ?? '');
    setAccessSettings(s.access ?? {});
  };

  const saveSwitch = (key: string, next: boolean, apply: (value: boolean) => void, write: () => Promise<unknown>) => {
    if (pendingSwitch) return;
    apply(next);
    setPendingSwitch(key);
    void write()
      .then((res: any) => {
        if (res?.settings || res?.expose !== undefined) applySettings(res);
        showToast('Setting saved', 'success');
      })
      .catch((err: any) => {
        apply(!next);
        showToast(err.message || 'Could not save setting', 'error');
      })
      .finally(() => setPendingSwitch(null));
  };

  /**
   * Expose toggles from a remote surface: turning the dashboard off where you
   * sit can lock you out, so the change needs an explicit confirmation. From a
   * local surface it saves directly.
   */
  const saveExpose = (key: ExposeToggleKey, next: boolean, apply: (value: boolean) => void) => {
    if (!next && !local) {
      setExposeConfirm(key);
      return;
    }
    saveSwitch(key, next, apply, () => api.saveSettings({ [EXPOSE_TOGGLES[key].key]: next }));
  };

  const runClear = (store: ClearStore, olderThan: string | null, all: boolean) => {
    setClearing(store);
    void api
      .clearStorage({ store, older_than: all ? undefined : (olderThan ?? undefined), all })
      .then((res) => {
        showToast(`Removed ${res.removed ?? 0} ${store === 'all' ? 'record(s)' : `${store} record(s)`}`, 'success');
        return api.getStorage();
      })
      .then((disk) => setStorage(disk ?? null))
      .catch((err: Error) => showToast(err.message || 'Could not clear storage', 'error'))
      .finally(() => setClearing(null));
  };

  if (loading && !settings) {
    return <LoadingBlock label="Loading settings" />;
  }

  return (
    <div className="space-y-8 max-w-2xl">
      <PageHeader title="Settings" description="Networking, sessions, tools, CORS, and disk usage with retention." />

      <nav aria-label="Settings sections" className="flex flex-wrap gap-2 text-xs">
        {(
          [
            ['network-session', 'Network & Session'],
            ['inspector', 'Inspector capture'],
            ['usage', 'Usage'],
            ['retention', 'Retention'],
          ] as const
        ).map(([section, label]) => (
          <button
            key={section}
            type="button"
            className="btn-secondary text-xs"
            onClick={() => navigateToSection(section)}
          >
            {label}
          </button>
        ))}
      </nav>

      <form
        onSubmit={handleSave}
        onInput={() => setDirty(true)}
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <h2 id="network-session" className="text-sm font-semibold text-[var(--ink)]">
            Network & Session
          </h2>
          <button type="submit" className="btn-primary text-xs" disabled={!dirty || pendingSwitch !== null}>
            Save Settings
          </button>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="Settings-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Daemon Port
            </label>
            <input
              id="Settings-field-0"
              type="number"
              value={port}
              onChange={(e) => setPort(Number(e.target.value))}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Settings-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Listen Host
            </label>
            <input
              id="Settings-field-1"
              type="text"
              value={host}
              onChange={(e) => setHost(e.target.value)}
              className="w-full font-mono-data"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              {host === '0.0.0.0'
                ? 'Bound to all interfaces (legacy): the tailnet IP and LAN interfaces answer directly.'
                : /^100\./.test(host)
                  ? 'Bound to the tailnet IP only (loopback stays available): the direct tailnet link works without exposing LAN interfaces.'
                  : 'Loopback: local dashboard, cloudflared, and tailscale serve reach it. Bind the tailnet IP from Tailscale to expose only the direct tailnet link.'}
            </p>
          </div>
        </div>

        <div>
          <label htmlFor="Settings-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Dashboard sign-in idle timeout (hours)
          </label>
          <input
            id="Settings-field-2"
            type="number"
            min={0.1}
            step="any"
            placeholder={`default ${(settings?.session_ttl_default_ms ?? 43_200_000) / 3_600_000}`}
            value={sessionTtlHours}
            onChange={(e) => setSessionTtlHours(e.target.value)}
            className="w-full font-mono-data"
          />
          <p className="text-xs text-[var(--muted)] mt-1">
            Idle dashboard sessions sign out after this long (<span className="font-mono-data">ui.session_ttl_ms</span>
            ). Blank uses the default.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="Settings-remote-ttl" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Remote session idle timeout (hours)
            </label>
            <input
              id="Settings-remote-ttl"
              type="number"
              min={0.1}
              step="any"
              placeholder="same as local"
              value={sessionRemoteHours}
              onChange={(e) => setSessionRemoteHours(e.target.value)}
              className="w-full font-mono-data"
            />
            <p className="text-xs text-[var(--muted)] mt-1">For tunnel, tailnet, and outside sessions.</p>
          </div>
          <div>
            <label htmlFor="Settings-max-age" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Absolute session cap (hours)
            </label>
            <input
              id="Settings-max-age"
              type="number"
              min={0.1}
              step="any"
              placeholder="8 × idle timeout"
              value={sessionMaxAgeHours}
              onChange={(e) => setSessionMaxAgeHours(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="Settings-timezone" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Time zone
            </label>
            <select
              id="Settings-timezone"
              value={timezone}
              disabled={pendingSwitch !== null}
              onChange={(e) => {
                const next = e.target.value;
                const previous = timezone;
                setTimezone(next);
                setPendingSwitch('timezone');
                void api
                  .saveSettings({ timezone: next || null })
                  .then(() => {
                    setConfiguredTimeZone(next || null);
                    showToast('Setting saved', 'success');
                  })
                  .catch((err: any) => {
                    setTimezone(previous);
                    showToast(err.message || 'Could not save setting', 'error');
                  })
                  .finally(() => setPendingSwitch(null));
              }}
              className="w-full font-mono-data cursor-pointer"
            >
              {timezoneChoices().map((choice) => (
                <option key={choice.label} value={choice.value}>
                  {choice.label}
                </option>
              ))}
            </select>
            <p className="text-xs text-[var(--muted)] mt-1">
              Local follows this browser. UTC is the first listed zone.
            </p>
          </div>
        </div>
      </form>

      <form
        onInput={() => setDirty(true)}
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs"
      >
        <h2 id="free-lane" className="text-sm font-semibold text-[var(--ink)]">
          Free lane
        </h2>
        <p className="text-xs text-[var(--muted)] -mt-2">
          How the OpenCode free providers shape requests. Changes save as you make them.
        </p>
        <div>
          <label htmlFor="Settings-tools-mode" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Global tools mode{' '}
            <span className="ml-1 align-middle inline-flex items-center rounded-full border border-[var(--accent)] px-2 py-px text-[10px] font-medium text-[var(--accent)]">
              OpenCode free lane
            </span>
          </label>
          <select
            id="Settings-tools-mode"
            value={toolsMode}
            disabled={pendingSwitch !== null}
            onChange={(e) => {
              const next = e.target.value;
              const previous = toolsMode;
              setToolsMode(next);
              setPendingSwitch('tools_mode');
              void api
                .saveSettings({ tools_mode: next as any })
                .then((updated) => {
                  showToast('Setting saved', 'success');
                  if (updated) applySettings(updated);
                })
                .catch((err: any) => {
                  setToolsMode(previous);
                  showToast(err.message || 'Could not save setting', 'error');
                })
                .finally(() => setPendingSwitch(null));
            }}
            className="w-full font-mono-data cursor-pointer"
          >
            <option value="client">client (recommended)</option>
            <option value="merge">merge</option>
            <option value="template">template</option>
          </select>
          <p className="text-xs text-[var(--muted)] mt-1">
            How free-lane providers (OpenCode free) shape the tool roster. client sends only the caller&apos;s tools —
            the safest default because the free-lane roster tools usually do not exist on the caller. merge adds the
            caller&apos;s tools to the OpenCode roster; template sends the OpenCode roster only. A token&apos;s own
            tools mode overrides this.
          </p>
        </div>

        <div className="flex items-center justify-between py-2 border-t border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Free-lane harness prompt</span>
            <p className="text-xs text-[var(--muted)]">
              Keep the OpenCode harness system prompt on free-lane requests. Turning it off sends requests as a clean
              model with no harness persona — the free provider&apos;s gate may reject those, so re-enable it if
              free-lane calls start failing.
            </p>
          </div>
          <Toggle
            checked={harnessPrompt}
            disabled={!local || pendingSwitch !== null}
            title={local ? undefined : LOCAL_ONLY_REASON}
            label="Free-lane harness prompt"
            onChange={(next) =>
              saveSwitch('harness_prompt', next, setHarnessPrompt, () =>
                api.setConfigKey('free_lane.harness_prompt', next),
              )
            }
          />
        </div>
      </form>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs">
        <h2 id="general" className="text-sm font-semibold text-[var(--ink)]">
          General
        </h2>
        <div className="flex justify-end">
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              window.location.hash = '#/onboard';
            }}
          >
            Rerun setup
          </button>
        </div>
        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Start ocproxy on login</span>
            <p className="text-xs text-[var(--muted)]">Local machine only (autostart entry)</p>
          </div>
          <Toggle
            checked={autostart}
            disabled={!local || pendingSwitch !== null}
            title={local ? undefined : LOCAL_ONLY_REASON}
            label="Start ocproxy on login"
            onChange={(next) => saveSwitch('autostart', next, setAutostart, () => api.setAutostart(next))}
          />
          {!local ? (
            <DisabledReason
              label="Start ocproxy on login"
              reason={LOCAL_DIALOG.reason}
              remedy="Autostart registers an OS login entry on the machine running ocproxy. From this remote surface you cannot verify or change that entry, so the switch stays off-limits here. Open the dashboard on the host (http://127.0.0.1:7410) to change it, or run `ocproxy service autostart on`."
              command="ocproxy service autostart on"
            />
          ) : null}
        </div>

        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Revoke sessions on unexpose</span>
            <p className="text-xs text-[var(--muted)]">
              End a surface's sessions when its tunnel or tailnet is turned off
            </p>
          </div>
          <Toggle
            checked={revokeOnUnexpose}
            disabled={pendingSwitch !== null}
            label="Revoke sessions on unexpose"
            onChange={(next) =>
              saveSwitch('revoke_on_unexpose', next, setRevokeOnUnexpose, () =>
                api.saveSettings({ revoke_on_unexpose: next }),
              )
            }
          />
        </div>

        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Collect Prometheus Metrics</span>
            <p className="text-xs text-[var(--muted)]">Expose `/metrics` endpoint on daemon port</p>
          </div>
          <Toggle
            checked={metrics}
            disabled={pendingSwitch !== null}
            label="Collect Prometheus Metrics"
            onChange={(next) => saveSwitch('metrics', next, setMetrics, () => api.saveSettings({ metrics: next }))}
          />
        </div>

        {(Object.keys(EXPOSE_TOGGLES) as ExposeToggleKey[]).map((key) => {
          const entry = EXPOSE_TOGGLES[key];
          const checked = key === 'expose' ? expose : key === 'expose_tailscale' ? exposeTailscale : exposeCloudflared;
          const apply = (v: boolean) =>
            key === 'expose'
              ? setExpose(v)
              : key === 'expose_tailscale'
                ? setExposeTailscale(v)
                : setExposeCloudflared(v);
          return (
            <div key={key} className="flex items-center justify-between py-2 last:border-0">
              <div>
                <span className="font-semibold text-xs">{entry.label}</span>
                <p className="text-xs text-[var(--muted)]">{entry.hint}</p>
              </div>
              <Toggle
                checked={checked}
                disabled={pendingSwitch !== null}
                label={entry.label}
                onChange={(next) => saveExpose(key, next, apply)}
              />
            </div>
          );
        })}
        <p className="text-xs text-[var(--muted)]">
          Turning a dashboard surface off from that surface can lock you out; from a public surface you will be asked to
          confirm. Data-plane endpoints (<span className="font-mono-data">/v1/*</span>) stay reachable either way.
        </p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs">
        <h2 id="public-access" className="text-sm font-semibold text-[var(--ink)]">
          Public surface access
        </h2>
        <p className="text-xs text-[var(--muted)]">
          Local keeps full access. Public surfaces start read-only; allow a capability per surface here.
        </p>
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr>
                <th className="text-left py-2 pr-3 text-[var(--muted)]">Surface</th>
                {(
                  [
                    'view',
                    'manage-data',
                    'manage-upstreams',
                    'manage-tokens',
                    'manage-exposure',
                    'manage-settings',
                  ] as const
                ).map((capability) => (
                  <th key={capability} className="py-2 px-1 text-center text-[var(--muted)] font-medium">
                    {capability}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              <tr className="border-t border-[var(--rule)]">
                <td className="py-2 pr-3 font-semibold text-[var(--ink)]">local</td>
                <td colSpan={6} className="py-2 text-center text-[var(--muted)]">
                  full access (fixed)
                </td>
              </tr>
              {(['tailscale', 'cloudflared', 'outside'] as const).map((surface) => (
                <tr key={surface} className="border-t border-[var(--rule)]">
                  <td className="py-2 pr-3 font-semibold text-[var(--ink)]">{surface}</td>
                  {(
                    [
                      'view',
                      'manage-data',
                      'manage-upstreams',
                      'manage-tokens',
                      'manage-exposure',
                      'manage-settings',
                    ] as const
                  ).map((capability) => {
                    const checked =
                      capability === 'view'
                        ? accessSettings?.[surface]?.view !== false
                        : accessSettings?.[surface]?.[capability] === true;
                    const key = `${surface}:${capability}`;
                    return (
                      <td key={capability} className="py-2 px-1 text-center">
                        <Toggle
                          checked={checked}
                          disabled={pendingSwitch === key}
                          label={`${surface} ${capability}`}
                          onChange={(next) => {
                            const nextAccess = {
                              ...accessSettings,
                              [surface]: { ...(accessSettings?.[surface] ?? {}), [capability]: next },
                            };
                            saveSwitch(
                              key,
                              next,
                              (value) => setAccessSettings(value ? nextAccess : accessSettings),
                              () => api.saveSettings({ access: nextAccess }),
                            );
                          }}
                        />
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
          <div>
            <h2 id="cors" className="text-sm font-semibold text-[var(--ink)]">
              CORS origins
            </h2>
            <p className="text-xs text-[var(--muted)]">
              {corsPolicy === 'any' ? 'Allow any origin' : `${corsOrigins.length} allowed origins`}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                void fetch('/health', { method: 'OPTIONS' })
                  .then((res) => {
                    const allowed = res.headers.get('access-control-allow-origin');
                    const ok = res.ok && (allowed === '*' || allowed === window.location.origin);
                    showToast(
                      ok
                        ? 'Browser preflight succeeded'
                        : `Preflight returned ${res.status}${allowed ? '' : ' without allowing this origin'}`,
                      ok ? 'success' : 'error',
                    );
                  })
                  .catch(() => showToast('Browser preflight failed', 'error'));
              }}
            >
              Test from this browser
            </button>
            <button type="button" className="btn-secondary text-xs" onClick={() => setCorsReset(true)}>
              Reset to any
            </button>
          </div>
        </div>
        {corsOrigins.length === 0 ? (
          <p className="text-xs text-[var(--muted)]">
            An empty list allows any origin, which is the local default. Add origins to restrict browser callers.
          </p>
        ) : (
          <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg">
            {corsOrigins.map((origin) => (
              <div key={origin} className="flex items-center justify-between px-3 py-2 text-xs font-mono-data">
                <span>{origin}</span>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() => setCorsRemove(origin)}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void api
              .saveCors({ origin: corsOrigin.trim() })
              .then((res) => {
                setCorsOrigins(res.origins ?? []);
                setCorsPolicy(res.policy ?? 'any');
                setCorsOrigin('');
                showToast('CORS origin added', 'success');
              })
              .catch((err: any) => showToast(err.message || 'Could not add origin', 'error'));
          }}
        >
          <input
            value={corsOrigin}
            onChange={(e) => setCorsOrigin(e.target.value)}
            placeholder="https://app.example"
            className="flex-1 font-mono-data"
          />
          <button type="submit" className="btn-primary text-xs">
            Add origin
          </button>
        </form>
      </div>

      {storage && (
        <>
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 id="inspector-capture" className="text-sm font-semibold text-[var(--ink)]">
                  Inspector capture
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Record request/response bodies and media on this machine. All inspector settings live here.
                </p>
              </div>
              <LocalOnlyAction
                label="Clear traces"
                local={canData}
                reason={dataCopy.reason}
                command={dataCopy.command}
                busy={clearing === 'inspector'}
                detail="Clearing inspector traces deletes captured request/response bodies and media from this machine's disk."
                onClick={() => setClearTracesOpen(true)}
              />
            </div>
            <div className="flex items-center gap-2 text-xs text-[var(--ink)]">
              <Toggle
                checked={storage.inspector_enabled === true}
                disabled={!local || !canData || savingCapture}
                title={!local ? LOCAL_ONLY_REASON : canData ? undefined : dataCopy.reason}
                label="Record inspector traces"
                onChange={(enabled) => {
                  setSavingCapture(true);
                  void api
                    .setConfigKey('storage.inspector.enabled', enabled)
                    .then(() => api.getStorage())
                    .then((disk) => setStorage(disk ?? null))
                    .catch((err: Error) => showToast(err.message || 'Could not change inspector capture', 'error'))
                    .finally(() => setSavingCapture(false));
                }}
              />
              {!canData ? (
                <DisabledReason
                  label="Record inspector traces"
                  reason={dataCopy.reason}
                  remedy={dataCopy.remedy}
                  command={dataCopy.command}
                />
              ) : null}
              Record inspector traces
            </div>
            <p className="text-xs text-[var(--muted)]">
              Off by default. Usage and service logs stay on. Same switch as{' '}
              <span className="font-mono-data">ocproxy config set storage.inspector.enabled</span>.
            </p>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[var(--rule)]">
              <div>
                <label htmlFor="inspector-trace-cap" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Trace cap (newest traces)
                </label>
                <input
                  id="inspector-trace-cap"
                  type="number"
                  min={1}
                  placeholder="200"
                  value={storage.inspector_trace_cap == null ? '' : storage.inspector_trace_cap}
                  disabled={!local || !canData || savingTraceCap}
                  title={!local ? LOCAL_ONLY_REASON : canData ? undefined : dataCopy.reason}
                  onChange={(e) => {
                    const raw = e.target.value.trim();
                    const next = raw === '' ? null : Number(raw);
                    if (raw !== '' && (!Number.isFinite(next) || (next as number) < 1)) return;
                    setSavingTraceCap(true);
                    void api
                      .setConfigKey('storage.inspector.trace_cap', next)
                      .then(() => api.getStorage())
                      .then((disk) => setStorage(disk ?? null))
                      .catch((err: Error) => showToast(err.message || 'Could not change trace cap', 'error'))
                      .finally(() => setSavingTraceCap(false));
                  }}
                  className="w-full font-mono-data"
                />
                {!canData ? (
                  <DisabledReason
                    label="Trace cap"
                    reason={dataCopy.reason}
                    remedy={dataCopy.remedy}
                    command={dataCopy.command}
                  />
                ) : null}
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Blank disables the count cap; the retention window still applies.
                </p>
              </div>
              <div>
                <label htmlFor="inspector-retention" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Retention
                </label>
                <select
                  id="inspector-retention"
                  value={storage.retention?.inspector ?? '7d'}
                  disabled={!canData || savingRetention === 'inspector'}
                  title={canData ? undefined : dataCopy.reason}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSavingRetention('inspector');
                    void api
                      .setConfigKey('storage.retention.inspector', value)
                      .then(() => api.getStorage())
                      .then((disk) => setStorage(disk ?? null))
                      .catch((err: Error) => showToast(err.message || 'Could not change retention', 'error'))
                      .finally(() => setSavingRetention(null));
                  }}
                  className="w-full font-mono-data cursor-pointer"
                >
                  {['never', '7d', '14d', '30d', '90d', '6mo'].map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                {!canData ? (
                  <DisabledReason
                    label="Inspector retention"
                    reason={dataCopy.reason}
                    remedy={dataCopy.remedy}
                    command={dataCopy.command}
                  />
                ) : null}
                <p className="text-[11px] text-[var(--muted)] mt-1">
                  Traces older than this are dropped on the next sweep.
                </p>
              </div>
            </div>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-3 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 id="usage-settings" className="text-sm font-semibold text-[var(--ink)]">
                  Usage
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Usage rollups power Overview and Usage charts. Retention and clearing live here.
                </p>
              </div>
              <LocalOnlyAction
                label="Clear usage"
                local={canData}
                reason={dataCopy.reason}
                command={dataCopy.command}
                busy={clearing === 'usage'}
                detail="Clearing usage records permanently deletes the request history behind Overview and Usage charts from this machine."
                onClick={() => {
                  setClearStoreSel('usage');
                  setClearWindow('30d');
                  setClearOpen(true);
                }}
              />
            </div>
            <div className="flex items-center justify-between gap-3 text-xs">
              <label htmlFor="usage-retention" className="text-[var(--muted)]">
                Usage retention
              </label>
              <select
                id="usage-retention"
                value={storage.retention?.usage ?? '30d'}
                disabled={!canData || savingRetention === 'usage'}
                title={canData ? undefined : dataCopy.reason}
                onChange={(event) => {
                  const value = event.target.value;
                  setSavingRetention('usage');
                  void api
                    .setConfigKey('storage.retention.usage', value)
                    .then(() => api.getStorage())
                    .then((disk) => setStorage(disk ?? null))
                    .catch((err: Error) => showToast(err.message || 'Could not change retention', 'error'))
                    .finally(() => setSavingRetention(null));
                }}
                className="w-40 font-mono-data cursor-pointer"
              >
                {['never', '7d', '14d', '30d', '90d', '6mo'].map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
              {!canData ? (
                <DisabledReason
                  label="Usage retention"
                  reason={dataCopy.reason}
                  remedy={dataCopy.remedy}
                  command={dataCopy.command}
                />
              ) : null}
            </div>
            <p className="text-[11px] text-[var(--muted)]">
              Usage records older than this are dropped on the next sweep. Never keeps every file.
            </p>
          </div>

          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-3 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <h2 id="disk-usage" className="text-sm font-semibold text-[var(--ink)]">
                Disk usage
              </h2>
              <LocalOnlyAction
                label="Sweep orphans"
                className="btn-secondary"
                local={canData}
                reason={dataCopy.reason}
                command={dataCopy.command}
                busy={sweeping}
                detail="Sweeping deletes inspector media folders whose traces are already gone. It reads and removes files on the host."
                onClick={() => setSweepConfirmOpen(true)}
              />
            </div>
            {(
              [
                ['config', storage.config],
                ['usage', storage.usage],
                ['inspector', storage.inspector],
                ['media', storage.media],
                ['logs', storage.logs],
                ['audit', storage.audit],
                ['database', storage.database ?? 0],
                ['total', storage.total],
              ] as Array<[string, number]>
            ).map(([label, value]) => (
              <div key={label} className="flex justify-between py-1 border-b border-[var(--rule)]/50 text-xs">
                <span className="text-[var(--muted)]">{label}</span>
                <span className="font-mono-data text-[var(--ink)]">{formatBytes(value)}</span>
              </div>
            ))}
          </div>

          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-3 shadow-xs">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
              <div>
                <h2 id="retention" className="text-sm font-semibold text-[var(--ink)]">
                  Retention
                </h2>
                <p className="text-xs text-[var(--muted)]">
                  Never keeps every file. Retention for logs and audit lives here; usage settings live in the Usage
                  block above and inspector settings in Inspector capture above.
                </p>
              </div>
              <LocalOnlyAction
                label="Clear data"
                local={canData}
                reason={dataCopy.reason}
                command={dataCopy.command}
                busy={clearing !== null}
                detail="Clearing data permanently deletes usage records, logs, audit entries, and inspector traces from this machine."
                onClick={() => {
                  setClearStoreSel('usage');
                  setClearWindow('30d');
                  setClearOpen(true);
                }}
              />
            </div>
            {(['logs', 'audit'] as const).map((store) => (
              <div key={store} className="flex items-center justify-between gap-3 text-xs">
                <span className="text-[var(--muted)]">{store}</span>
                <select
                  value={storage.retention?.[store] ?? (store === 'logs' ? '14d' : '30d')}
                  disabled={!canData || savingRetention === store}
                  title={canData ? undefined : dataCopy.reason}
                  onChange={(event) => {
                    const value = event.target.value;
                    setSavingRetention(store);
                    void api
                      .setConfigKey(`storage.retention.${store}`, value)
                      .then(() => api.getStorage())
                      .then((disk) => setStorage(disk ?? null))
                      .catch((err: Error) => showToast(err.message || 'Could not change retention', 'error'))
                      .finally(() => setSavingRetention(null));
                  }}
                >
                  {['never', '7d', '14d', '30d', '90d', '6mo'].map((preset) => (
                    <option key={preset} value={preset}>
                      {preset}
                    </option>
                  ))}
                </select>
                {!canData ? (
                  <DisabledReason
                    label={`${store} retention`}
                    reason={dataCopy.reason}
                    remedy={dataCopy.remedy}
                    command={dataCopy.command}
                  />
                ) : null}
              </div>
            ))}
          </div>
        </>
      )}

      {status?.paths && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-3 font-mono-data text-xs shadow-xs">
          <div className="font-semibold text-[var(--muted)] uppercase tracking-wider text-[10px]">Runtime Paths</div>
          {Object.entries(status.paths).map(([k, v]) => (
            <div key={k} className="flex justify-between py-1 border-b border-[var(--rule)]/50">
              <span className="text-[var(--muted)]">{k}:</span>
              <span className="text-[var(--ink)]">{String(v)}</span>
            </div>
          ))}
        </div>
      )}

      <ConfirmDialog
        isOpen={sweepConfirmOpen}
        onClose={() => setSweepConfirmOpen(false)}
        onConfirm={() => {
          setSweeping(true);
          void api
            .sweepStorage()
            .then((res) => {
              showToast(`Removed ${res.removed?.length ?? 0} orphan media folders`, 'success');
              return api.getStorage();
            })
            .then((disk) => setStorage(disk ?? null))
            .catch((err: Error) => showToast(err.message || 'Could not sweep orphan media', 'error'))
            .finally(() => setSweeping(false));
        }}
        title="Sweep orphan media folders?"
        message={`Removes ${storage?.orphan_media?.count ?? 0} orphan media folder${
          storage?.orphan_media?.count === 1 ? '' : 's'
        } (${formatBytes(storage?.orphan_media?.bytes ?? 0)}) whose traces are already gone. Inspector media currently uses ${formatBytes(
          storage?.media ?? 0,
        )}; this cannot be undone.`}
        confirmText="Sweep orphans"
        isDanger
      />
      <ConfirmDialog
        isOpen={clearTracesOpen}
        onClose={() => setClearTracesOpen(false)}
        onConfirm={() => {
          setClearing('inspector');
          void api
            .clearInspector()
            .then((res) => {
              showToast(`Cleared ${res.removed ?? 0} inspector traces`, 'success');
              return api.getStorage();
            })
            .then((disk) => setStorage(disk ?? null))
            .catch((err: Error) => showToast(err.message || 'Could not clear inspector', 'error'))
            .finally(() => setClearing(null));
        }}
        title="Clear inspector traces?"
        message="This permanently deletes all captured request/response bodies and media from this machine's disk. This cannot be undone."
        confirmText="Clear traces"
        isDanger
      />
      <Dialog isOpen={clearOpen} onClose={() => setClearOpen(false)} title="Clear stored data" wide>
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="clear-store" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                What to clear
              </label>
              <select
                id="clear-store"
                value={clearStoreSel}
                onChange={(e) => setClearStoreSel(e.target.value as ClearStore)}
                className="w-full font-mono-data cursor-pointer"
              >
                <option value="usage">usage</option>
                <option value="logs">logs</option>
                <option value="audit">audit</option>
                <option value="inspector">inspector</option>
                <option value="all">everything</option>
              </select>
            </div>
            <div>
              <label htmlFor="clear-window" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Older than
              </label>
              <select
                id="clear-window"
                value={clearWindow}
                disabled={clearStoreSel === 'all'}
                onChange={(e) => setClearWindow(e.target.value as (typeof CLEAR_WINDOWS)[number])}
                className="w-full font-mono-data cursor-pointer"
              >
                {CLEAR_WINDOWS.map((preset) => (
                  <option key={preset} value={preset}>
                    {preset}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <p className="text-xs text-[var(--warn)] bg-[var(--warn)]/10 border border-[var(--warn)] rounded-md p-3">
            This permanently deletes {STORE_LABELS[clearStoreSel]}
            {clearStoreSel === 'all' ? '.' : ` older than ${clearWindow}.`}
            {clearStoreSel === 'usage' || clearStoreSel === 'all'
              ? ' Usage charts lose that history and cannot be recovered.'
              : ''}
            {clearStoreSel === 'inspector' || clearStoreSel === 'all'
              ? ' Captured traces and their media are gone; replay stops working for them.'
              : ''}
            {clearStoreSel === 'audit' ? ' The change history cannot be recovered.' : ''}
          </p>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" className="btn-secondary text-xs" onClick={() => setClearOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger text-xs"
              disabled={clearing !== null}
              onClick={() => {
                setClearOpen(false);
                runClear(clearStoreSel, clearWindow, clearStoreSel === 'all');
              }}
            >
              {clearing !== null ? 'Clearing…' : 'Clear data'}
            </button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={exposeConfirm !== null}
        onClose={() => setExposeConfirm(null)}
        onConfirm={() => {
          const key = exposeConfirm;
          setExposeConfirm(null);
          if (!key) return;
          const entry = EXPOSE_TOGGLES[key];
          const checked = key === 'expose' ? expose : key === 'expose_tailscale' ? exposeTailscale : exposeCloudflared;
          const apply = (v: boolean) =>
            key === 'expose'
              ? setExpose(v)
              : key === 'expose_tailscale'
                ? setExposeTailscale(v)
                : setExposeCloudflared(v);
          // The surface being turned off is the one we are on: show the
          // recovery card right away rather than waiting for an API call to fail.
          window.dispatchEvent(new Event('ocp:blocked'));
          saveSwitch(key, !checked, apply, () => api.saveSettings({ [entry.key]: !checked }));
        }}
        title="Turn the dashboard off on this surface?"
        message="This browser is on the surface being turned off. The dashboard on it stops answering, so you can no longer turn it back on from here — re-enable it from the machine running ocproxy, or with ocproxy config set. The data plane (/v1/*) stays reachable."
        confirmText="Turn it off"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(corsRemove)}
        onClose={() => setCorsRemove(null)}
        onConfirm={() => {
          const origin = corsRemove;
          if (!origin) return;
          void api
            .saveCors({ action: 'remove', origin })
            .then((res) => {
              setCorsOrigins(res.origins ?? []);
              setCorsPolicy(res.policy ?? 'any');
            })
            .catch((err: Error) => showToast(err.message || 'Could not remove CORS origin', 'error'));
        }}
        title="Remove CORS origin"
        message={`Remove ${corsRemove ?? 'this origin'} from the allow list?`}
        confirmText="Remove"
        isDanger
      />
      <ConfirmDialog
        isOpen={corsReset}
        onClose={() => setCorsReset(false)}
        onConfirm={() => {
          void api
            .saveCors({ action: 'reset' })
            .then((res) => {
              setCorsOrigins(res.origins ?? []);
              setCorsPolicy(res.policy ?? 'any');
              showToast('CORS reset to any origin', 'success');
            })
            .catch((err: Error) => showToast(err.message || 'Could not reset CORS', 'error'));
        }}
        title="Reset CORS"
        message="Clear the origin allow list and allow any origin?"
        confirmText="Reset"
        isDanger
      />
    </div>
  );
}
