import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

export function SettingsView() {
  const [settings, setSettings] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  const [port, setPort] = useState(7410);
  const [host, setHost] = useState('127.0.0.1');
  const [metrics, setMetrics] = useState(true);
  const [exposeTailscale, setExposeTailscale] = useState(true);
  const [exposeCloudflared, setExposeCloudflared] = useState(true);
  const [sessionTtl, setSessionTtl] = useState(86400000);
  const [importText, setImportText] = useState('');

  const { showToast } = useToast();

  const loadSettings = async () => {
    try {
      setLoading(true);
      const [s, st] = await Promise.all([api.getSettings(), api.getStatus()]);
      setSettings(s);
      setStatus(st);
      if (s) {
        setPort(s.port || 7410);
        setHost(s.host || '127.0.0.1');
        setMetrics(s.metrics ?? true);
        setExposeTailscale(s.expose_tailscale !== false);
        setExposeCloudflared(s.expose_cloudflared !== false);
        setSessionTtl(s.session_ttl_ms || 86400000);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadSettings();
  }, []);

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.saveSettings({
        port: Number(port),
        host,
        metrics,
        expose_tailscale: exposeTailscale,
        expose_cloudflared: exposeCloudflared,
        session_ttl_ms: Number(sessionTtl),
      });
      showToast('Settings saved successfully (port/host apply on restart)', 'success');
      loadSettings();
    } catch (err: any) {
      showToast(err.message || 'Failed to save settings', 'error');
    }
  };

  const handleExport = async () => {
    try {
      const bundle = await api.exportConfig();
      const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ocproxy-config-backup-${Date.now()}.json`;
      a.click();
      showToast('Configuration bundle exported successfully', 'success');
    } catch (err: any) {
      showToast(err.message || 'Export failed', 'error');
    }
  };

  const handleImport = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const parsed = JSON.parse(importText);
      await api.importConfig(parsed.config || parsed);
      showToast('Configuration bundle imported successfully', 'success');
      setImportText('');
      loadSettings();
    } catch (err: any) {
      showToast('Invalid JSON configuration bundle format', 'error');
    }
  };

  if (loading && !settings) {
    return <div className="py-12 text-center text-sm text-[var(--muted)] font-mono-data">Loading settings...</div>;
  }

  return (
    <div className="space-y-8 max-w-2xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Proxy Daemon Settings & Backup</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Core networking, metrics, session expiration, and configuration bundles.
        </p>
      </div>

      <form
        onSubmit={handleSave}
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
            Session TTL (ms)
          </label>
          <input
            id="Settings-field-2"
            type="number"
            value={sessionTtl}
            onChange={(e) => setSessionTtl(Number(e.target.value))}
            className="w-full font-mono-data"
          />
        </div>

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Collect Prometheus Metrics</span>
            <p className="text-xs text-[var(--muted)]">Expose `/metrics` endpoint on daemon port</p>
          </div>
          <input
            type="checkbox"
            checked={metrics}
            onChange={(e) => setMetrics(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between py-2 border-y border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Dashboard on tailscale</span>
            <p className="text-xs text-[var(--muted)]">Allow the dashboard and its API on the tailnet</p>
          </div>
          <input
            type="checkbox"
            checked={exposeTailscale}
            onChange={(e) => setExposeTailscale(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Dashboard on cloudflared</span>
            <p className="text-xs text-[var(--muted)]">Allow the dashboard and its API through the tunnel</p>
          </div>
          <input
            type="checkbox"
            checked={exposeCloudflared}
            onChange={(e) => setExposeCloudflared(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" className="btn-primary">
            Save Settings
          </button>
        </div>
      </form>

      {/* Config Export / Import Card */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4 shadow-xs">
        <div className="flex items-center justify-between pb-4 border-b border-[var(--rule)]">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Configuration Backup & Restore</h2>
            <p className="text-xs text-[var(--muted)]">Export or import your ocproxy state bundle</p>
          </div>
          <button type="button" onClick={handleExport} className="btn-secondary text-xs">
            Export Config JSON
          </button>
        </div>

        <form onSubmit={handleImport} className="space-y-3">
          <label htmlFor="Settings-field-3" className="block text-[12px] font-medium text-[var(--muted)]">
            Import Configuration Bundle
          </label>
          <textarea
            id="Settings-field-3"
            rows={4}
            placeholder="Paste exported JSON config bundle here..."
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            className="w-full font-mono-data text-xs resize-none"
          />
          <div className="flex justify-end">
            <button type="submit" className="btn-secondary text-xs">
              Import & Validate
            </button>
          </div>
        </form>
      </div>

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
    </div>
  );
}
