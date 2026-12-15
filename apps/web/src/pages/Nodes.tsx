import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { PolicyChip } from '../components/PolicyChip';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

const DEFAULT_SOFT_CAP = '150';

type NodeRow = {
  name: string;
  url: string;
  label?: string;
  enabled: boolean;
  usedToday: number;
  softCap: number;
  has_token?: boolean;
  cooldownUntil?: number;
  lastProbe?: { at: number; ok: boolean; detail: string };
  lastError?: string;
  fingerprint?: { os?: string; arch?: string; hostname?: string; user?: string };
};

type EditDraft = {
  name: string;
  url: string;
  label: string;
  cap: string;
  token: string;
  clearToken: boolean;
  enabled: boolean;
};

export function NodesView() {
  const [data, setData] = useState<{ nodes?: NodeRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [token, setToken] = useState('');
  const [cap, setCap] = useState(DEFAULT_SOFT_CAP);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  const loadNodes = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getNodes();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load nodes', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadNodes(false);
  }, []);

  usePageRefresh(() => loadNodes(true), 'nodes');

  const mutate = async (action: () => Promise<unknown>, success: string) => {
    try {
      setBusy(true);
      await action();
      showToast(success, 'success');
      await loadNodes(true);
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
    } finally {
      setBusy(false);
    }
  };

  const resetCreateForm = () => {
    setName('');
    setUrl('');
    setLabel('');
    setToken('');
    setCap(DEFAULT_SOFT_CAP);
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !url.trim()) return;
    try {
      setBusy(true);
      await api.createNode({
        name: name.trim(),
        url: url.trim(),
        label: label.trim() || undefined,
        token: token.trim() || undefined,
        cap: Number.parseInt(cap, 10) || 150,
      });
      setCreateOpen(false);
      resetCreateForm();
      await loadNodes(true);
      showToast('Proxy node added', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to add node', 'error');
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (node: NodeRow) => {
    setEditDraft({
      name: node.name,
      url: node.url,
      label: node.label ?? '',
      cap: String(node.softCap ?? 150),
      token: '',
      clearToken: false,
      enabled: node.enabled,
    });
  };

  const handleEdit = async (e: FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;
    const patch: {
      url?: string;
      label?: string | null;
      cap?: number;
      token?: string | null;
      enabled?: boolean;
    } = {
      url: editDraft.url.trim(),
      label: editDraft.label.trim() ? editDraft.label.trim() : null,
      cap: Number.parseInt(editDraft.cap, 10) || 150,
      enabled: editDraft.enabled,
    };
    if (editDraft.clearToken) patch.token = null;
    else if (editDraft.token.trim()) patch.token = editDraft.token.trim();
    try {
      setBusy(true);
      await api.updateNode(editDraft.name, patch);
      setEditDraft(null);
      await loadNodes(true);
      showToast(`Node ${editDraft.name} updated`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update node', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (nodeName: string) => {
    try {
      await api.deleteNode(nodeName);
      await loadNodes(true);
      showToast(`Node ${nodeName} removed`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove node', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading nodes" />;
  }

  const nodes = data?.nodes || [];
  const now = Date.now();

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)] gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Proxy Nodes</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Distributed proxy nodes, soft caps (default 150), and daily quota meters. Same edit/ops model as `ocproxy
            nodes set` / probe / enable.
          </p>
        </div>
        <div className="flex gap-2 flex-wrap">
          {nodes.length > 0 ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void mutate(() => api.probeNode(), 'Probed all nodes')}
                className="btn-secondary text-xs"
              >
                Probe all
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void mutate(() => api.wakeNode(), 'Woke all nodes')}
                className="btn-secondary text-xs"
              >
                Wake all
              </button>
            </>
          ) : null}
          <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
            Add Node
          </button>
        </div>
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
                <th className="py-3 px-3 font-semibold">Node</th>
                <th className="py-3 px-3 font-semibold">Host</th>
                <th className="py-3 px-3 font-semibold">URL</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-3 font-semibold">Token</th>
                <th className="py-3 px-3 font-semibold">Usage Meter (Today / Soft Cap)</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {nodes.map((n) => {
                const softCap = Math.max(1, Number(n.softCap) || 150);
                const used = Number(n.usedToday) || 0;
                const pct = Math.min(100, Math.round((used / softCap) * 100));
                const cooling = typeof n.cooldownUntil === 'number' && n.cooldownUntil > now;
                return (
                  <tr key={n.name} className="hover:bg-[var(--surface-2)] transition-colors">
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[var(--ink)]">{n.name}</div>
                      {n.label ? <div className="text-[11px] text-[var(--muted)] mt-0.5">{n.label}</div> : null}
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">
                      {n.fingerprint ? (
                        <div className="space-y-0.5">
                          <div className="text-[var(--ink)]">{n.fingerprint.hostname || '—'}</div>
                          <div className="text-[10px]">
                            {[n.fingerprint.os, n.fingerprint.arch].filter(Boolean).join('/') || '—'}
                            {n.fingerprint.user ? ` · ${n.fingerprint.user}` : ''}
                          </div>
                        </div>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)] truncate max-w-xs" title={n.url}>
                      {n.url}
                    </td>
                    <td className="py-3 px-3">
                      <span className="inline-flex items-center gap-2">
                        <span className="relative flex h-2.5 w-2.5 items-center justify-center">
                          {n.enabled && !cooling ? (
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--live)]" />
                          ) : (
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 border border-[var(--muted)]" />
                          )}
                        </span>
                        <span
                          className={
                            !n.enabled ? 'text-[var(--muted)]' : cooling ? 'text-[var(--warn)]' : 'text-[var(--live)]'
                          }
                        >
                          {!n.enabled ? 'Disabled' : cooling ? 'Cooling' : 'Active'}
                        </span>
                      </span>
                      {n.lastProbe?.detail ? (
                        <div
                          className="text-[10px] text-[var(--muted)] mt-1 truncate max-w-[10rem]"
                          title={n.lastProbe.detail}
                        >
                          {n.lastProbe.ok ? 'ok' : 'fail'}: {n.lastProbe.detail}
                        </div>
                      ) : null}
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">{n.has_token ? 'set' : '—'}</td>
                    <td className="py-3 px-3">
                      <div className="space-y-1.5 w-48">
                        <div className="flex justify-between text-[11px] tabular-nums">
                          <span>{used.toLocaleString()}</span>
                          <span className="text-[var(--muted)]">
                            / {softCap.toLocaleString()} ({pct}%)
                          </span>
                        </div>
                        <div className="w-full h-1.5 bg-[var(--surface-2)] border border-[var(--rule)] rounded-full overflow-hidden">
                          <div
                            className={`h-full rounded-full ${pct > 85 ? 'bg-[var(--danger)]' : 'bg-[var(--accent)]'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                        <PolicyChip type="nodes" name={n.name} summary={`cap ${softCap}`} />
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right">
                      <div className="inline-flex flex-wrap justify-end gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => openEdit(n)}
                          className="btn-secondary text-[11px] py-1 px-2"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            void mutate(
                              () => (n.enabled ? api.disableNode(n.name) : api.enableNode(n.name)),
                              n.enabled ? `Disabled ${n.name}` : `Enabled ${n.name}`,
                            )
                          }
                          className="btn-ghost text-[11px] py-1 px-2"
                        >
                          {n.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mutate(() => api.probeNode(n.name), `Probed ${n.name}`)}
                          className="btn-ghost text-[11px] py-1 px-2"
                        >
                          Probe
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mutate(() => api.wakeNode(n.name), `Woke ${n.name}`)}
                          className="btn-ghost text-[11px] py-1 px-2"
                        >
                          Wake
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setRotateTarget(n.name)}
                          className="btn-ghost text-[11px] py-1 px-2"
                        >
                          Rotate
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleteTarget(n.name)}
                          className="btn-danger text-[11px] py-1 px-2"
                        >
                          Remove
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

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
            <label htmlFor="Nodes-field-label" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Label (optional)
            </label>
            <input
              id="Nodes-field-label"
              type="text"
              placeholder="short display label"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Nodes-field-token" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Node token (optional, write-only)
            </label>
            <input
              id="Nodes-field-token"
              type="password"
              autoComplete="off"
              placeholder="upstream capability token"
              value={token}
              onChange={(e) => setToken(e.target.value)}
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
              min={1}
              value={cap}
              onChange={(e) => setCap(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              Add Node
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        isOpen={Boolean(editDraft)}
        onClose={() => setEditDraft(null)}
        title={editDraft ? `Edit ${editDraft.name}` : 'Edit Node'}
      >
        {editDraft ? (
          <form onSubmit={handleEdit} className="space-y-4">
            <div>
              <label htmlFor="Nodes-edit-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Node URL
              </label>
              <input
                id="Nodes-edit-url"
                type="text"
                required
                value={editDraft.url}
                onChange={(e) => setEditDraft({ ...editDraft, url: e.target.value })}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="Nodes-edit-label" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Label
              </label>
              <input
                id="Nodes-edit-label"
                type="text"
                value={editDraft.label}
                onChange={(e) => setEditDraft({ ...editDraft, label: e.target.value })}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="Nodes-edit-cap" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Daily Soft Cap (tokens)
              </label>
              <input
                id="Nodes-edit-cap"
                type="number"
                min={1}
                value={editDraft.cap}
                onChange={(e) => setEditDraft({ ...editDraft, cap: e.target.value })}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="Nodes-edit-token" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Replace token (leave blank to keep)
              </label>
              <input
                id="Nodes-edit-token"
                type="password"
                autoComplete="off"
                disabled={editDraft.clearToken}
                value={editDraft.token}
                onChange={(e) => setEditDraft({ ...editDraft, token: e.target.value })}
                className="w-full font-mono-data"
              />
              <label className="mt-2 flex items-center gap-2 text-[12px] text-[var(--muted)]">
                <input
                  type="checkbox"
                  checked={editDraft.clearToken}
                  onChange={(e) =>
                    setEditDraft({
                      ...editDraft,
                      clearToken: e.target.checked,
                      token: e.target.checked ? '' : editDraft.token,
                    })
                  }
                />
                Clear stored token
              </label>
            </div>
            <label className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
              <input
                type="checkbox"
                checked={editDraft.enabled}
                onChange={(e) => setEditDraft({ ...editDraft, enabled: e.target.checked })}
              />
              Enabled
            </label>
            <div className="flex justify-end gap-3 pt-4">
              <button type="button" onClick={() => setEditDraft(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={busy}>
                Save changes
              </button>
            </div>
          </form>
        ) : null}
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
      <ConfirmDialog
        isOpen={Boolean(rotateTarget)}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => {
          if (rotateTarget) {
            void mutate(() => api.rotateNode(rotateTarget), `Rotated counters for ${rotateTarget}`);
          }
        }}
        title="Rotate node counters"
        message={`Reset today's usage and clear cooldown for "${rotateTarget}"?`}
        confirmText="Rotate"
      />
    </div>
  );
}
