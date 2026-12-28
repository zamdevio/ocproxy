import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

export function FailoverView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [enabled, setEnabled] = useState(true);
  const [maxRetries, setMaxRetries] = useState(3);
  const { showToast } = useToast();

  const loadFailover = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getFailover();
      setData(res);
      if (res) {
        setEnabled(res.enabled ?? true);
        setMaxRetries(res.max_retries || 3);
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
      await api.saveFailover({
        enabled,
        max_retries: Number(maxRetries),
      });
      showToast('Failover configuration saved successfully', 'success');
      loadFailover();
    } catch (err: any) {
      showToast(err.message || 'Failed to save failover configuration', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading failover telemetry" />;
  }

  const chain = data?.fallback_chain || [];
  const breakers = data?.circuit_breakers || [];

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Failover & Circuit Breakers</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Configure automated upstream fallback routing and monitor circuit breaker states.
        </p>
      </div>

      {/* Circuit Breakers Status Grid */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] font-mono-data">
          Circuit Breakers
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {breakers.map((cb: any) => (
            <div
              key={cb.name}
              className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 flex items-center justify-between shadow-xs"
            >
              <div>
                <div className="font-semibold text-sm text-[var(--ink)] capitalize">{cb.name}</div>
                <div className="text-[11px] font-mono-data text-[var(--muted)] mt-0.5">
                  Consecutive Failures: {cb.failures}
                </div>
              </div>
              <span
                className={`text-xs font-mono-data px-2.5 py-1 rounded font-semibold ${
                  cb.state === 'CLOSED'
                    ? 'bg-[var(--live)]/10 text-[var(--live)]'
                    : cb.state === 'HALF_OPEN'
                      ? 'bg-[var(--warn)]/10 text-[var(--warn)]'
                      : 'bg-[var(--danger)]/10 text-[var(--danger)]'
                }`}
              >
                {cb.state}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* Fallback Chain Table */}
      <div className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] font-mono-data">
          Fallback Chain Rules
        </h2>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] bg-[var(--surface-2)] font-mono-data text-[var(--muted)] text-[11px] uppercase">
                <th className="py-3 px-4 font-semibold">Primary Upstream</th>
                <th className="py-3 px-4 font-semibold">Fallback Target</th>
                <th className="py-3 px-4 font-semibold">Condition</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {chain.map((c: any, idx: number) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: positional key is intentional here
                <tr key={idx} className="hover:bg-[var(--hover-fill)] transition-colors">
                  <td className="py-3 px-4 font-semibold text-[var(--ink)]">{c.upstream}</td>
                  <td className="py-3 px-4 text-[var(--accent)] font-semibold">{c.fallback}</td>
                  <td className="py-3 px-4 text-[var(--muted)]">{c.condition}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Settings Form */}
      <form onSubmit={handleSave} className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 space-y-4">
        <h2 className="text-sm font-semibold text-[var(--ink)]">Failover Parameters</h2>
        <div className="flex items-center justify-between py-2 border-b border-[var(--rule)]">
          <div>
            <span className="font-semibold text-xs">Enable Automatic Failover</span>
            <p className="text-xs text-[var(--muted)]">
              Route requests to secondary upstreams on timeout or rate limit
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
            value={maxRetries}
            onChange={(e) => setMaxRetries(Number(e.target.value))}
            className="w-full font-mono-data"
          />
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
