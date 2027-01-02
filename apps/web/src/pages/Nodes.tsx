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
import { type Column, DataTable, Pager, pageSlice } from '../components/DataTable';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { ModelAllowlistPicker } from '../components/ModelAllowlistPicker';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip } from '../components/PolicyChip';
import { type ProviderChoice, ProviderPicker, providerChoices } from '../components/ProviderPicker';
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
  display_label?: string | null;
  auto_label?: string | null;
  fingerprint?: { os?: string; arch?: string; hostname?: string; user?: string; host_id?: string };
};

type EditDraft = {
  name: string;
  url: string;
  label: string;
  autoLabel: string;
  cap: string;
  token: string;
  enabled: boolean;
};

type NodeActivity = 'probing' | 'waking' | 'enabling' | 'disabling' | 'resetting' | 'deleting';

const ACTIVITY_LABEL: Record<NodeActivity, string> = {
  probing: 'Probing…',
  waking: 'Waking…',
  enabling: 'Enabling…',
  disabling: 'Disabling…',
  resetting: 'Resetting…',
  deleting: 'Removing…',
};

const ACTIVITY_DETAIL: Record<NodeActivity, string> = {
  probing: 'Checking /health and node info…',
  waking: 'Waking the node and refreshing its catalog…',
  enabling: 'Enabling node…',
  disabling: 'Disabling node…',
  resetting: "Resetting today's usage and cooldown…",
  deleting: 'Removing node…',
};

type MintedLink = {
  name: string;
  prefix: string;
  upstreams: string[];
  scopes: string[];
  allowed_models?: string[];
  denied_models?: string[];
  expires_at?: string | null;
  last_used_at?: number | null;
};

type CapabilityProvider = { upstream: string; providerType: string; models: string[] };

type NodeTestResult = {
  url: string;
  ok: boolean;
  detail: string;
  host_id: string | null;
  auto_label: string | null;
  models_ok: boolean;
  error: string | null;
  model_count: number;
  providers: CapabilityProvider[];
};

function NodeCapabilitiesSummary({
  providers,
  modelCount,
  stale = false,
}: {
  providers: CapabilityProvider[];
  modelCount: number;
  stale?: boolean;
}) {
  return (
    <>
      <div className="flex flex-wrap items-center gap-2 text-[11px]">
        <span className="chip chip-muted font-mono-data">
          {providers.length} provider{providers.length === 1 ? '' : 's'}
        </span>
        <span className="chip chip-muted font-mono-data">
          {modelCount} model{modelCount === 1 ? '' : 's'}
        </span>
        {stale ? <span className="chip chip-warn">cached</span> : null}
      </div>
      {providers.length === 0 ? (
        <p className="text-[11px] text-[var(--muted)]">This node advertises no models.</p>
      ) : (
        <div className="max-h-48 overflow-y-auto border border-[var(--rule)] rounded-md divide-y divide-[var(--rule)]">
          {providers.map((provider) => (
            <div key={`${provider.upstream}:${provider.providerType}`} className="px-3 py-2">
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-medium text-[var(--ink)]">{provider.upstream}</span>
                <span className="text-[var(--muted)]">
                  {provider.providerType} · {provider.models.length} model
                  {provider.models.length === 1 ? '' : 's'}
                </span>
              </div>
              <div className="font-mono-data text-[11px] text-[var(--muted)] break-words mt-1">
                {provider.models.join(', ')}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

export function NodesView() {
  useTimeZone();
  const [data, setData] = useState<{ nodes?: NodeRow[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [busy, setBusy] = useState(false);
  const [nodePending, setNodePending] = useState<Record<string, NodeActivity>>({});
  const [bulkAction, setBulkAction] = useState<'probing' | 'waking' | null>(null);
  const [now, setNow] = useState(() => Date.now());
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
  const [highlight, setHighlight] = useState<string | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const [resetChoice, setResetChoice] = useState('');

  const [mintedLinks, setMintedLinks] = useState<MintedLink[]>([]);
  const [mintedPage, setMintedPage] = useState(1);
  const [mintedPageSize, setMintedPageSize] = useState(10);
  const [nodeCaps, setNodeCaps] = useState<{
    name: string;
    ok: boolean;
    error: string | null;
    at: number;
    stale: boolean;
    model_count: number;
    providers: Array<{ upstream: string; providerType: string; models: string[] }>;
  } | null>(null);
  const [capsLoading, setCapsLoading] = useState(false);
  const [capsError, setCapsError] = useState<string | null>(null);
  const [testResult, setTestResult] = useState<NodeTestResult | null>(null);
  const [testing, setTesting] = useState(false);
  const [mintName, setMintName] = useState('');
  const [mintUrl, setMintUrl] = useState('');
  const [mintUpstreams, setMintUpstreams] = useState<string[]>([]);
  const [mintAllowedModels, setMintAllowedModels] = useState<string[]>([]);
  const [mintDeniedModels, setMintDeniedModels] = useState<string[]>([]);
  const [upstreamOptions, setUpstreamOptions] = useState<ProviderChoice[]>([]);
  const [upstreamsLoading, setUpstreamsLoading] = useState(false);
  const [upstreamsError, setUpstreamsError] = useState<string | null>(null);
  const [modelsByProvider, setModelsByProvider] = useState<Record<string, string[]>>({});
  const [modelsLoading, setModelsLoading] = useState(false);
  const [modelsError, setModelsError] = useState<string | null>(null);
  const [mintBusy, setMintBusy] = useState(false);
  const [editMintTarget, setEditMintTarget] = useState<MintedLink | null>(null);
  const [editMintUpstreams, setEditMintUpstreams] = useState<string[]>([]);
  const [editMintModels, setEditMintModels] = useState<string[]>([]);
  const [editMintDenied, setEditMintDenied] = useState<string[]>([]);
  const [editMintExpires, setEditMintExpires] = useState('');
  const [editMintSaving, setEditMintSaving] = useState(false);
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
    setUpstreamsLoading(true);
    api
      .getUpstreams()
      .then((res) => setUpstreamOptions(providerChoices(res)))
      .catch((err: any) => setUpstreamsError(err.message || 'Failed to load providers'))
      .finally(() => setUpstreamsLoading(false));
    setModelsLoading(true);
    api
      .getModelsRich()
      .then((res) => {
        const map: Record<string, string[]> = {};
        for (const upstream of res?.upstreams ?? []) {
          if (upstream.enabled === false) continue;
          map[String(upstream.name)] = (upstream.models ?? [])
            .map((model: any) => String(model?.id ?? '').trim())
            .filter(Boolean);
        }
        setModelsByProvider(map);
      })
      .catch((err: any) => setModelsError(err.message || 'Failed to load provider models'))
      .finally(() => setModelsLoading(false));
  }, []);

  usePageRefresh(() => {
    void loadNodes(true);
    void loadMinted();
  }, 'nodes');

  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const mintCredential = async () => {
    try {
      setMintBusy(true);
      const res = await api.createNodeToken({
        name: mintName.trim() || undefined,
        url: mintUrl.trim() || undefined,
        upstreams: mintUpstreams.length ? mintUpstreams : undefined,
        allowed_models: mintAllowedModels.length ? mintAllowedModels : undefined,
        denied_models: mintDeniedModels.length ? mintDeniedModels : undefined,
      });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      setMintName('');
      setMintAllowedModels([]);
      setMintDeniedModels([]);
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
      const res = await api.rotateNodeToken(clientName, { expires: '30d' });
      setReveal({ name: res.name, token: res.token, enrollment: res.enrollment, url: res.url });
      showToast(`Minted new token (kept ${clientName}) — primary can enroll`, 'success');
      await loadMinted();
    } catch (err: any) {
      showToast(err.message || 'Failed to rotate', 'error');
    }
  };

  const setPendingFor = (name: string, action: NodeActivity | null) =>
    setNodePending((prev) => {
      const next = { ...prev };
      if (action) next[name] = action;
      else delete next[name];
      return next;
    });

  const patchNode = (updated: NodeRow) =>
    setData((prev) =>
      prev
        ? {
            ...prev,
            nodes: (prev.nodes ?? []).map((node) => (node.name === updated.name ? { ...node, ...updated } : node)),
          }
        : prev,
    );

  const runNodeAction = async (
    name: string,
    activity: NodeActivity,
    work: () => Promise<any>,
    onResult?: (res: any) => void,
  ) => {
    if (nodePending[name]) return;
    setPendingFor(name, activity);
    try {
      const res = await work();
      if (res?.node) patchNode(res.node as NodeRow);
      onResult?.(res);
      if (!res?.node) await loadNodes(true);
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
      await loadNodes(true);
    } finally {
      setPendingFor(name, null);
    }
  };

  const runBulk = async (action: 'probe' | 'wake') => {
    if (bulkAction) return;
    const pending = action === 'probe' ? 'probing' : 'waking';
    const current = data?.nodes ?? [];
    setBulkAction(pending);
    setNodePending(Object.fromEntries(current.map((node) => [node.name, pending])));
    try {
      const res: any = action === 'probe' ? await api.probeNode() : await api.wakeNode();
      const results = Array.isArray(res?.nodes) ? res.nodes : [];
      if (results.length) {
        const at = Date.now();
        const byName = new Map<string, any>(results.map((row: any) => [String(row.name), row]));
        setData((prev) =>
          prev
            ? {
                ...prev,
                nodes: (prev.nodes ?? []).map((node) => {
                  const row = byName.get(node.name);
                  if (!row) return node;
                  const ok = Boolean(row.reachable);
                  return {
                    ...node,
                    lastProbe: { at, ok, detail: String(row.detail ?? (ok ? 'ok' : 'unreachable')) },
                    cooldownUntil: ok ? 0 : at + 60_000,
                    lastError: ok ? undefined : String(row.detail ?? 'unreachable'),
                    fingerprint: row.fingerprint ?? node.fingerprint,
                    host_id: row.fingerprint?.host_id ?? node.host_id,
                  };
                }),
              }
            : prev,
        );
      }
      await loadNodes(true);
      const ok = results.filter((row: any) => row.reachable).length;
      const verb = action === 'probe' ? 'Probed' : 'Woke';
      if (results.length && ok < results.length) {
        showToast(`${verb} ${ok}/${results.length} nodes — ${results.length - ok} failed`, 'error');
      } else {
        showToast(`${verb} ${results.length || current.length} node${results.length === 1 ? '' : 's'}`, 'success');
      }
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
    } finally {
      setBulkAction(null);
      setNodePending({});
    }
  };

  const handleReset = async (choice: string) => {
    setResetOpen(false);
    if (choice) {
      await runNodeAction(
        choice,
        'resetting',
        () => api.resetNode(choice),
        () => {
          showToast(`Reset counters for ${choice}`, 'success');
        },
      );
      return;
    }
    const current = data?.nodes ?? [];
    setNodePending(Object.fromEntries(current.map((node) => [node.name, 'resetting' as const])));
    try {
      await api.resetNode();
      setData((prev) =>
        prev
          ? {
              ...prev,
              nodes: (prev.nodes ?? []).map((node) => ({
                ...node,
                usedToday: 0,
                cooldownUntil: 0,
                lastError: undefined,
              })),
            }
          : prev,
      );
      showToast('Reset counters for all nodes', 'success');
    } catch (err: any) {
      showToast(err.message || 'Request failed', 'error');
      await loadNodes(true);
    } finally {
      setNodePending({});
    }
  };

  const resetCreateForm = () => {
    setName('');
    setUrl('');
    setLabel('');
    setToken('');
    setCap(DEFAULT_SOFT_CAP);
    setTestResult(null);
  };

  const runTestConnection = async () => {
    if (!url.trim()) {
      showToast('Enter a node URL first', 'error');
      return;
    }
    setTesting(true);
    try {
      const res = await api.testNodeConnection({ url: url.trim(), token: token.trim() || undefined });
      setTestResult(res);
    } catch (err: any) {
      setTestResult(null);
      showToast(err.message || 'Connection test failed', 'error');
    } finally {
      setTesting(false);
    }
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

  const loadNodeCaps = async (name: string, refresh = false) => {
    setCapsLoading(true);
    setCapsError(null);
    try {
      const res = await api.getNodeCapabilities(name, refresh);
      setNodeCaps(res);
      if (!res.ok && res.error) setCapsError(res.error);
    } catch (err: any) {
      setCapsError(err.message || 'Failed to load node capabilities');
      setNodeCaps(null);
    } finally {
      setCapsLoading(false);
    }
  };

  const openEdit = (node: NodeRow) => {
    setEditDraft({
      name: node.name,
      url: node.url,
      label: node.label ?? '',
      autoLabel: node.auto_label ?? '',
      cap: String(node.softCap ?? 150),
      token: '',
      enabled: node.enabled,
    });
    setNodeCaps(null);
    setCapsError(null);
    void loadNodeCaps(node.name);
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
    if (editDraft.token.trim()) patch.token = editDraft.token.trim();
    try {
      setBusy(true);
      const res = await api.updateNode(editDraft.name, patch);
      if (res?.node) patchNode(res.node as NodeRow);
      else await loadNodes(true);
      setEditDraft(null);
      showToast(`Node ${editDraft.name} updated`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update node', 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (nodeName: string) => {
    setPendingFor(nodeName, 'deleting');
    try {
      await api.deleteNode(nodeName);
      setData((prev) =>
        prev ? { ...prev, nodes: (prev.nodes ?? []).filter((node) => node.name !== nodeName) } : prev,
      );
      showToast(`Node ${nodeName} removed`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove node', 'error');
    } finally {
      setPendingFor(nodeName, null);
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading nodes" />;
  }

  const nodes = data?.nodes || [];
  const anyActivity = Object.keys(nodePending).length > 0;

  /** Usage share for the meter fill; clamped, cap-safe. */
  const usagePct = (n: any) => {
    const softCap = Math.max(1, Number(n.softCap) || 150);
    const used = Number(n.usedToday) || 0;
    return Math.min(100, Math.round((used / softCap) * 100));
  };

  const mintedColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Name',
      cellClass: 'font-semibold',
      render: (row: any) => row.name,
    },
    {
      key: 'prefix',
      header: 'Prefix',
      cellClass: 'font-mono-data text-[var(--muted)]',
      render: (row: any) => `${row.prefix}…`,
    },
    {
      key: 'allowlist',
      header: 'Allowlist',
      truncate: true,
      cellClass: 'text-[var(--muted)]',
      title: (row: any) =>
        [
          row.upstreams.length ? `providers: ${row.upstreams.join(', ')}` : 'providers: all',
          row.allowed_models?.length ? `models: ${row.allowed_models.join(', ')}` : 'models: all',
          row.denied_models?.length ? `denied: ${row.denied_models.join(', ')}` : null,
        ]
          .filter(Boolean)
          .join(' · '),
      render: (row: any) =>
        [
          row.upstreams.length
            ? `${row.upstreams.length} provider${row.upstreams.length === 1 ? '' : 's'}`
            : 'all providers',
          row.allowed_models?.length
            ? `${row.allowed_models.length} model${row.allowed_models.length === 1 ? '' : 's'} allowed`
            : null,
          row.denied_models?.length
            ? `${row.denied_models.length} model${row.denied_models.length === 1 ? '' : 's'} denied`
            : null,
        ]
          .filter(Boolean)
          .join(' · '),
    },
    {
      key: 'expires',
      header: 'Expires',
      cellClass: 'font-mono-data text-[var(--muted)]',
      render: (row: any) =>
        row.expires_at === 'never' || !row.expires_at ? row.expires_at || '—' : formatDate(row.expires_at),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (row: any) => (
        <div className="inline-flex items-center gap-1.5">
          <button
            type="button"
            className={ICON_BTN}
            title={`Edit allowlist for ${row.name}`}
            aria-label={`Edit allowlist for ${row.name}`}
            onClick={() => {
              setEditMintTarget(row);
              setEditMintUpstreams(row.upstreams ?? []);
              setEditMintModels(row.allowed_models ?? []);
              setEditMintDenied(row.denied_models ?? []);
              setEditMintExpires(row.expires_at ?? '30d');
            }}
          >
            <IconEdit />
          </button>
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
      ),
    },
  ];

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
                  disabled={busy || Boolean(bulkAction) || anyActivity}
                  onClick={() => void runBulk('probe')}
                  className="btn-secondary text-xs"
                >
                  {bulkAction === 'probing' ? 'Probing…' : 'Probe all'}
                </button>
                <button
                  type="button"
                  disabled={busy || Boolean(bulkAction) || anyActivity}
                  onClick={() => void runBulk('wake')}
                  className="btn-secondary text-xs"
                >
                  {bulkAction === 'waking' ? 'Waking…' : 'Wake all'}
                </button>
              </>
            ) : null}
            {nodes.length > 0 ? (
              <button
                type="button"
                disabled={busy || Boolean(bulkAction) || anyActivity}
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
            Prefer Sessions → Node tokens for the full list (expiry, last used, mint new / edit allowlist / revoke).
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="mint-name" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Credential name (optional)
            </label>
            <input
              id="mint-name"
              type="text"
              className="w-full font-mono-data"
              value={mintName}
              onChange={(e) => setMintName(e.target.value)}
              placeholder="leave blank to auto-generate"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">Shown in Sessions → Node tokens.</p>
          </div>
          <div>
            <label htmlFor="mint-url" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Advertise URL (optional)
            </label>
            <input
              id="mint-url"
              type="text"
              className="w-full font-mono-data"
              value={mintUrl}
              onChange={(e) => setMintUrl(e.target.value)}
              placeholder="https://worker.example.com:7410"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              How primaries reach this worker; blank uses this page's address.
            </p>
          </div>
        </div>
        <ProviderPicker
          options={upstreamOptions}
          selected={mintUpstreams}
          onChange={setMintUpstreams}
          loading={upstreamsLoading}
          error={upstreamsError}
          emptyNote="Nothing selected: the default node allowlist is used (opencode-free when configured, else the default provider)."
        />
        <ModelAllowlistPicker
          providers={mintUpstreams}
          modelsByProvider={modelsByProvider}
          selected={mintAllowedModels}
          onChange={setMintAllowedModels}
          loading={modelsLoading}
          error={modelsError}
        />
        <ModelAllowlistPicker
          providers={mintUpstreams}
          modelsByProvider={modelsByProvider}
          selected={mintDeniedModels}
          onChange={setMintDeniedModels}
          loading={modelsLoading}
          error={modelsError}
          mode="deny"
        />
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
          <div className="border border-[var(--rule)] rounded-md overflow-hidden">
            <div className="px-3 py-2 border-b border-[var(--rule)] flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-semibold text-[var(--ink)]">Minted node tokens</div>
                <div className="text-[11px] text-[var(--muted)]">
                  {mintedLinks.length} credential{mintedLinks.length === 1 ? '' : 's'} on this worker
                </div>
              </div>
            </div>
            <DataTable
              columns={mintedColumns}
              rows={pageSlice(
                mintedLinks,
                Math.min(mintedPage, Math.max(1, Math.ceil(mintedLinks.length / mintedPageSize))),
                mintedPageSize,
              )}
              rowKey={(row: any) => row.name}
            />
            <Pager
              page={Math.min(mintedPage, Math.max(1, Math.ceil(mintedLinks.length / mintedPageSize)))}
              pageSize={mintedPageSize}
              total={mintedLinks.length}
              onPage={setMintedPage}
              onPageSize={(size) => {
                setMintedPageSize(size);
                setMintedPage(1);
              }}
            />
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
        <section className="space-y-3">
          <div className="flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Registered nodes</h2>
              <p className="text-[11px] text-[var(--muted)]">
                {nodes.length} node{nodes.length === 1 ? '' : 's'} ·{' '}
                {nodes.filter((node) => node.enabled !== false).length} enabled ·{' '}
                {nodes.filter((node) => node.enabled === false).length} disabled
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {pageSlice(nodes, page, pageSize).map((n: any) => {
              const activity = nodePending[n.name];
              const cooling = typeof n.cooldownUntil === 'number' && n.cooldownUntil > now;
              const coolingLeft = cooling ? Math.max(0, Math.ceil((n.cooldownUntil - now) / 1000)) : 0;
              const probeFailed = Boolean(n.lastProbe && !n.lastProbe.ok);
              const pct = usagePct(n);
              const chipTone = activity
                ? activity === 'enabling' || activity === 'waking' || activity === 'probing'
                  ? 'accent'
                  : activity === 'disabling' || activity === 'deleting'
                    ? 'muted'
                    : 'warn'
                : !n.enabled
                  ? 'muted'
                  : cooling
                    ? 'warn'
                    : probeFailed
                      ? 'danger'
                      : 'live';
              const chipLabel = activity
                ? ACTIVITY_LABEL[activity]
                : !n.enabled
                  ? 'Disabled'
                  : cooling
                    ? coolingLeft > 0
                      ? `Cooling ${coolingLeft}s`
                      : 'Cooling'
                    : probeFailed
                      ? 'Unreachable'
                      : 'Active';
              return (
                <div
                  key={n.name}
                  aria-busy={Boolean(activity)}
                  className={`bg-[var(--surface)] border rounded-lg p-4 flex flex-col gap-3 transition-all ${
                    activity
                      ? 'border-[var(--accent)] ring-1 ring-[var(--accent)]/25'
                      : !n.enabled
                        ? 'border-dashed border-[var(--rule)] bg-[var(--bg)] opacity-80'
                        : highlight === n.name
                          ? 'border-[var(--accent)]'
                          : 'border-[var(--rule)] hover:border-[var(--accent)]/60'
                  }`}
                >
                  {/* Head: identity + live state */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div
                        className={`font-semibold truncate ${n.enabled ? 'text-[var(--ink)]' : 'text-[var(--muted)]'}`}
                      >
                        {n.name}
                      </div>
                      <div className="text-[11px] text-[var(--muted)] truncate">
                        {[n.label ?? n.display_label ?? n.auto_label, n.fingerprint?.hostname, n.fingerprint?.user]
                          .filter(Boolean)
                          .join(' · ') ||
                          [n.fingerprint?.os, n.fingerprint?.arch].filter(Boolean).join('/') ||
                          '—'}
                      </div>
                    </div>
                    <StatusChip tone={chipTone}>
                      <span className={activity ? 'inline-flex items-center gap-1.5 animate-pulse' : undefined}>
                        {activity ? (
                          <span
                            aria-hidden="true"
                            className="inline-block w-1.5 h-1.5 rounded-full bg-current animate-pulse"
                          />
                        ) : null}
                        {chipLabel}
                      </span>
                    </StatusChip>
                  </div>

                  {/* Endpoint */}
                  {n.url ? (
                    <div className="text-[11px] font-mono-data text-[var(--muted)] truncate" title={n.url}>
                      {n.url}
                    </div>
                  ) : null}

                  {/* Usage meter */}
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-[11px] tabular-nums">
                      <span className="text-[var(--muted)]">Today</span>
                      <span className={pct > 85 ? 'text-[var(--danger)]' : ''}>
                        {(Number(n.usedToday) || 0).toLocaleString()} / {(Number(n.softCap) || 150).toLocaleString()} (
                        {pct}%)
                      </span>
                    </div>
                    <div className="w-full h-1.5 bg-[var(--surface-2)] border border-[var(--rule)] rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full ${pct > 85 ? 'bg-[var(--danger)]' : pct > 60 ? 'bg-[var(--warn)]' : 'bg-[var(--accent)]'}`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>

                  {/* Meta: tokens + last probe */}
                  <div className="text-[10px] text-[var(--muted)] space-y-1 min-h-[1rem]">
                    <div>
                      {n.token_count && n.token_count > 0
                        ? `${n.token_count} session token${n.token_count === 1 ? '' : 's'}`
                        : n.has_token
                          ? 'token set'
                          : 'no token'}
                      {' · '}
                      cap {(Number(n.softCap) || 150).toLocaleString()}
                    </div>
                    {activity ? (
                      <div className="truncate text-[var(--accent)]" title={ACTIVITY_DETAIL[activity]}>
                        {ACTIVITY_DETAIL[activity]}
                      </div>
                    ) : !n.enabled ? (
                      <div className="truncate">Disabled — routing skips this node</div>
                    ) : n.lastProbe?.detail ? (
                      <div className="truncate" title={n.lastProbe.detail}>
                        {n.lastProbe.ok ? 'ok' : 'fail'}: {n.lastProbe.detail}
                      </div>
                    ) : null}
                  </div>

                  {/* Actions */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[var(--rule)] mt-auto">
                    <button
                      type="button"
                      disabled={busy || Boolean(activity)}
                      onClick={() => openEdit(n)}
                      title={`Edit ${n.name}`}
                      aria-label={`Edit ${n.name}`}
                      className={ICON_BTN}
                    >
                      <IconEdit />
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(activity)}
                      onClick={() =>
                        void runNodeAction(
                          n.name,
                          n.enabled ? 'disabling' : 'enabling',
                          () => (n.enabled ? api.disableNode(n.name) : api.enableNode(n.name)),
                          () => showToast(`${n.enabled ? 'Disabled' : 'Enabled'} ${n.name}`, 'success'),
                        )
                      }
                      title={n.enabled ? `Disable ${n.name}` : `Enable ${n.name}`}
                      aria-label={n.enabled ? `Disable ${n.name}` : `Enable ${n.name}`}
                      className={`${ICON_BTN_GHOST} ${activity === 'enabling' || activity === 'disabling' ? 'text-[var(--accent)] animate-pulse' : ''}`}
                    >
                      <IconPower on={n.enabled} />
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(activity)}
                      onClick={() =>
                        void runNodeAction(
                          n.name,
                          'probing',
                          () => api.probeNode(n.name),
                          (res) => {
                            const ok = res?.reachable !== false;
                            showToast(
                              ok
                                ? `Probed ${n.name}: ${res?.detail ?? 'ok'}`
                                : `${n.name} unreachable: ${res?.detail ?? 'failed'}`,
                              ok ? 'success' : 'error',
                            );
                          },
                        )
                      }
                      title={`Probe ${n.name}`}
                      aria-label={`Probe ${n.name}`}
                      className={`${ICON_BTN_GHOST} ${activity === 'probing' ? 'text-[var(--accent)] animate-pulse' : ''}`}
                    >
                      <IconProbe />
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(activity)}
                      onClick={() =>
                        void runNodeAction(
                          n.name,
                          'waking',
                          () => api.wakeNode(n.name),
                          (res) => {
                            const ok = res?.reachable !== false;
                            showToast(
                              ok
                                ? `Woke ${n.name}: ${res?.detail ?? 'ok'}`
                                : `${n.name} unreachable: ${res?.detail ?? 'failed'}`,
                              ok ? 'success' : 'error',
                            );
                          },
                        )
                      }
                      title={`Wake ${n.name}`}
                      aria-label={`Wake ${n.name}`}
                      className={`${ICON_BTN_GHOST} ${activity === 'waking' ? 'text-[var(--accent)] animate-pulse' : ''}`}
                    >
                      <IconWake />
                    </button>
                    <button
                      type="button"
                      disabled={busy || Boolean(activity)}
                      onClick={() => setDeleteTarget(n.name)}
                      title={`Remove ${n.name}`}
                      aria-label={`Remove ${n.name}`}
                      className={`${ICON_BTN_DANGER} ml-auto ${activity === 'deleting' ? 'animate-pulse' : ''}`}
                    >
                      <IconDelete />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
            <Pager
              page={page}
              pageSize={pageSize}
              total={nodes.length}
              onPage={setPage}
              onPageSize={(size) => {
                setPageSize(size);
                setPage(1);
              }}
            />
          </div>
        </section>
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
            Paste the enrollment JSON from the worker (Sessions → Node tokens mint, or{' '}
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
              placeholder="https://worker.example.com:7410"
              value={url}
              onChange={(e) => {
                setUrl(e.target.value);
                setTestResult(null);
              }}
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
              placeholder="auto from machine name and user"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              className="w-full font-mono-data"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              Blank uses the probed machine hostname and user automatically.
            </p>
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
              onChange={(e) => {
                setToken(e.target.value);
                setTestResult(null);
              }}
              className="w-full font-mono-data"
            />
          </div>
          <div className="border-t border-[var(--rule)] pt-4 space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn-secondary text-xs"
                disabled={testing || !url.trim()}
                onClick={() => void runTestConnection()}
              >
                {testing ? 'Testing…' : testResult ? 'Test again' : 'Test connection'}
              </button>
              {testResult ? (
                <button
                  type="button"
                  className="btn-secondary text-xs"
                  disabled={testing || !url.trim()}
                  onClick={() => void runTestConnection()}
                >
                  Refresh
                </button>
              ) : null}
              <span className="text-[11px] text-[var(--muted)]">
                Checks /health and lists supported providers/models using the token above.
              </span>
            </div>
            {testResult ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className={`chip ${testResult.ok ? 'chip-live' : 'chip-danger'} font-mono-data`}>
                    {testResult.ok ? `Reachable · ${testResult.detail}` : `Unreachable · ${testResult.detail}`}
                  </span>
                  {testResult.auto_label ? <span className="chip chip-muted">{testResult.auto_label}</span> : null}
                  {testResult.models_ok ? (
                    <span className="chip chip-muted font-mono-data">
                      {testResult.providers.length} providers · {testResult.model_count} models
                    </span>
                  ) : (
                    <span className="chip chip-warn">{testResult.error ?? 'models unavailable'}</span>
                  )}
                </div>
                {testResult.providers.length > 0 ? (
                  <NodeCapabilitiesSummary providers={testResult.providers} modelCount={testResult.model_count} />
                ) : null}
              </div>
            ) : null}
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
                Label (optional)
              </label>
              <input
                id="Nodes-edit-label"
                type="text"
                value={editDraft.label}
                placeholder={editDraft.autoLabel || 'auto from machine name and user'}
                onChange={(e) => setEditDraft({ ...editDraft, label: e.target.value })}
                className="w-full font-mono-data"
              />
              <p className="text-[11px] text-[var(--muted)] mt-1">
                {editDraft.label.trim()
                  ? 'Shown on the node card.'
                  : editDraft.autoLabel
                    ? `Blank uses “${editDraft.autoLabel}” from the last probe.`
                    : 'Blank uses the probe hostname and user when available.'}
              </p>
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
                value={editDraft.token}
                onChange={(e) => setEditDraft({ ...editDraft, token: e.target.value })}
                className="w-full font-mono-data"
              />
            </div>
            <div className="border-t border-[var(--rule)] pt-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[12px] font-medium text-[var(--muted)]">Supported providers &amp; models</div>
                  <p className="text-[11px] text-[var(--muted)]">
                    Advertised by this node through its enrolled token; cached briefly.
                  </p>
                </div>
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  disabled={capsLoading}
                  onClick={() => void loadNodeCaps(editDraft.name, true)}
                >
                  {capsLoading ? 'Refreshing…' : 'Refresh'}
                </button>
              </div>
              {capsLoading && !nodeCaps ? (
                <p className="text-[11px] text-[var(--muted)] animate-pulse">Loading node capabilities…</p>
              ) : null}
              {capsError ? <p className="text-[11px] text-[var(--danger)]">{capsError}</p> : null}
              {nodeCaps ? (
                <NodeCapabilitiesSummary
                  providers={nodeCaps.providers}
                  modelCount={nodeCaps.model_count}
                  stale={nodeCaps.stale}
                />
              ) : null}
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

      <Dialog
        isOpen={Boolean(editMintTarget)}
        onClose={() => setEditMintTarget(null)}
        title={`Edit node token · ${editMintTarget?.name ?? ''}`}
        wide
      >
        {editMintTarget ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!editMintUpstreams.length) {
                showToast('Pick at least one provider', 'error');
                return;
              }
              setEditMintSaving(true);
              api
                .updateNodeToken(editMintTarget.name, {
                  upstreams: editMintUpstreams,
                  allowed_models: editMintModels,
                  denied_models: editMintDenied,
                  expires: editMintExpires.trim() || '30d',
                })
                .then(() => {
                  showToast(`Updated ${editMintTarget.name}`, 'success');
                  setEditMintTarget(null);
                  return loadMinted();
                })
                .catch((err: any) => showToast(err.message || 'Failed to update node token', 'error'))
                .finally(() => setEditMintSaving(false));
            }}
            className="space-y-4"
          >
            <p className="text-[11px] text-[var(--muted)]">
              Editing an existing node token does not reveal or replace its secret. Use the mint button on the row to
              issue a new secret.
            </p>
            <ProviderPicker
              options={upstreamOptions}
              selected={editMintUpstreams}
              onChange={setEditMintUpstreams}
              loading={upstreamsLoading}
              error={upstreamsError}
              emptyNote="Pick at least one provider."
            />
            <ModelAllowlistPicker
              providers={editMintUpstreams}
              modelsByProvider={modelsByProvider}
              selected={editMintModels}
              onChange={setEditMintModels}
              loading={modelsLoading}
              error={modelsError}
            />
            <ModelAllowlistPicker
              providers={editMintUpstreams}
              modelsByProvider={modelsByProvider}
              selected={editMintDenied}
              onChange={setEditMintDenied}
              loading={modelsLoading}
              error={modelsError}
              mode="deny"
            />
            <div>
              <label htmlFor="Nodes-edit-mint-exp" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                Expires: 30d / 12h / never or an ISO date
              </label>
              <input
                id="Nodes-edit-mint-exp"
                type="text"
                value={editMintExpires}
                onChange={(e) => setEditMintExpires(e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setEditMintTarget(null)} className="btn-secondary">
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={editMintSaving}>
                {editMintSaving ? 'Saving…' : 'Save'}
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
            void handleReset(resetChoice);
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
