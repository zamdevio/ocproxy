import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { useToast } from '../components/Toasts';

export function NodesView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [cap, setCap] = useState('100000');

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  const loadNodes = async () => {
    try {
      setLoading(true);
      const res = await api.getNodes();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load nodes', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadNodes();
  }, []);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    try {
      await api.createNode({
        name: name.trim(),
        url: url.trim(),
        cap: Number.parseInt(cap) || 100000,
      });
      setCreateOpen(false);
      setName('');
      setUrl('');
      setCap('100000');
      loadNodes();
      showToast('Proxy node added', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to add node', 'error');
    }
  };

  const handleDelete = async (nodeName: string) => {
    try {
      await api.deleteNode(nodeName);
      loadNodes();
      showToast(`Node ${nodeName} removed`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove node', 'error');
    }
  };

  if (loading && !data) {
    return <div className="py-12 text-center text-sm text-[var(--muted)] font-mono-data">Loading nodes...</div>;
  }

  const nodes = data?.nodes || [];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Proxy Nodes</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Distributed proxy nodes, soft caps, and daily quota meters.
          </p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
          Add Node
        </button>
      </div>

      {nodes.length === 0 ? (
        <EmptyState
          title="No proxy nodes configured"
          description="Add distributed proxy nodes to scale request routing across regions."
          actionText="Add Node"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">Node Name</th>
                <th className="py-3 px-3 font-semibold">URL</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-3 font-semibold">Usage Meter (Today / Soft Cap)</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {nodes.map((n: any) => {
                const pct = Math.min(100, Math.round((n.usedToday / n.softCap) * 100));
                return (
                  <tr key={n.name} className="hover:bg-[var(--surface-2)] transition-colors">
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">{n.name}</td>
                    <td className="py-3 px-3 text-[var(--muted)] truncate max-w-xs" title={n.url}>
                      {n.url}
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-2">
                        <span className="relative flex h-2.5 w-2.5 items-center justify-center">
                          {n.enabled ? (
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--live)]" />
                          ) : (
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 border border-[var(--muted)]" />
                          )}
                        </span>
                        <span className={n.enabled ? 'text-[var(--live)]' : 'text-[var(--muted)]'}>
                          {n.enabled ? 'Active' : 'Disabled'}
                        </span>
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <div className="space-y-1 w-48">
                        <div className="flex justify-between text-[11px] tabular-nums">
                          <span>{n.usedToday.toLocaleString()}</span>
                          <span className="text-[var(--muted)]">
                            / {n.softCap.toLocaleString()} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-[var(--surface-2)] border border-[var(--rule)] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pct > 85 ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(n.name)}
                        className="btn-danger text-[11px] py-1 px-2"
                      >
                        Remove
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Add Node Modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Proxy Node">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Nodes-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Node Name
            </label>
            <input
              id="Nodes-field-0"
              type="text"
              required
              placeholder="e.g. node-ap-south"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Nodes-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Node URL
            </label>
            <input
              id="Nodes-field-1"
              type="text"
              required
              placeholder="https://proxy-ap1.ocproxy.dev"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Nodes-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Daily Soft Cap (tokens)
            </label>
            <input
              id="Nodes-field-2"
              type="number"
              value={cap}
              onChange={(e) => setCap(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Add Node
            </button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Remove Proxy Node"
        message={`Are you sure you want to remove node "${deleteTarget}"?`}
        confirmText="Remove Node"
        isDanger
      />
    </div>
  );
}
