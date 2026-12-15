import { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

interface SessionRow {
  id: string;
  created: number;
  seen: number;
  requests: number;
  label: string;
  current: boolean;
}

function when(value: number): string {
  if (!value) return '—';
  return new Date(value).toLocaleString();
}

export function SessionsView() {
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [max, setMax] = useState(5);
  const [presets, setPresets] = useState<number[]>([3, 5, 10, 20]);
  const [custom, setCustom] = useState('5');
  const [loading, setLoading] = useState(true);
  const [revokeId, setRevokeId] = useState<string | null>(null);
  const [revokeOthers, setRevokeOthers] = useState(false);
  const { showToast } = useToast();

  const load = async () => {
    try {
      const res = await api.getSessions();
      setRows(res.sessions ?? []);
      setMax(res.max ?? 5);
      setCustom(String(res.max ?? 5));
      setPresets(res.presets ?? [3, 5, 10, 20]);
    } catch (err: any) {
      showToast(err.message || 'Failed to load sessions', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  usePageRefresh(() => load(), 'sessions');

  const saveMax = async (value: number) => {
    try {
      await api.setSessionMax(value);
      showToast(`Active session limit set to ${value}`, 'success');
      await load();
    } catch (err: any) {
      showToast(err.message || 'Could not update the session limit', 'error');
    }
  };

  if (loading && rows.length === 0) return <LoadingBlock label="Loading sessions" />;

  return (
    <div className="space-y-6 max-w-4xl">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Sessions</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          Active dashboard sessions. The oldest idle sessions are revoked when the limit is exceeded.
        </p>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 space-y-3">
        <div className="text-sm font-semibold">Maximum active sessions</div>
        <div className="flex flex-wrap gap-2">
          {presets.map((preset) => (
            <button
              key={preset}
              type="button"
              className={preset === max ? 'btn-primary text-xs' : 'btn-secondary text-xs'}
              onClick={() => void saveMax(preset)}
            >
              {preset}
            </button>
          ))}
        </div>
        <form
          className="flex gap-2 max-w-xs"
          onSubmit={(e) => {
            e.preventDefault();
            void saveMax(Number(custom));
          }}
        >
          <input
            type="number"
            min={1}
            max={50}
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
            className="w-full font-mono-data"
            aria-label="Custom session limit"
          />
          <button type="submit" className="btn-secondary text-xs">
            Set
          </button>
        </form>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="p-3 border-b border-[var(--rule)] flex items-center justify-between">
          <span className="text-xs font-semibold text-[var(--muted)]">
            {rows.length} active · limit {max}
          </span>
          <button type="button" className="btn-secondary text-[11px] py-1 px-2" onClick={() => setRevokeOthers(true)}>
            Revoke others
          </button>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] font-mono-data text-[var(--muted)] text-[11px] uppercase">
                <th className="py-2.5 px-3">Session</th>
                <th className="py-2.5 px-3">Last seen</th>
                <th className="py-2.5 px-3">Created</th>
                <th className="py-2.5 px-3 text-right">Requests</th>
                <th className="py-2.5 px-3" />
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)]">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="py-3 px-3">
                    <div className="font-mono-data">{row.id}</div>
                    <div className="text-[var(--muted)] truncate max-w-xs">{row.label}</div>
                    {row.current ? <div className="text-[var(--live)]">This session</div> : null}
                  </td>
                  <td className="py-3 px-3 font-mono-data">{when(row.seen)}</td>
                  <td className="py-3 px-3 font-mono-data">{when(row.created)}</td>
                  <td className="py-3 px-3 text-right font-mono-data">{row.requests}</td>
                  <td className="py-3 px-3 text-right">
                    <button
                      type="button"
                      className="btn-danger text-[11px] py-1 px-2"
                      disabled={row.current}
                      onClick={() => setRevokeId(row.id)}
                    >
                      Revoke
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ConfirmDialog
        isOpen={Boolean(revokeId)}
        onClose={() => setRevokeId(null)}
        onConfirm={() => {
          const id = revokeId;
          if (!id) return;
          void api.revokeSession(id).then(() => load());
        }}
        title="Revoke session"
        message="That browser will need to sign in again."
        confirmText="Revoke"
        isDanger
      />
      <ConfirmDialog
        isOpen={revokeOthers}
        onClose={() => setRevokeOthers(false)}
        onConfirm={() => {
          void api.revokeOtherSessions().then(() => load());
        }}
        title="Revoke other sessions"
        message="Every other signed-in browser will need to sign in again. This session stays active."
        confirmText="Revoke others"
        isDanger
      />
    </div>
  );
}
