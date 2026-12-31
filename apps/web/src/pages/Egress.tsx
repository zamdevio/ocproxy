import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { RowMenu } from '../components/RowMenu';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

interface ProbeRow {
  name: string;
  reachable: boolean;
  status: number | null;
  latency_ms: number;
  error?: string;
}

/** Scheme tag for a destination: https, socks5, … with a neutral fallback. */
function schemeOf(url: string): string {
  const match = url.match(/^([a-z][a-z0-9+.-]*):\/\//i);
  return (match?.[1] ?? 'url').toLowerCase();
}

export function EgressView() {
  const [list, setList] = useState<string[]>([]);
  const [mode, setMode] = useState<'allowlist' | 'direct'>('direct');
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [removeTarget, setRemoveTarget] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [editFrom, setEditFrom] = useState<string | null>(null);
  const [editTo, setEditTo] = useState('');
  const [lastProbe, setLastProbe] = useState<ProbeRow[] | null>(null);
  const probeByName = new Map((lastProbe ?? []).map((row) => [row.name, row]));
  const { showToast } = useToast();

  const load = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getEgress();
      setList(res?.egress ?? []);
      setMode(res?.mode === 'allowlist' ? 'allowlist' : 'direct');
    } catch (err: any) {
      showToast(err.message || 'Failed to load egress allowlist', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  usePageRefresh(() => load(true), 'egress');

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

  const runProbe = async (url?: string) => {
    try {
      setBusy(true);
      const res = await api.probeEgress(url);
      setLastProbe(res?.probes ?? []);
      const failed = (res?.probes ?? []).filter((p: { reachable?: boolean }) => !p.reachable);
      if (failed.length) {
        showToast(`${failed.length} egress target(s) unreachable`, 'error');
      } else {
        showToast(url ? `Probed ${url}` : 'Probed egress targets', 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Probe failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const saveEdit = async () => {
    if (!editFrom || !editTo.trim()) return;
    const to = editTo.trim();
    try {
      setBusy(true);
      await api.replaceEgress(editFrom, to);
      showToast(`Updated ${editFrom}`, 'success');
      setEditFrom(null);
      setEditTo('');
      await load();
    } catch (err: any) {
      showToast(err.message || 'Failed to update egress URL', 'error');
    } finally {
      setBusy(false);
    }
  };

  const SCHEME_TONE: Record<string, string> = {
    https: 'text-[var(--live)] border-[var(--live)]/30 bg-[var(--live)]/10',
    http: 'text-[var(--warn)] border-[var(--warn)]/30 bg-[var(--warn)]/10',
    socks5: 'text-[var(--accent)] border-[var(--accent)]/30 bg-[var(--accent)]/10',
    socks4: 'text-[var(--accent)] border-[var(--accent)]/30 bg-[var(--accent)]/10',
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <PageHeader
        title="Egress Endpoints"
        description="Outbound destinations upstream requests may leave through. Empty list = direct egress."
        actions={
          <button type="button" disabled={busy} onClick={() => void runProbe()} className="btn-secondary text-xs">
            Probe {mode === 'direct' ? 'direct' : 'all'}
          </button>
        }
      />

      {/* Mode banner */}
      <div
        className={`flex items-center gap-3 rounded-lg border p-4 ${
          mode === 'direct'
            ? 'border-[var(--rule)] bg-[var(--surface)]'
            : 'border-[var(--accent)]/40 bg-[var(--accent)]/5'
        }`}
      >
        <span
          className={`relative inline-flex rounded-full h-2.5 w-2.5 shrink-0 ${
            mode === 'direct' ? 'bg-[var(--live)]' : 'bg-[var(--accent)]'
          }`}
        />
        <div className="min-w-0 flex-1">
          <div className="text-[13px] font-semibold">
            {mode === 'direct'
              ? 'Direct egress — no allowlist'
              : `Allowlist enforced — ${list.length} destination${list.length === 1 ? '' : 's'}`}
          </div>
          <div className="text-[11px] text-[var(--muted)]">
            {mode === 'direct'
              ? 'Requests to providers leave from this machine with no destination restriction.'
              : 'Only the listed destinations accept outbound provider traffic; everything else is refused.'}
          </div>
        </div>
        {list.length > 0 ? (
          <button
            type="button"
            onClick={() => setResetOpen(true)}
            className="btn-secondary text-[11px] py-1 px-2 shrink-0"
            disabled={busy}
          >
            Reset to direct
          </button>
        ) : null}
      </div>

      {/* Add destination */}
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
          placeholder="https://api.example.com or socks5://127.0.0.1:1080"
          aria-label="Add egress destination"
          className="flex-1 font-mono-data"
        />
        <button type="submit" className="btn-primary" disabled={busy || !draft.trim()}>
          Add
        </button>
      </form>

      {loading && list.length === 0 ? (
        <LoadingBlock label="Loading egress allowlist" />
      ) : list.length === 0 ? (
        <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
          No allowlist entries — all upstream requests leave{' '}
          <span className="font-mono-data text-[var(--ink)]">direct</span>. Add a URL above to restrict egress to
          specific destinations.
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2">
          {list.map((eurl) => {
            const probe = probeByName.get(eurl);
            const scheme = schemeOf(eurl);
            return (
              <div
                key={eurl}
                className="group bg-[var(--surface)] border border-[var(--rule)] hover:border-[var(--accent)]/60 rounded-lg p-3 flex flex-col gap-2 transition-colors"
              >
                <div className="flex items-start justify-between gap-2">
                  <span
                    className={`font-mono-data text-[10px] uppercase px-1.5 py-0.5 rounded border ${
                      SCHEME_TONE[scheme] ?? 'text-[var(--muted)] border-[var(--rule)] bg-[var(--surface-2)]'
                    }`}
                  >
                    {scheme}
                  </span>
                  <RowMenu
                    label={`Actions for ${eurl}`}
                    items={[
                      { label: 'Probe', onSelect: () => void runProbe(eurl) },
                      {
                        label: 'Edit',
                        onSelect: () => {
                          setEditFrom(eurl);
                          setEditTo(eurl);
                        },
                      },
                      { label: 'Remove', danger: true, onSelect: () => setRemoveTarget(eurl) },
                    ]}
                  />
                </div>
                <div className="text-xs font-mono-data text-[var(--ink)] break-all">{eurl}</div>
                <div className="text-[10px] text-[var(--muted)] min-h-[1rem]">
                  {probe ? (
                    <span className="inline-flex items-center gap-2">
                      <StatusChip tone={probe.reachable ? 'live' : 'danger'}>
                        {probe.reachable ? 'reachable' : 'failed'}
                      </StatusChip>
                      {probe.status === null ? (probe.error ?? '—') : `HTTP ${probe.status}`} · {probe.latency_ms}ms
                    </span>
                  ) : (
                    'not probed yet'
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lastProbe && lastProbe.length > 0 ? (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
          <div className="p-3 border-b border-[var(--rule)] bg-[var(--surface-2)] font-mono-data text-xs font-semibold text-[var(--muted)]">
            Last probe results
          </div>
          <div className="divide-y divide-[var(--rule)] font-mono-data text-xs">
            {lastProbe.map((row) => (
              <div key={row.name} className="p-3 flex items-center justify-between gap-3">
                <span className="truncate text-[var(--ink)]">{row.name}</span>
                <span className={row.reachable ? 'text-[var(--live)]' : 'text-[var(--danger)]'}>
                  {row.reachable ? 'reachable' : 'failed'} ·{' '}
                  {row.status === null ? (row.error ?? '-') : `HTTP ${row.status}`} · {row.latency_ms}ms
                </span>
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] leading-relaxed">
        Changes apply to new upstream requests immediately — no restart needed. The same list is editable from the CLI:
        <span className="font-mono-data text-[var(--ink)]"> ocproxy egress add|rm|reset|probe</span>.
      </div>

      <Dialog
        isOpen={Boolean(editFrom)}
        onClose={() => {
          setEditFrom(null);
          setEditTo('');
        }}
        title="Edit egress destination"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void saveEdit();
          }}
          className="space-y-4"
        >
          <div>
            <label htmlFor="Egress-edit-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Destination URL
            </label>
            <input
              id="Egress-edit-url"
              type="text"
              required
              value={editTo}
              onChange={(e) => setEditTo(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                setEditFrom(null);
                setEditTo('');
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy || !editTo.trim()}>
              Save
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => {
          if (removeTarget) void mutate(() => api.removeEgress(removeTarget), `Removed ${removeTarget}`);
        }}
        title="Remove egress endpoint"
        message={`Remove ${removeTarget ?? 'this destination'} from the egress endpoints?`}
        confirmText="Remove"
        isDanger
      />
      <ConfirmDialog
        isOpen={resetOpen}
        onClose={() => setResetOpen(false)}
        onConfirm={() => {
          void mutate(() => api.resetEgress(), 'Egress reset to direct');
        }}
        title="Reset egress"
        message="Clear the allowlist and send upstream requests directly?"
        confirmText="Reset"
        isDanger
      />
    </div>
  );
}
