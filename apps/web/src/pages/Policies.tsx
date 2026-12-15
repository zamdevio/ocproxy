import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

export function PoliciesView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [action, setAction] = useState<'allow' | 'deny' | 'limit'>('allow');
  const [clientGlob, setClientGlob] = useState('*');
  const [modelGlob, setModelGlob] = useState('*');
  const [rpm, setRpm] = useState('60');
  const [maxOutput, setMaxOutput] = useState('4096');

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  const loadPolicies = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getPolicies();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load policies', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPolicies(false);
  }, []);

  usePageRefresh(() => loadPolicies(true), 'policies');

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await api.savePolicy({
        action,
        match: {
          client: clientGlob.trim() || undefined,
          model: modelGlob.trim() || undefined,
        },
        limit:
          action === 'limit'
            ? {
                rpm: Number.parseInt(rpm) || 60,
                max_output_tokens: Number.parseInt(maxOutput) || 4096,
              }
            : undefined,
      });
      setCreateOpen(false);
      setClientGlob('*');
      setModelGlob('*');
      loadPolicies();
      showToast('Policy rule added', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to add policy', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deletePolicy(id);
      loadPolicies();
      showToast('Policy rule removed', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove policy', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading policies" />;
  }

  const rules = data?.rules || [];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Routing Policies</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Ordered evaluation rules (first match wins) governing client requests.
          </p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
          Add Rule
        </button>
      </div>

      <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] flex items-center justify-between">
        <span>
          Order matters: ocproxy evaluates rules sequentially from top to bottom. The first matching rule determines
          whether the request is allowed, rate-limited, or denied.
        </span>
        <span className="font-mono-data shrink-0 ml-4">{rules.length} active rules</span>
      </div>

      {rules.length === 0 ? (
        <EmptyState
          title="No policy rules configured"
          description="Add routing policies to enforce rate limits, allowlists, or blocklists."
          actionText="Add Rule"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">ID</th>
                <th className="py-3 px-3 font-semibold">Action</th>
                <th className="py-3 px-3 font-semibold">Client Match</th>
                <th className="py-3 px-3 font-semibold">Model Match</th>
                <th className="py-3 px-3 font-semibold">Limits</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {rules.map((r: any) => (
                <tr key={r.id} className="hover:bg-[var(--surface-2)] transition-colors">
                  <td className="py-3 px-3 font-semibold text-[var(--ink)]">{r.id}</td>
                  <td className="py-3 px-3">
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
                        r.action === 'allow'
                          ? 'bg-[var(--live)]/10 text-[var(--live)]'
                          : r.action === 'limit'
                            ? 'bg-[var(--warn)]/10 text-[var(--warn)]'
                            : 'bg-[var(--danger)]/10 text-[var(--danger)]'
                      }`}
                    >
                      {r.action}
                    </span>
                  </td>
                  <td className="py-3 px-3 text-[var(--muted)]">{r.match?.client || '*'}</td>
                  <td className="py-3 px-3 text-[var(--muted)]">{r.match?.model || '*'}</td>
                  <td className="py-3 px-3 text-[var(--muted)]">
                    {r.limit ? `${r.limit.rpm} rpm · ${r.limit.max_output_tokens} tokens` : '—'}
                  </td>
                  <td className="py-3 px-3 text-right">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(r.id)}
                      className="btn-danger text-[11px] py-1 px-2"
                    >
                      Remove
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Policy Modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Routing Policy Rule">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Policies-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Action
            </label>
            <select
              id="Policies-field-0"
              value={action}
              onChange={(e: any) => setAction(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="allow">Allow</option>
              <option value="limit">Limit (Rate / Tokens)</option>
              <option value="deny">Deny</option>
            </select>
          </div>
          <div>
            <label htmlFor="Policies-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Client Match (glob)
            </label>
            <input
              id="Policies-field-1"
              type="text"
              value={clientGlob}
              onChange={(e) => setClientGlob(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Model Match (glob)
            </label>
            <input
              id="Policies-field-2"
              type="text"
              value={modelGlob}
              onChange={(e) => setModelGlob(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          {action === 'limit' && (
            <>
              <div>
                <label htmlFor="Policies-field-3" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Max Requests Per Minute (RPM)
                </label>
                <input
                  id="Policies-field-3"
                  type="number"
                  value={rpm}
                  onChange={(e) => setRpm(e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
              <div>
                <label htmlFor="Policies-field-4" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Max Output Tokens
                </label>
                <input
                  id="Policies-field-4"
                  type="number"
                  value={maxOutput}
                  onChange={(e) => setMaxOutput(e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
            </>
          )}
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Add Rule
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Remove Policy Rule"
        message={`Are you sure you want to remove rule "${deleteTarget}"?`}
        confirmText="Remove Rule"
        isDanger
      />
    </div>
  );
}
