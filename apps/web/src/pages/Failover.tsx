import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

interface FailoverViewData {
  enabled: boolean;
  max_retries: number;
}

export function FailoverView() {
  const [data, setData] = useState<FailoverViewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [maxRetries, setMaxRetries] = useState(3);
  const [dirty, setDirty] = useState(false);
  const { showToast } = useToast();

  const loadFailover = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getFailover();
      setData(res);
      if (res && !(soft && dirty)) {
        setEnabled(res.enabled ?? true);
        setMaxRetries(res.max_retries ?? 3);
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load failover configuration', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadFailover(false);
  }, []);

  usePageRefresh(() => loadFailover(true), 'failover');

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.saveFailover({
        enabled,
        max_retries: Number(maxRetries),
      });
      setData(res?.failover ?? { enabled, max_retries: Number(maxRetries) });
      setDirty(false);
      showToast('Failover configuration saved successfully', 'success');
      void loadFailover(true);
    } catch (err: any) {
      showToast(err.message || 'Failed to save failover configuration', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading failover configuration" />;
  }

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Failover</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Automatic retries across a client&apos;s same-type providers on 429, 5xx, timeouts, and network errors.
        </p>
      </div>

      <form
        onSubmit={handleSave}
        onInput={() => setDirty(true)}
        className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4"
      >
        <h2 className="text-sm font-semibold text-[var(--ink)]">Failover Parameters</h2>
        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Enable Automatic Failover</span>
            <p className="text-xs text-[var(--muted)]">
              Route requests to secondary providers on timeout or rate limit
            </p>
          </div>
          <input
            type="checkbox"
            checked={enabled}
            onChange={(e) => setEnabled(e.target.checked)}
            className="w-4 h-4 accent-[var(--accent)] cursor-pointer"
          />
        </div>

        <div>
          <label htmlFor="Failover-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
            Max Retries per Request
          </label>
          <input
            id="Failover-field-0"
            type="number"
            min={1}
            max={20}
            value={maxRetries}
            onChange={(e) => setMaxRetries(Number(e.target.value))}
            className="w-full font-mono-data"
          />
          <p className="text-xs text-[var(--muted)] mt-1">1–20 retries, stored in `config.json` under `failover`.</p>
        </div>

        <div className="flex justify-end pt-2">
          <button type="submit" className="btn-primary">
            Save Failover Rules
          </button>
        </div>
      </form>
    </div>
  );
}
