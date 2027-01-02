import { useEffect, useState } from 'react';
import { api } from '../api';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { ONBOARDING_PRESETS, type OnboardingPreset } from '../lib/onboarding';
import { usePageRefresh } from '../usePageRefresh';

export function OnboardingView() {
  const { showToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<any>(null);
  const [selected, setSelected] = useState<OnboardingPreset['id']>('local');
  const [customExpose, setCustomExpose] = useState(false);
  const [customExposeTailscale, setCustomExposeTailscale] = useState(false);
  const [customExposeCloudflared, setCustomExposeCloudflared] = useState(false);
  const [customRetention, setCustomRetention] = useState('30d');
  const [busy, setBusy] = useState(false);

  const load = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const s = await api.getSettings();
      setSettings(s);
    } catch (err: any) {
      showToast(err.message || 'Failed to load settings', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  usePageRefresh(() => load(true), 'onboard');

  const finish = async (changes: Array<{ key: string; value: unknown }>) => {
    setBusy(true);
    try {
      const settings: Record<string, unknown> = { onboarded: true };
      let usageRetention: string | null = null;
      for (const change of changes) {
        if (change.key.startsWith('ui.')) {
          settings[change.key.slice(3)] = change.value;
        } else if (change.key === 'storage.retention.usage') {
          usageRetention = String(change.value);
        } else {
          await api.setConfigKey(change.key, change.value);
        }
      }
      // Save usage retention while the first-run onboarding allowance is still
      // open (before flipping ui.onboarded to true).
      if (usageRetention !== null) await api.setConfigKey('storage.retention.usage', usageRetention);
      await api.saveSettings(settings);
      showToast('Setup complete', 'success');
      window.location.hash = '#/overview';
    } catch (err: any) {
      showToast(err.message || 'Could not save setup', 'error');
    } finally {
      setBusy(false);
    }
  };

  const applyPreset = (preset: OnboardingPreset) => {
    if (preset.id === 'custom') {
      setSelected('custom');
      return;
    }
    void finish(preset.changes);
  };

  if (loading && !settings) return <LoadingBlock label="Loading setup" />;

  const preset = ONBOARDING_PRESETS.find((item) => item.id === selected);

  return (
    <div className="space-y-8 max-w-3xl">
      <PageHeader
        title="Welcome to ocproxy"
        description="Choose how this dashboard should be reachable. You can change any of this later in Settings."
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {ONBOARDING_PRESETS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={busy}
            onClick={() => applyPreset(item)}
            className={`text-left rounded-lg border p-4 transition-colors ${
              selected === item.id
                ? 'border-[var(--accent)] bg-[var(--accent)]/5'
                : 'border-[var(--rule)] bg-[var(--surface)] hover:border-[var(--rule-strong)]'
            }`}
          >
            <div className="text-sm font-semibold text-[var(--ink)]">{item.label}</div>
            <p className="text-xs text-[var(--muted)] mt-1">{item.blurb}</p>
          </button>
        ))}
      </div>

      {selected === 'custom' ? (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 sm:p-6 space-y-4">
          <h2 className="text-sm font-semibold text-[var(--ink)]">Custom exposure</h2>
          <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
            <span className="text-xs font-semibold">Dashboard on public tunnels</span>
            <Toggle checked={customExpose} onChange={setCustomExpose} label="Dashboard on public tunnels" />
          </div>
          <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
            <span className="text-xs font-semibold">Dashboard on tailscale</span>
            <Toggle
              checked={customExposeTailscale}
              onChange={setCustomExposeTailscale}
              label="Dashboard on tailscale"
            />
          </div>
          <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
            <span className="text-xs font-semibold">Dashboard on cloudflared</span>
            <Toggle
              checked={customExposeCloudflared}
              onChange={setCustomExposeCloudflared}
              label="Dashboard on cloudflared"
            />
          </div>
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="text-[var(--muted)]">Usage retention</span>
            <select
              value={customRetention}
              onChange={(e) => setCustomRetention(e.target.value)}
              className="w-40 font-mono-data cursor-pointer"
            >
              {['never', '7d', '14d', '30d', '90d', '6mo'].map((preset) => (
                <option key={preset} value={preset}>
                  {preset}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => void finish([])}>
              Skip — use defaults
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={busy}
              onClick={() =>
                void finish([
                  { key: 'ui.expose', value: customExpose },
                  { key: 'ui.expose_tailscale', value: customExposeTailscale },
                  { key: 'ui.expose_cloudflared', value: customExposeCloudflared },
                  { key: 'storage.retention.usage', value: customRetention },
                ])
              }
            >
              {busy ? 'Saving…' : 'Apply custom'}
            </button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn-secondary text-xs" disabled={busy} onClick={() => void finish([])}>
            Skip — use defaults
          </button>
        </div>
      )}

      <p className="text-xs text-[var(--muted)]">
        Presets: {ONBOARDING_PRESETS.map((item) => item.label).join(' · ')}. Re-run later from Settings → General.
      </p>
    </div>
  );
}
