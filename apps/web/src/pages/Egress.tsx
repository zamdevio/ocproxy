import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

export function EgressView() {
  const [list, setList] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    try {
      setLoading(true);
      const res = await api.getEgress();
      setList(res?.egress ?? []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load egress allowlist', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const mutate = async (action: () => Promise<unknown>, success: string) => {
    try {
      setBusy(true);
      await action();
      showToast(success, 'success');
      await load();
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const add = () => {
    const url = draft.trim();
    if (!url) return;
    setDraft('');
    return mutate(() => api.addEgress(url), `Added ${url}`);
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Egress Allowlist</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Outbound destinations upstream requests may leave through. Empty list = direct egress.
        </p>
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
        className="flex gap-2"
      >
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="https://api.example.com"
          className="flex-1 font-mono-data"
        />
        <button type="submit" className="btn-primary" disabled={busy || !draft.trim()}>
          Add
        </button>
      </form>

      {loading && list.length === 0 ? (
        <div className="py-8 text-center text-sm text-[var(--muted)] font-mono-data">Loading egress allowlist…</div>
      ) : list.length === 0 ? (
        <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
          No allowlist entries — all upstream requests leave{' '}
          <span className="font-mono-data text-[var(--ink)]">direct</span>. Add a URL above to restrict egress to
          specific destinations.
        </div>
      ) : (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-md overflow-hidden">
          <div className="p-3 border-b border-[var(--rule)] bg-[var(--surface-2)] font-mono-data text-xs font-semibold text-[var(--muted)] flex items-center justify-between">
            <span>Allowed outbound destinations ({list.length})</span>
            <button
              type="button"
              onClick={() => void mutate(() => api.resetEgress(), 'Egress reset to direct')}
              className="btn-ghost text-[11px] py-1 px-2"
              disabled={busy}
            >
              Reset to direct
            </button>
          </div>
          <div className="divide-y divide-[var(--rule)] font-mono-data text-xs">
            {list.map((eurl) => (
              <div key={eurl} className="p-3 text-[var(--ink)] flex items-center justify-between">
                <span className="truncate">{eurl}</span>
                <button
                  type="button"
                  onClick={() => void mutate(() => api.removeEgress(eurl), `Removed ${eurl}`)}
                  className="btn-ghost text-[11px] py-1 px-2 text-[var(--danger)]"
                  disabled={busy}
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
        Changes apply to new upstream requests immediately — no restart needed. The same list is editable from the CLI:
        <span className="font-mono-data text-[var(--ink)]"> ocproxy egress add|rm|reset</span>.
      </div>
    </div>
  );
}
