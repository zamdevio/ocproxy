import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import {
  ICON_BTN,
  ICON_BTN_DANGER,
  ICON_BTN_GHOST,
  IconDelete,
  IconEdit,
  IconMint,
  IconPower,
  IconProbe,
  IconWake,
} from '../components/ActionIcons';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip } from '../components/PolicyChip';
import { QrSvg } from '../components/QrSvg';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '../lib/nodeToken';
import { formatDate, useTimeZone } from '../lib/time';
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
  token_count?: number;
  host_id?: string;
  cooldownUntil?: number;
  lastProbe?: { at: number; ok: boolean; detail: string };
  lastError?: string;
  fingerprint?: { os?: string; arch?: string; hostname?: string; user?: string; host_id?: string };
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
  useTimeZone();
  const [data, setData] = useState<{ nodes?: NodeRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const [enrollmentPaste, setEnrollmentPaste] = useState('');
  const [editDraft, setEditDraft] = useState<EditDraft | null>(null);

  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [label, setLabel] = useState('');
  const [token, setToken] = useState('');
  const [cap, setCap] = useState(DEFAULT_SOFT_CAP);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetChoice, setResetChoice] = useState('');

  const [mintedLinks, setMintedLinks] = useState<
    Array<{
      name: string;
      prefix: string;
      upstreams: string[];
      scopes: string[];
      expires_at?: string | null;
      last_used_at?: number | null;
    }>
  >([]);
  const [mintName, setMintName] = useState('');
  const [mintUrl, setMintUrl] = useState('');
  const [mintUpstreams, setMintUpstreams] = useState('opencode-free');
  const [mintBusy, setMintBusy] = useState(false);
  const [reveal, setReveal] = useState<{ name: string; token: string; enrollment: string; url: string } | null>(null);
  const [revokeMintTarget, setRevokeMintTarget] = useState<string | null>(null);
  const [rotateMintTarget, setRotateMintTarget] = useState<string | null>(null);
  const [copied, setCopied] = useState<'token' | 'enrollment' | null>(null);

  const { showToast } = useToast();

  const applyEnrollmentToForm = (raw: string): boolean => {
    const parsed = parseNodeTokenEnrollment(raw);
    if (!parsed) {
      showToast('Not a valid nodes-rotate enrollment JSON', 'error');
      return false;
    }
    setName(nodeNameFromEnrollmentUrl(parsed.url));
    setUrl(parsed.url);
    setToken(parsed.token);
    if (parsed.label) setLabel(parsed.label);
    return true;
  };

  const loadMinted = async () => {
    try {
      const res = await api.getNodeTokens();
      setMintedLinks(res.links ?? []);
    } catch {
      /* optional when API missing on older builds */
    }
  };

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
    void loadMinted();
  }, []);

  usePageRefresh(() => {
    void loadNodes(true);
    void loadMinted();
  }, 'nodes');

  const mintCredential = async () => {
    try {
      setMintBusy(true);
      const upstreams = mintUpstreams
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      const res = await api.createNodeToken({
        name: mintName.trim() || undefined,
        url: mintUrl.trim() || undefined,
        upstreams: upstreams.length ? upstreams : undefined,
      });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      showToast(`Credential ${res.name} minted — copy or scan once`, 'success');
      await loadMinted();
    } catch (err: any) {
      showToast(err.message || 'Failed to mint node credential', 'error');
    } finally {
      setMintBusy(false);
    }
  };

  const rotateMinted = async (clientName: string) => {
    try {
      const res = await api.rotateNodeToken(clientName, { url: mintUrl.trim() || undefined });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      showToast(`Minted new token (kept ${clientName}) — primary can enroll`, 'success');
      await loadMinted();
    } catch (err: any) {
      showToast(err.message || 'Failed to rotate', 'error');
    }
  };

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

  const handleEnroll = async () => {
    const raw = enrollmentPaste.trim();
    if (!raw) return;
    try {
      setBusy(true);
      await api.enrollNode({
        enrollment: raw,
        cap: Number.parseInt(cap, 10) || 150,
      });
      setScanOpen(false);
      setEnrollmentPaste('');
      await loadNodes(true);
      showToast('Node enrolled from rotated credential', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to enroll node', 'error');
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
      <PageHeader
        title="Proxy Nodes"
        description="Primary inventory: enroll, probe/wake, soft caps (default 150). Worker mint lives here too; ongoing token list is under Sessions → Node tokens."
        actions={
          <>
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
            {nodes.length > 0 ? (
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setResetChoice('');
                  setResetOpen(true);
                }}
                className="btn-secondary"
              >
                Reset
              </button>
            ) : null}
            <button type="button" onClick={() => setScanOpen(true)} className="btn-secondary">
              Enroll
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
              Add Node
            </button>
          </>
        }
      />

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-4">
        <div>
          <div className="text-sm font-semibold">This machine as worker</div>
          <p className="text-xs text-[var(--muted)] mt-1">
            Mint a node-session token (`nodes rotate`) for a primary to enroll. Plaintext is show-once (QR + copy).
            Prefer Sessions → Node tokens for the full list (expiry, last used, mint new / revoke).
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mint-name" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Credential name
            </label>
            <input
              id="mint-name"
              className="w-full font-mono-data"
              value={mintName}
              onChange={(e) => setMintName(e.target.value)}
              placeholder="auto"
            />
          </div>
          <div>
            <label htmlFor="mint-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Advertise URL (optional)
            </label>
            <input
              id="mint-url"
              className="w-full font-mono-data"
              value={mintUrl}
              onChange={(e) => setMintUrl(e.target.value)}
              placeholder="https://this-host:7410"
            />
          </div>
          <div className="sm:col-span-2">
            <label htmlFor="mint-providers" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Providers allowlist
            </label>
            <input
              id="mint-providers"
              className="w-full font-mono-data"
              value={mintUpstreams}
              onChange={(e) => setMintUpstreams(e.target.value)}
              placeholder="opencode-free"
            />
          </div>
        </div>
        <div className="flex flex-wrap gap-2 items-center">
          <button
            type="button"
            className="btn-primary text-xs"
            disabled={mintBusy}
            onClick={() => void mintCredential()}
          >
            {mintBusy ? 'Minting…' : 'Mint token (show once)'}
          </button>
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              window.location.hash = '#/sessions?tab=nodes';
            }}
          >
            Open Sessions → Node tokens
          </button>
        </div>
        {mintedLinks.length > 0 ? (
          <div className="overflow-x-auto border border-[var(--rule)] rounded-md">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                  <th className="py-2.5 px-3">Name</th>
                  <th className="py-2.5 px-3">Prefix</th>
                  <th className="py-2.5 px-3">Allowlist</th>
                  <th className="py-2.5 px-3">Expires</th>
                  <th className="py-2.5 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)]">
                {mintedLinks.map((row) => (
                  <tr key={row.name}>
                    <td className="py-2.5 px-3 font-semibold">{row.name}</td>
                    <td className="py-2.5 px-3 font-mono-data text-[var(--muted)]">{row.prefix}…</td>
                    <td className="py-2.5 px-3 text-[var(--muted)] truncate max-w-xs">
                      {row.upstreams.length ? row.upstreams.join(', ') : 'all'}
                    </td>
                    <td className="py-2.5 px-3 font-mono-data text-[var(--muted)]">
                      {row.expires_at === 'never' || !row.expires_at
                        ? row.expires_at || '—'
                        : formatDate(row.expires_at)}
                    </td>
                    <td className="py-2.5 px-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          className={ICON_BTN}
                          title={`Mint new key for ${row.name}`}
                          aria-label={`Mint new key for ${row.name}`}
                          onClick={() => setRotateMintTarget(row.name)}
                        >
                          <IconMint />
                        </button>
                        <button
                          type="button"
                          className={ICON_BTN_DANGER}
                          title={`Revoke key ${row.name}`}
                          aria-label={`Revoke key ${row.name}`}
                          onClick={() => setRevokeMintTarget(row.name)}
                        >
                          <IconDelete />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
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
              <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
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
                        <StatusChip tone={!n.enabled ? 'muted' : cooling ? 'warn' : 'live'}>
                          {!n.enabled ? 'Disabled' : cooling ? 'Cooling' : 'Active'}
                        </StatusChip>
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
                    <td className="py-3 px-3 text-[var(--muted)]">
                      {n.token_count && n.token_count > 0
                        ? `${n.token_count} token${n.token_count === 1 ? '' : 's'}`
                        : n.has_token
                          ? 'set'
                          : '—'}
                    </td>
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
                          title={`Edit ${n.name}`}
                          aria-label={`Edit ${n.name}`}
                          className={ICON_BTN}
                        >
                          <IconEdit />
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
                          title={n.enabled ? `Disable ${n.name}` : `Enable ${n.name}`}
                          aria-label={n.enabled ? `Disable ${n.name}` : `Enable ${n.name}`}
                          className={ICON_BTN_GHOST}
                        >
                          <IconPower on={n.enabled} />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mutate(() => api.probeNode(n.name), `Probed ${n.name}`)}
                          title={`Probe ${n.name}`}
                          aria-label={`Probe ${n.name}`}
                          className={ICON_BTN_GHOST}
                        >
                          <IconProbe />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void mutate(() => api.wakeNode(n.name), `Woke ${n.name}`)}
                          title={`Wake ${n.name}`}
                          aria-label={`Wake ${n.name}`}
                          className={ICON_BTN_GHOST}
                        >
                          <IconWake />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => setDeleteTarget(n.name)}
                          title={`Remove ${n.name}`}
                          aria-label={`Remove ${n.name}`}
                          className={ICON_BTN_DANGER}
                        >
                          <IconDelete />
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

      <Dialog
        isOpen={scanOpen}
        onClose={() => {
          setScanOpen(false);
          setEnrollmentPaste('');
        }}
        title="Enroll a node (scan or paste)"
      >
        <div className="space-y-4">
          <p className="text-xs text-[var(--muted)]">
            Paste the enrollment JSON from the worker (Sessions → Nodes mint, or{' '}
            <code className="font-mono-data">ocproxy nodes rotate</code>). Camera decode is not required — paste works.
            Adds a new node or refreshes token/URL when the name already exists.
          </p>
          <textarea
            className="w-full font-mono-data text-[11px] min-h-[8rem]"
            placeholder='{"v":1,"kind":"ocproxy-node-link",...}'
            value={enrollmentPaste}
            onChange={(e) => setEnrollmentPaste(e.target.value)}
            aria-label="Node enrollment JSON"
          />
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                if (applyEnrollmentToForm(enrollmentPaste)) {
                  setScanOpen(false);
                  setCreateOpen(true);
                  showToast('Enrollment applied to Add Node form', 'success');
                }
              }}
            >
              Fill Add form
            </button>
            <button
              type="button"
              className="btn-primary text-xs"
              disabled={busy || !enrollmentPaste.trim()}
              onClick={() => void handleEnroll()}
            >
              {busy ? 'Enrolling…' : 'Enroll now'}
            </button>
          </div>
        </div>
      </Dialog>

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
              placeholder="node capability token"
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
              <div className="mt-2 flex items-center gap-2 text-[12px] text-[var(--muted)]">
                <Toggle
                  checked={editDraft.clearToken}
                  onChange={(next) =>
                    setEditDraft({
                      ...editDraft,
                      clearToken: next,
                      token: next ? '' : editDraft.token,
                    })
                  }
                  label="Clear stored token"
                />
                Clear stored token
              </div>
            </div>
            <div className="flex items-center gap-2 text-[12px] text-[var(--muted)]">
              <Toggle
                checked={editDraft.enabled}
                onChange={(next) => setEditDraft({ ...editDraft, enabled: next })}
                label="Enabled"
              />
              Enabled
            </div>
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
      <Dialog isOpen={resetOpen} onClose={() => setResetOpen(false)} title="Reset node usage">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void mutate(
              () => (resetChoice ? api.resetNode(resetChoice) : api.resetNode()),
              resetChoice ? `Reset counters for ${resetChoice}` : 'Reset counters for all nodes',
            );
            setResetOpen(false);
          }}
          className="space-y-4"
        >
          <p className="text-xs text-[var(--muted)]">
            Clears today's soft-cap usage and cooldown. The soft cap itself is unchanged.
          </p>
          <div>
            <label htmlFor="reset-choice" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Which node
            </label>
            <select
              id="reset-choice"
              value={resetChoice}
              onChange={(e) => setResetChoice(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="">All nodes ({nodes.length})</option>
              {nodes.map((n) => (
                <option key={n.name} value={n.name}>
                  {n.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-3 pt-2">
            <button type="button" onClick={() => setResetOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-danger">
              Reset
            </button>
          </div>
        </form>
      </Dialog>
      <ConfirmDialog
        isOpen={Boolean(rotateMintTarget)}
        onClose={() => setRotateMintTarget(null)}
        onConfirm={() => {
          const n = rotateMintTarget;
          if (!n) return;
          void rotateMinted(n);
        }}
        title="Mint new node session"
        message={`Mint a new token from "${rotateMintTarget}"? The old token stays valid until revoked. Show-once secret for the primary to enroll.`}
        confirmText="Mint new"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(revokeMintTarget)}
        onClose={() => setRevokeMintTarget(null)}
        onConfirm={() => {
          const n = revokeMintTarget;
          if (!n) return;
          void api
            .deleteNodeToken(n)
            .then(() => {
              showToast(`Revoked ${n}`, 'success');
              return loadMinted();
            })
            .catch((err: any) => showToast(err.message || 'Revoke failed', 'error'));
        }}
        title="Revoke enrollment credential"
        message={`Delete "${revokeMintTarget}" on this worker? Primaries using it will fail until they scan a new enrollment.`}
        confirmText="Revoke"
        isDanger
      />

      <Dialog isOpen={Boolean(reveal)} onClose={() => setReveal(null)} title="Enrollment (show once)">
        <div className="space-y-4">
          <p className="text-xs text-[var(--danger)] font-medium">
            Copy or scan now. The plaintext token is not stored for display again.
          </p>
          {reveal ? (
            <>
              <div className="flex flex-col sm:flex-row gap-4 items-start">
                <QrSvg text={reveal.enrollment} title="Nodes rotate enrollment QR" />
                <div className="space-y-2 text-xs flex-1 min-w-0">
                  <div>
                    <div className="text-[var(--muted)] mb-1">Name</div>
                    <div className="font-mono-data">{reveal.name}</div>
                  </div>
                  <div>
                    <div className="text-[var(--muted)] mb-1">Worker URL</div>
                    <div className="font-mono-data break-all">{reveal.url}</div>
                  </div>
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)] mb-1">Token</div>
                <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-xs break-all select-all">
                  {reveal.token}
                </div>
              </div>
              <div>
                <div className="text-[12px] font-medium text-[var(--muted)] mb-1">Enrollment JSON</div>
                <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded font-mono-data text-[11px] break-all select-all max-h-32 overflow-auto">
                  {reveal.enrollment}
                </div>
              </div>
              <div className="flex flex-wrap justify-end gap-2 pt-2">
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  onClick={() => {
                    void navigator.clipboard.writeText(reveal.token);
                    setCopied('token');
                    showToast('Token copied', 'success');
                    setTimeout(() => setCopied(null), 2000);
                  }}
                >
                  {copied === 'token' ? 'Copied token' : 'Copy token'}
                </button>
                <button
                  type="button"
                  className="btn-primary text-xs"
                  onClick={() => {
                    void navigator.clipboard.writeText(reveal.enrollment);
                    setCopied('enrollment');
                    showToast('Enrollment copied', 'success');
                    setTimeout(() => setCopied(null), 2000);
                  }}
                >
                  {copied === 'enrollment' ? 'Copied enrollment' : 'Copy enrollment'}
                </button>
                <button type="button" className="btn-secondary text-xs" onClick={() => setReveal(null)}>
                  Close
                </button>
              </div>
            </>
          ) : null}
        </div>
      </Dialog>
    </div>
  );
}
