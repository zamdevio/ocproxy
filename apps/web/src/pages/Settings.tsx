import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { setConfiguredTimeZone, timezoneChoices } from '../lib/time';
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';
import { usePageRefresh } from '../usePageRefresh';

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
  const [toolsMode, setToolsMode] = useState('merge');
  const [timezone, setTimezone] = useState('');
  const [autostart, setAutostart] = useState(false);
  const [importText, setImportText] = useState('');
  const [corsOrigins, setCorsOrigins] = useState<string[]>([]);
  const [corsOrigin, setCorsOrigin] = useState('');
  const [corsPolicy, setCorsPolicy] = useState('any');
  const [corsRemove, setCorsRemove] = useState<string | null>(null);
  const [corsReset, setCorsReset] = useState(false);
  const [importReplace, setImportReplace] = useState(false);
  const [importPlan, setImportPlan] = useState<{ changed: string[]; kept: string[] } | null>(null);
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
    retention?: { usage: string; logs: string; audit: string; inspector: string };
  } | null>(null);
  const [savingCapture, setSavingCapture] = useState(false);
  const [pendingSwitch, setPendingSwitch] = useState<string | null>(null);
  const [sweeping, setSweeping] = useState(false);
  const [savingRetention, setSavingRetention] = useState<string | null>(null);
  const [clearing, setClearing] = useState<string | null>(null);

  const { showToast } = useToast();
  const local = useLocalControl();
  const [dirty, setDirty] = useState(false);

  const loadSettings = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const [s, st, cors, auto, disk] = await Promise.all([
        api.getSettings(),
        api.getStatus(),
        api.getCors(),
        api.getAutostart(),
        api.getStorage(),
      ]);
      setStorage(disk ?? null);
      setCorsOrigins(cors?.origins ?? []);
      setCorsPolicy(cors?.policy ?? 'any');
      setSettings(s);
      setAutostart(Boolean(auto?.enabled));
      setStatus(st);
      if (s && !(soft && dirty)) {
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
        setToolsMode(s.tools_mode ?? 'merge');
        setTimezone(s.timezone ?? '');
        setConfiguredTimeZone(s.timezone ?? null);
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
      await api.saveSettings({
        port: Number(port),
        host,
        session_ttl_ms: sessionTtlHours.trim() === '' ? null : Math.round(Number(sessionTtlHours) * 3_600_000),
        session_ttl_remote_ms:
          sessionRemoteHours.trim() === '' ? null : Math.round(Number(sessionRemoteHours) * 3_600_000),
        session_max_age_ms:
          sessionMaxAgeHours.trim() === '' ? null : Math.round(Number(sessionMaxAgeHours) * 3_600_000),
        tools_mode: toolsMode,
      });
      showToast('Settings saved successfully (port/host apply on restart)', 'success');
      setDirty(false);
      loadSettings();
    } catch (err: any) {
      showToast(err.message || 'Failed to save settings', 'error');
    }
  };

  const saveSwitch = (key: string, next: boolean, apply: (value: boolean) => void, write: () => Promise<unknown>) => {
    if (pendingSwitch) return;
    apply(next);
    setPendingSwitch(key);
    void write()
      .then(() => showToast('Setting saved', 'success'))
      .catch((err: any) => {
        apply(!next);
        showToast(err.message || 'Could not save setting', 'error');
      })
      .finally(() => setPendingSwitch(null));
  };

  const handleExport = async () => {
    try {
      const bundle = await api.exportConfig();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ocproxy-config-${Date.now()}.json`;
      a.click();
      showToast('Redacted config exported (secrets omitted)', 'success');
    } catch (err: any) {
      showToast(err.message || 'Export failed', 'error');
    }
  };

  const parseImport = (): unknown | null => {
    try {
      const parsed = JSON.parse(importText);
      return parsed?.config && typeof parsed.config === 'object' ? parsed.config : parsed;
    } catch {
      showToast('Not valid JSON', 'error');
      return null;
    }
  };

  const previewImport = async (e?: FormEvent) => {
    e?.preventDefault();
    const config = parseImport();
    if (!config) return;
    try {
      const plan = await api.importConfig(config, { replace: importReplace, dryRun: true });
      setImportPlan({ changed: plan.changed ?? [], kept: plan.kept ?? [] });
    } catch (err: any) {
      showToast(err.message || 'Import check failed', 'error');
    }
  };

  const handleImport = async () => {
    const config = parseImport();
    if (!config) return;
    try {
      const result = await api.importConfig(config, { replace: importReplace });
      const kept = result.kept?.length ? `; kept ${result.kept.length} existing secret(s)` : '';
      showToast(`Config imported (${result.changed?.length ?? 0} key(s) changed${kept})`, 'success');
      setImportText('');
      loadSettings();
    } catch (err: any) {
      showToast(err.message || 'Import failed', 'error');
    }
  };

  if (loading && !settings) {
    return <LoadingBlock label="Loading settings" />;
  }

  return (
    <div className="space-y-8 max-w-2xl">
      <PageHeader
        title="Settings"
        description="Networking, metrics, sessions, CORS, and a redacted config export (no secrets)."
      />

      <form
        onSubmit={handleSave}
        onInput={() => setDirty(true)}
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4 shadow-xs"
      >
        <h2 className="text-sm font-semibold text-[var(--ink)]">Network & Session</h2>
        <div className="grid grid-cols-2 gap-4">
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

        <div className="grid grid-cols-2 gap-4">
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

        <div className="grid grid-cols-2 gap-4">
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
          <div>
            <label htmlFor="Settings-tools-mode" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Global tools mode
            </label>
            <select
              id="Settings-tools-mode"
              value={toolsMode}
              onChange={(e) => setToolsMode(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="merge">merge</option>
              <option value="template">template</option>
              <option value="client">client</option>
            </select>
            <p className="text-xs text-[var(--muted)] mt-1">
              Free-lane tool roster. merge adds the caller&apos;s tools to the OpenCode roster. template sends the
              OpenCode roster only. client sends only the caller&apos;s tools. A token&apos;s own tools mode overrides
              this.
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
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
        </div>

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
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

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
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

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Dashboard on tailscale</span>
            <p className="text-xs text-[var(--muted)]">Allow the dashboard and its API on the tailnet</p>
          </div>
          <Toggle
            checked={exposeTailscale}
            disabled={pendingSwitch !== null}
            label="Dashboard on tailscale"
            onChange={(next) =>
              saveSwitch('expose_tailscale', next, setExposeTailscale, () =>
                api.saveSettings({ expose_tailscale: next }),
              )
            }
          />
        </div>

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Dashboard on cloudflared</span>
            <p className="text-xs text-[var(--muted)]">Allow the dashboard and its API through the tunnel</p>
          </div>
          <Toggle
            checked={exposeCloudflared}
            disabled={pendingSwitch !== null}
            label="Dashboard on cloudflared"
            onChange={(next) =>
              saveSwitch('expose_cloudflared', next, setExposeCloudflared, () =>
                api.saveSettings({ expose_cloudflared: next }),
              )
            }
          />
        </div>

        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Dashboard on public tunnels</span>
            <p className="text-xs text-[var(--muted)]">
              When off, public tunnel hosts serve the data plane only (`ui.expose`)
            </p>
          </div>
          <Toggle
            checked={expose}
            disabled={pendingSwitch !== null}
            label="Dashboard on public tunnels"
            onChange={(next) => saveSwitch('expose', next, setExpose, () => api.saveSettings({ expose: next }))}
          />
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" className="btn-primary">
            Save Settings
          </button>
        </div>
      </form>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">CORS origins</h2>
            <p className="text-xs text-[var(--muted)]">
              {corsPolicy === 'any' ? 'Allow any origin' : `${corsOrigins.length} allowed origins`}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                void fetch('/health', { method: 'OPTIONS' })
                  .then((res) =>
                    showToast(
                      res.ok ? 'Browser preflight succeeded' : `Preflight returned ${res.status}`,
                      res.ok ? 'success' : 'error',
                    ),
                  )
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

      {/* Redacted config export / import — full migrate is a future backup command */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between gap-3 pb-4 border-b border-[var(--rule)] flex-wrap">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Config export</h2>
            <p className="text-xs text-[var(--muted)] mt-0.5 max-w-md">
              Downloads a redacted <span className="font-mono-data text-[var(--ink)]">config.json</span> twin of{' '}
              <span className="font-mono-data text-[var(--ink)]">ocproxy config export</span>. Secrets, nodes, usage,
              and logs are not included.
            </p>
          </div>
          <button
            type="button"
            onClick={handleExport}
            disabled={!local}
            title={local ? undefined : LOCAL_ONLY_REASON}
            className="btn-secondary text-xs shrink-0"
          >
            Export config
          </button>
        </div>

        <form onSubmit={previewImport} className="space-y-3">
          <label htmlFor="Settings-field-3" className="block text-[12px] font-medium text-[var(--muted)]">
            Import redacted config
          </label>
          <textarea
            id="Settings-field-3"
            rows={4}
            placeholder="Paste redacted config JSON from config export..."
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full font-mono-data text-xs resize-none"
          />
          <p className="text-xs text-[var(--muted)]">
            Redacted values (<span className="font-mono-data">***</span>) keep what this config has now, so tokens and
            keys survive an export and re-import.
          </p>
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
              <Toggle checked={importReplace} onChange={setImportReplace} label="Replace the whole config" />
              Replace the whole config (tokens and providers not in the file are removed)
            </div>
            <button
              type="submit"
              disabled={!local}
              title={local ? undefined : LOCAL_ONLY_REASON}
              className="btn-secondary text-xs"
            >
              Import
            </button>
          </div>
        </form>
      </div>

      {storage && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-3 shadow-xs">
          <div className="flex items-center gap-2 text-xs text-[var(--ink)]">
            <Toggle
              checked={storage.inspector_enabled === true}
              disabled={!local || savingCapture}
              title={local ? undefined : LOCAL_ONLY_REASON}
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
            Record inspector traces
          </div>
          <p className="text-xs text-[var(--muted)]">
            Off by default. Usage and service logs stay on. Same switch as{' '}
            <span className="font-mono-data">ocproxy config set storage.inspector.enabled</span>.
          </p>
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-[var(--ink)]">Disk usage</h2>
            <button
              type="button"
              className="btn-secondary"
              disabled={sweeping || !local}
              title={local ? undefined : LOCAL_ONLY_REASON}
              onClick={() => {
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
            >
              Sweep orphans
            </button>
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
              <span className="font-mono-data text-[var(--ink)]">{value} B</span>
            </div>
          ))}
          <h2 className="text-sm font-semibold text-[var(--ink)] pt-2">Retention</h2>
          <p className="text-xs text-[var(--muted)]">
            Never keeps every file. The inspector still keeps at most 200 traces. Clear removes records older than the
            chosen window.
          </p>
          {(['usage', 'logs', 'audit', 'inspector'] as const).map((store) => (
            <div key={store} className="flex items-center justify-between gap-3 text-xs">
              <span className="text-[var(--muted)]">{store}</span>
              <div className="flex items-center gap-2">
                <select
                  value={
                    storage.retention?.[store] ?? (store === 'logs' ? '14d' : store === 'inspector' ? '7d' : '30d')
                  }
                  disabled={!local || savingRetention === store}
                  title={local ? undefined : LOCAL_ONLY_REASON}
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
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  disabled={!local || clearing === store}
                  title={local ? undefined : LOCAL_ONLY_REASON}
                  onClick={() => {
                    setClearing(store);
                    void api
                      .clearStorage({ store, older_than: '30d' })
                      .then((res) => {
                        showToast(`Cleared ${res.removed ?? 0} old ${store} records`, 'success');
                        return api.getStorage();
                      })
                      .then((disk) => setStorage(disk ?? null))
                      .catch((err: Error) => showToast(err.message || 'Could not clear storage', 'error'))
                      .finally(() => setClearing(null));
                  }}
                >
                  Clear older than 30d
                </button>
              </div>
            </div>
          ))}
          <button
            type="button"
            className="btn-secondary text-xs"
            disabled={!local || clearing === 'inspector-all'}
            title={local ? undefined : LOCAL_ONLY_REASON}
            onClick={() => {
              setClearing('inspector-all');
              void api
                .clearStorage({ store: 'inspector', all: true })
                .then((res) => {
                  showToast(`Cleared ${res.removed ?? 0} inspector traces`, 'success');
                  return api.getStorage();
                })
                .then((disk) => setStorage(disk ?? null))
                .catch((err: Error) => showToast(err.message || 'Could not clear inspector', 'error'))
                .finally(() => setClearing(null));
            }}
          >
            Clear all inspector
          </button>
        </div>
      )}

      {status?.paths && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-3 font-mono-data text-xs shadow-xs">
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
      <ConfirmDialog
        isOpen={Boolean(importPlan)}
        onClose={() => setImportPlan(null)}
        onConfirm={() => {
          void handleImport();
        }}
        title={importReplace ? 'Replace configuration' : 'Merge configuration'}
        message={
          importPlan && importPlan.changed.length > 0
            ? `Changes: ${importPlan.changed.join(', ')}.${
                importPlan.kept.length ? ` Keeps ${importPlan.kept.length} existing secret(s).` : ''
              }`
            : 'No differences from the current config.'
        }
        confirmText="Import"
        isDanger={importReplace}
      />
    </div>
  );
}
