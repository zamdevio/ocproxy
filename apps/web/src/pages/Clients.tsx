import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { PolicyChip, clientPolicySummary } from '../components/PolicyChip';
import { useToast } from '../components/Toasts';
import { type UpstreamChoice, UpstreamPicker } from '../components/UpstreamPicker';
import { usePageRefresh } from '../usePageRefresh';

function upstreamChoices(payload: any): UpstreamChoice[] {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.upstreams) ? payload.upstreams : [];
  return list
    .map((item: any) => ({
      name: String(item?.name ?? ''),
      type: String(item?.type ?? item?.cfg?.type ?? 'upstream'),
      enabled: item?.enabled !== false && item?.cfg?.enabled !== false,
      builtin: Boolean(item?.builtin),
    }))
    .filter((item: UpstreamChoice) => item.name.length > 0);
}

export function ClientsView() {
  const [config, setConfig] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newUpstreams, setNewUpstreams] = useState<string[]>([]);
  const [upstreamOptions, setUpstreamOptions] = useState<UpstreamChoice[]>([]);
  const [upstreamsLoading, setUpstreamsLoading] = useState(false);
  const [upstreamsError, setUpstreamsError] = useState<string | null>(null);
  const [newExpires, setNewExpires] = useState('');

  const [tokenModalData, setTokenModalData] = useState<{ name: string; token: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [rotateTarget, setRotateTarget] = useState<string | null>(null);

  const { showToast } = useToast();

  const loadConfig = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const c = await api.getConfig();
      setConfig(c);
    } catch (err: any) {
      showToast(err.message || 'Failed to load clients config', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadConfig(false);
  }, []);

  usePageRefresh(() => loadConfig(true), 'clients');

  useEffect(() => {
    if (!createOpen) return;
    let cancelled = false;
    setUpstreamsLoading(true);
    setUpstreamsError(null);
    api
      .getUpstreams()
      .then((res) => {
        if (!cancelled) setUpstreamOptions(upstreamChoices(res));
      })
      .catch((err: any) => {
        if (!cancelled) setUpstreamsError(err.message || 'Failed to load upstreams');
      })
      .finally(() => {
        if (!cancelled) setUpstreamsLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [createOpen]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) return;
    try {
      const res = await api.createClient({
        name: newName.trim(),
        upstreams: newUpstreams.length > 0 ? newUpstreams : undefined,
        expires: newExpires || undefined,
      });
      setTokenModalData({ name: res.name, token: res.token });
      setCreateOpen(false);
      setNewName('');
      setNewUpstreams([]);
      setNewExpires('');
      loadConfig();
      showToast(`Client ${res.name} created successfully`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to create client', 'error');
    }
  };

  const handleRotate = async (name: string) => {
    try {
      const res = await api.rotateClientToken(name);
      setTokenModalData({ name: res.name, token: res.token });
      const until = res.grace_expires_at ? new Date(res.grace_expires_at).toLocaleString() : null;
      showToast(
        until ? `Token rotated for ${name}; the old token works until ${until}` : `Token rotated for ${name}`,
        'success',
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to rotate token', 'error');
    }
  };

  const handleDelete = async (name: string) => {
    try {
      await api.deleteClient(name);
      showToast(`Client ${name} deleted`, 'success');
      loadConfig();
    } catch (err: any) {
      showToast(err.message || 'Failed to delete client', 'error');
    }
  };

  if (loading && !config) {
    return <LoadingBlock label="Loading clients" />;
  }

  const clients = config?.clients || {};
  const allEntries = Object.entries(clients) as Array<[string, any]>;
  const clientEntries = allEntries.filter(([, data]) => !data?.node_link);
  const nodeTokenCount = allEntries.length - clientEntries.length;

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Clients & Tokens</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Manage authenticated `ocp_…` tokens and their upstream permissions.
            {nodeTokenCount > 0 &&
              ` ${nodeTokenCount} node token${nodeTokenCount === 1 ? '' : 's'} (mesh workers) are managed on the Nodes page.`}
          </p>
        </div>
        <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
          Create Client
        </button>
      </div>

      {clientEntries.length === 0 ? (
        <EmptyState
          title="No clients configured"
          description="Create a client token to start routing API requests through ocproxy."
          actionText="Create Client"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">Name</th>
                <th className="py-3 px-3 font-semibold">Prefix</th>
                <th className="py-3 px-3 font-semibold">Upstreams</th>
                <th className="py-3 px-3 font-semibold">Scopes</th>
                <th className="py-3 px-3 font-semibold">Policy</th>
                <th className="py-3 px-3 font-semibold">Expires</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {clientEntries.map(([name, data]: [string, any]) => {
                const rpm =
                  typeof data.rate_limit === 'number' ? data.rate_limit : data.rate_limit?.requests_per_minute;
                return (
                  <tr key={name} className="hover:bg-[var(--surface-2)] transition-colors">
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">{name}</td>
                    <td className="py-3 px-3 text-[var(--muted)]">{data.token_prefix}…</td>
                    <td
                      className="py-3 px-3 text-[var(--muted)] truncate max-w-xs"
                      title={data.upstreams?.join(', ') || data.upstream}
                    >
                      {data.upstreams?.join(', ') || data.upstream || 'all'}
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">{data.scopes?.join(', ') || 'chat'}</td>
                    <td className="py-3 px-3">
                      <PolicyChip type="clients" name={name} summary={clientPolicySummary(data)} />
                      <div className="text-[10px] text-[var(--muted)] mt-1 tabular-nums">
                        {rpm != null ? `${rpm} rpm` : 'Unlimited'}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">
                      {data.expires_at && data.expires_at !== 'never'
                        ? new Date(data.expires_at).toLocaleDateString()
                        : 'Never'}
                    </td>
                    <td className="py-3 px-3 text-right space-x-2">
                      <button
                        type="button"
                        onClick={() => setRotateTarget(name)}
                        className="btn-secondary text-[11px] py-1 px-2"
                      >
                        Rotate
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(name)}
                        className="btn-danger text-[11px] py-1 px-2"
                      >
                        Revoke
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Client Modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Create New Client" wide>
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Clients-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Client Name
            </label>
            <input
              id="Clients-field-0"
              type="text"
              required
              placeholder="e.g. cursor-ide, my-script"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <UpstreamPicker
            options={upstreamOptions}
            selected={newUpstreams}
            onChange={setNewUpstreams}
            loading={upstreamsLoading}
            error={upstreamsError}
          />
          <div>
            <label htmlFor="Clients-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Expiration (ISO string or YYYY-MM-DD)
            </label>
            <input
              id="Clients-field-2"
              type="text"
              placeholder="2027-12-31 (optional)"
              value={newExpires}
              onChange={(e) => setNewExpires(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Generate Token
            </button>
          </div>
        </form>
      </Dialog>

      {/* One-Time Token Reveal Modal */}
      <Dialog isOpen={Boolean(tokenModalData)} onClose={() => setTokenModalData(null)} title="Client Token Generated">
        <div className="space-y-4">
          <p className="text-xs text-[var(--danger)] font-medium">Copy this token now. It will never be shown again!</p>
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs break-all select-all">
            {tokenModalData?.token}
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => {
                if (tokenModalData?.token) {
                  navigator.clipboard.writeText(tokenModalData.token);
                  setCopied(true);
                  showToast('Token copied to clipboard', 'success');
                  setTimeout(() => setCopied(false), 2000);
                }
              }}
              className="btn-primary"
            >
              {copied ? 'Copied!' : 'Copy to Clipboard'}
            </button>
            <button type="button" onClick={() => setTokenModalData(null)} className="btn-secondary">
              Close
            </button>
          </div>
        </div>
      </Dialog>

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Revoke Client Token"
        message={`Are you sure you want to revoke and delete client "${deleteTarget}"? Any active connections using this token will fail immediately.`}
        confirmText="Revoke Client"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(rotateTarget)}
        onClose={() => setRotateTarget(null)}
        onConfirm={() => rotateTarget && handleRotate(rotateTarget)}
        title="Rotate client token"
        message={`Rotate the token for "${rotateTarget}"? The current token keeps working for 24 hours, then stops.`}
        confirmText="Rotate"
        isDanger
      />
    </div>
  );
}
