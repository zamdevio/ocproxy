import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { EntityPicker, isPickedEntity } from '../components/EntityPicker';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageQuery } from '../usePageQuery';

type PolicyTab = 'rules' | 'tokens' | 'upstreams' | 'nodes';

const TABS: { id: PolicyTab; label: string }[] = [
  { id: 'rules', label: 'Rules' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'upstreams', label: 'Upstreams' },
  { id: 'nodes', label: 'Nodes' },
];

function parseDeepLink(): { tab: PolicyTab; name: string } {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const type = params.get('type') ?? params.get('tab');
  const name = params.get('name') ?? '';
  if (type === 'token' || type === 'tokens' || type === 'client' || type === 'clients') return { tab: 'tokens', name };
  if (type === 'upstream' || type === 'upstreams') return { tab: 'upstreams', name };
  if (type === 'node' || type === 'nodes') return { tab: 'nodes', name };
  if (type === 'rule' || type === 'rules') return { tab: 'rules', name };
  return { tab: 'rules', name: '' };
}

function writeDeepLink(tab: PolicyTab, name?: string) {
  const params = new URLSearchParams();
  params.set('type', tab);
  if (name) params.set('name', name);
  const next = `#/policies?${params.toString()}`;
  if (window.location.hash !== next) window.location.hash = next;
}

function csvList(value: string): string[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

async function fetchPoliciesBundle() {
  const [res, modelRes, upstreamRes, nodesRes] = await Promise.all([
    api.getPolicies(),
    api.getModels().catch(() => null),
    api.getUpstreams().catch(() => null),
    api.getNodes().catch(() => null),
  ]);
  // `/api/models` is `{ models: { [upstream]: string[] } }`; older servers sent an array.
  const raw = modelRes?.models ?? modelRes;
  const list: unknown[] = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>).flatMap((ids) => (Array.isArray(ids) ? ids : []))
      : [];
  const models = [
    ...new Set(
      list.map((item: any) => String(item?.id ?? item?.name ?? item ?? '')).filter((id: string) => id.length > 0),
    ),
  ].sort();

  // Prefer policy-board payloads; fall back to entity APIs so pickers work on older servers too.
  let upstreams = Array.isArray(res?.upstreams) ? res.upstreams : [];
  if (upstreams.length === 0) {
    const raw = Array.isArray(upstreamRes?.upstreams) ? upstreamRes.upstreams : [];
    upstreams = raw.map((u: any) => ({
      name: u.name,
      type: u.cfg?.type ?? u.type,
      base_url: u.cfg?.base_url ?? u.baseUrl ?? null,
      rpm: u.cfg?.rate_limit?.requests_per_minute ?? null,
      concurrency: u.cfg?.concurrency ?? null,
      weight: u.cfg?.weight ?? null,
      enabled: u.cfg?.enabled !== false && u.enabled !== false,
      builtin: Boolean(u.builtin),
      default: Boolean(u.default),
    }));
  }

  let nodes = Array.isArray(res?.nodes) ? res.nodes : [];
  if (nodes.length === 0 && nodesRes && typeof nodesRes === 'object') {
    const raw = Array.isArray(nodesRes.nodes) ? nodesRes.nodes : Array.isArray(nodesRes) ? nodesRes : [];
    nodes = raw.map((n: any) => ({
      name: n.name,
      softCap: n.softCap ?? 150,
      enabled: n.enabled !== false,
      usedToday: n.usedToday ?? 0,
      label: n.label ?? null,
      url: n.url,
    }));
  }

  return {
    policies: {
      ...(res && typeof res === 'object' ? res : {}),
      rules: Array.isArray(res?.rules) ? res.rules : [],
      clients: Array.isArray(res?.clients) ? res.clients : [],
      upstreams,
      nodes,
    },
    models,
  };
}

/** Prefer deep-link / focus name when it exists; otherwise sole item; else empty. */
function pickEntityName(preferred: string, names: string[]): string {
  if (preferred && names.includes(preferred)) return preferred;
  if (names.length === 1) return names[0] as string;
  return '';
}

export function PoliciesView() {
  const initial = parseDeepLink();
  const { data: bundle, isLoading, invalidate } = usePageQuery('policies', fetchPoliciesBundle);
  const data = bundle?.policies;
  const models = bundle?.models ?? [];
  const [tab, setTab] = useState<PolicyTab>(initial.tab);
  const [focusName, setFocusName] = useState(initial.name);

  const [createOpen, setCreateOpen] = useState(false);
  const [editClient, setEditClient] = useState<any | null>(null);
  const [editUpstream, setEditUpstream] = useState<any | null>(null);
  const [editNode, setEditNode] = useState<any | null>(null);

  const [action, setAction] = useState<'allow' | 'deny' | 'limit'>('allow');
  const [clientGlob, setClientGlob] = useState('*');
  const [modelGlob, setModelGlob] = useState('*');
  const [rpm, setRpm] = useState('');
  const [maxOutput, setMaxOutput] = useState('');

  const [clientName, setClientName] = useState('');
  const [clientRpm, setClientRpm] = useState('');
  const [clientAllow, setClientAllow] = useState('');
  const [clientDeny, setClientDeny] = useState('');
  const [clientMaxBody, setClientMaxBody] = useState('');
  const [clientExpires, setClientExpires] = useState('');
  const [clientUpstreams, setClientUpstreams] = useState('');
  const [clientToolsMode, setClientToolsMode] = useState('');

  const [upstreamName, setUpstreamName] = useState('');
  const [upstreamRpm, setUpstreamRpm] = useState('');
  const [upstreamConcurrency, setUpstreamConcurrency] = useState('');
  const [upstreamWeight, setUpstreamWeight] = useState('');
  const [upstreamEnabled, setUpstreamEnabled] = useState(true);

  const [nodeName, setNodeName] = useState('');
  const [nodeCap, setNodeCap] = useState('150');
  const [nodeEnabled, setNodeEnabled] = useState(true);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const { showToast } = useToast();

  const reload = () => invalidate();

  useEffect(() => {
    const onHash = () => {
      const link = parseDeepLink();
      setTab(link.tab);
      setFocusName(link.name);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const clientOptions = useMemo(
    () =>
      (data?.clients ?? []).map((c: any) => ({
        value: String(c.name),
        hint: c.rpm ? `${c.rpm} rpm` : 'no rpm',
        keywords: [c.protocol, ...(c.scopes ?? []), ...(c.upstreams ?? [])].filter(Boolean).map(String),
      })),
    [data],
  );
  const upstreamOptions = useMemo(
    () =>
      (data?.upstreams ?? []).map((u: any) => ({
        value: String(u.name),
        hint: [u.type, u.base_url, u.rpm ? `${u.rpm} rpm` : null].filter(Boolean).join(' · '),
        keywords: [u.type, u.base_url, u.name].filter(Boolean).map(String),
      })),
    [data],
  );
  const nodeOptions = useMemo(
    () =>
      (data?.nodes ?? []).map((n: any) => ({
        value: String(n.name),
        hint: `cap ${n.softCap ?? 150}${n.enabled === false ? ' · disabled' : ''}`,
        keywords: [n.url, n.label].filter(Boolean).map(String),
      })),
    [data],
  );
  const modelOptions = useMemo(() => models.map((id: string) => ({ value: id, keywords: [id] })), [models]);

  const toggleUpstreamEnabled = async (name: string, enabled: boolean) => {
    try {
      await api.setUpstreamPolicy(name, { enabled });
      reload();
      showToast(`${name} ${enabled ? 'enabled' : 'disabled'}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to toggle upstream', 'error');
    }
  };

  const toggleNodeEnabled = async (name: string, enabled: boolean) => {
    try {
      await api.setNodePolicy(name, { enabled });
      reload();
      showToast(`${name} ${enabled ? 'enabled' : 'disabled'}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to toggle node', 'error');
    }
  };

  const selectTab = (next: PolicyTab) => {
    setTab(next);
    setFocusName('');
    writeDeepLink(next);
  };

  const openCreate = () => {
    if (tab === 'rules') {
      setClientGlob('*');
      setModelGlob('*');
      setAction('allow');
      setRpm('');
      setMaxOutput('');
    } else if (tab === 'tokens') {
      const names = (data?.clients ?? []).map((c: any) => String(c.name));
      const name = pickEntityName(focusName, names);
      setClientRpm('');
      setClientAllow('');
      setClientDeny('');
      setClientMaxBody('');
      setClientExpires('');
      setClientUpstreams('');
      setClientToolsMode('');
      const existing = (data?.clients ?? []).find((c: any) => c.name === name);
      if (existing) fillClientForm(existing);
      else setClientName(name);
    } else if (tab === 'upstreams') {
      const names = (data?.upstreams ?? []).map((u: any) => String(u.name));
      const name = pickEntityName(focusName, names);
      setUpstreamRpm('');
      setUpstreamConcurrency('');
      setUpstreamWeight('');
      setUpstreamEnabled(true);
      const existing = (data?.upstreams ?? []).find((u: any) => u.name === name);
      if (existing) fillUpstreamForm(existing);
      else setUpstreamName(name);
    } else {
      const names = (data?.nodes ?? []).map((n: any) => String(n.name));
      const name = pickEntityName(focusName, names);
      setNodeCap('150');
      setNodeEnabled(true);
      const existing = (data?.nodes ?? []).find((n: any) => n.name === name);
      if (existing) fillNodeForm(existing);
      else setNodeName(name);
    }
    setCreateOpen(true);
  };

  const fillClientForm = (client: any) => {
    setClientName(client.name);
    setClientRpm(client.rpm != null ? String(client.rpm) : '');
    setClientAllow((client.allowed_models ?? []).join(', '));
    setClientDeny((client.denied_models ?? []).join(', '));
    setClientMaxBody(client.max_body_bytes != null ? String(client.max_body_bytes) : '');
    setClientExpires(client.expires_at && client.expires_at !== 'never' ? String(client.expires_at) : '');
    setClientUpstreams((client.upstreams ?? []).join(', '));
    setClientToolsMode(client.tools_mode ?? '');
  };

  const fillUpstreamForm = (upstream: any) => {
    setUpstreamName(upstream.name);
    setUpstreamRpm(upstream.rpm != null ? String(upstream.rpm) : '');
    setUpstreamConcurrency(upstream.concurrency != null ? String(upstream.concurrency) : '');
    setUpstreamWeight(upstream.weight != null ? String(upstream.weight) : '');
    setUpstreamEnabled(upstream.enabled !== false);
  };

  const fillNodeForm = (node: any) => {
    setNodeName(node.name);
    setNodeCap(String(node.softCap ?? 150));
    setNodeEnabled(node.enabled !== false);
  };

  const handleCreateRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPickedEntity(clientGlob, clientOptions, true) || !isPickedEntity(modelGlob, modelOptions, true)) {
      showToast('Pick a token and a model from the list (or *)', 'error');
      return;
    }
    if (action === 'limit' && !(Number.parseInt(rpm) > 0) && !(Number.parseInt(maxOutput) > 0)) {
      showToast('A limit rule needs RPM, max output tokens, or both', 'error');
      return;
    }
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
                ...(Number.parseInt(rpm) > 0 ? { rpm: Number.parseInt(rpm) } : {}),
                ...(Number.parseInt(maxOutput) > 0 ? { max_output_tokens: Number.parseInt(maxOutput) } : {}),
              }
            : undefined,
      });
      setCreateOpen(false);
      reload();
      showToast('Policy rule added', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to add policy', 'error');
    }
  };

  const handleSaveClient = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPickedEntity(clientName, clientOptions)) {
      showToast('Pick an existing token', 'error');
      return;
    }
    try {
      await api.setTokenPolicy(clientName, {
        rpm: clientRpm.trim() ? Number(clientRpm) : null,
        allowed_models: csvList(clientAllow),
        denied_models: csvList(clientDeny),
        max_body_bytes: clientMaxBody.trim() ? Number(clientMaxBody) : null,
        expires_at: clientExpires.trim() || 'never',
        upstreams: csvList(clientUpstreams),
        tools_mode: clientToolsMode || null,
      });
      setCreateOpen(false);
      setEditClient(null);
      writeDeepLink('tokens', clientName);
      setFocusName(clientName);
      reload();
      showToast(`Token policy updated for ${clientName}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update token policy', 'error');
    }
  };

  const handleSaveUpstream = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPickedEntity(upstreamName, upstreamOptions)) {
      showToast('Pick an existing upstream', 'error');
      return;
    }
    try {
      await api.setUpstreamPolicy(upstreamName, {
        rpm: upstreamRpm.trim() ? Number(upstreamRpm) : null,
        concurrency: upstreamConcurrency.trim() ? Number(upstreamConcurrency) : null,
        weight: upstreamWeight.trim() ? Number(upstreamWeight) : null,
        enabled: upstreamEnabled,
      });
      setCreateOpen(false);
      setEditUpstream(null);
      writeDeepLink('upstreams', upstreamName);
      setFocusName(upstreamName);
      reload();
      showToast(`Upstream policy updated for ${upstreamName}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update upstream policy', 'error');
    }
  };

  const handleSaveNode = async (e: FormEvent) => {
    e.preventDefault();
    if (!isPickedEntity(nodeName, nodeOptions)) {
      showToast('Pick an existing node', 'error');
      return;
    }
    try {
      await api.setNodePolicy(nodeName, {
        softCap: Math.max(1, Number(nodeCap) || 150),
        enabled: nodeEnabled,
      });
      setCreateOpen(false);
      setEditNode(null);
      writeDeepLink('nodes', nodeName);
      setFocusName(nodeName);
      reload();
      showToast(`Node soft cap updated for ${nodeName}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update node policy', 'error');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await api.deletePolicy(id);
      reload();
      showToast('Policy rule removed', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to remove policy', 'error');
    }
  };

  if (isLoading && !data) {
    return <LoadingBlock label="Loading policies" />;
  }

  const rules = data?.rules || [];
  const clients = data?.clients || [];
  const upstreams = data?.upstreams || [];
  const nodes = data?.nodes || [];

  const addLabel =
    tab === 'rules'
      ? 'Add Rule'
      : tab === 'tokens'
        ? 'Edit Token'
        : tab === 'upstreams'
          ? 'Edit Upstream'
          : 'Edit Node';

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)] gap-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Policies</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            One store, many doors. Start with a token RPM or an allow/deny rule; rule order matters.
          </p>
        </div>
        <button type="button" onClick={openCreate} className="btn-primary shrink-0">
          {addLabel}
        </button>
      </div>

      <div className="flex flex-wrap gap-1 p-1 rounded-md border border-[var(--rule)] bg-[var(--surface-2)] w-fit">
        {TABS.map((item) => (
          <button
            type="button"
            key={item.id}
            onClick={() => selectTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-[4px] transition-colors ${
              tab === item.id
                ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                : 'text-[var(--muted)] hover:text-[var(--ink)]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'rules' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)] flex items-center justify-between gap-4">
            <span>
              Order matters: ocproxy evaluates rules top to bottom. First match decides allow, rate-limit, or deny.
            </span>
            <span className="font-mono-data shrink-0">{rules.length} active</span>
          </div>
          {rules.length === 0 ? (
            <EmptyState
              title="No policy rules configured"
              description="Add routing policies to enforce rate limits, allowlists, or blocklists."
              actionText="Add Rule"
              onAction={openCreate}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                    <th className="py-3 px-3 font-semibold">ID</th>
                    <th className="py-3 px-3 font-semibold">Action</th>
                    <th className="py-3 px-3 font-semibold">Token</th>
                    <th className="py-3 px-3 font-semibold">Model</th>
                    <th className="py-3 px-3 font-semibold">Limits</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)] font-mono-data">
                  {rules.map((r: any) => {
                    const highlighted =
                      focusName &&
                      (r.id === focusName ||
                        r.match?.model === focusName ||
                        (focusName !== '*' && String(r.match?.model ?? '').includes(focusName)));
                    return (
                      <tr
                        key={r.id}
                        className={`hover:bg-[var(--surface-2)] transition-colors ${
                          highlighted ? 'bg-[var(--accent)]/5' : ''
                        }`}
                      >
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
                          {r.limit ? `${r.limit.rpm ?? '—'} rpm · ${r.limit.max_output_tokens ?? '—'} tokens` : '—'}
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
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'tokens' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)]">
            Token policy lives on the token record (`rpm`, model allow/deny, body cap, expires, upstreams). Same fields
            as `ocproxy policy token set`.
          </div>
          {clients.length === 0 ? (
            <EmptyState
              title="No API tokens"
              description="Create a token first, then set its policy here."
              actionText="Open API Tokens"
              onAction={() => {
                window.location.hash = '#/tokens';
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                    <th className="py-3 px-3 font-semibold">Token</th>
                    <th className="py-3 px-3 font-semibold text-right">RPM</th>
                    <th className="py-3 px-3 font-semibold">Allow / Deny</th>
                    <th className="py-3 px-3 font-semibold">Upstreams</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)] font-mono-data">
                  {clients.map((c: any) => (
                    <tr
                      key={c.name}
                      className={`hover:bg-[var(--surface-2)] transition-colors ${
                        focusName === c.name ? 'bg-[var(--accent)]/5' : ''
                      }`}
                    >
                      <td className="py-3 px-3 font-semibold text-[var(--ink)]">{c.name}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                        {c.rpm != null ? c.rpm : '—'}
                      </td>
                      <td className="py-3 px-3 text-[var(--muted)] truncate max-w-xs">
                        allow {(c.allowed_models ?? []).join(', ') || '∗'} · deny{' '}
                        {(c.denied_models ?? []).join(', ') || '—'}
                      </td>
                      <td className="py-3 px-3 text-[var(--muted)] truncate max-w-xs">
                        {(c.upstreams ?? []).join(', ') || 'default'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          className="btn-secondary text-[11px] py-1 px-2"
                          onClick={() => {
                            fillClientForm(c);
                            setEditClient(c);
                            setCreateOpen(true);
                            writeDeepLink('tokens', c.name);
                            setFocusName(c.name);
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'upstreams' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)]">
            Upstream policy: rpm, concurrency, weight. Same fields as `ocproxy policy upstream set`.
          </div>
          {upstreams.length === 0 ? (
            <EmptyState
              title="No upstreams"
              description="Add an upstream provider first."
              actionText="Open Upstreams"
              onAction={() => {
                window.location.hash = '#/upstreams';
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                    <th className="py-3 px-3 font-semibold">Upstream</th>
                    <th className="py-3 px-3 font-semibold text-right">RPM</th>
                    <th className="py-3 px-3 font-semibold text-right">Concurrency</th>
                    <th className="py-3 px-3 font-semibold text-right">Weight</th>
                    <th className="py-3 px-3 font-semibold">Enabled</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)] font-mono-data">
                  {upstreams.map((u: any) => (
                    <tr
                      key={u.name}
                      className={`hover:bg-[var(--surface-2)] transition-colors ${
                        focusName === u.name ? 'bg-[var(--accent)]/5' : ''
                      }`}
                    >
                      <td className="py-3 px-3 font-semibold text-[var(--ink)]">
                        {u.name}
                        {u.type ? <span className="text-[var(--muted)] font-normal"> · {u.type}</span> : null}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                        {u.rpm != null ? u.rpm : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                        {u.concurrency != null ? u.concurrency : '—'}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                        {u.weight != null ? u.weight : '—'}
                      </td>
                      <td className="py-3 px-3">
                        <label className="inline-flex items-center gap-2 text-[var(--muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={u.enabled !== false}
                            onChange={(e) => void toggleUpstreamEnabled(u.name, e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span className="text-[11px]">{u.enabled === false ? 'off' : 'on'}</span>
                        </label>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          className="btn-secondary text-[11px] py-1 px-2"
                          onClick={() => {
                            fillUpstreamForm(u);
                            setEditUpstream(u);
                            setCreateOpen(true);
                            writeDeepLink('upstreams', u.name);
                            setFocusName(u.name);
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {tab === 'nodes' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)]">
            Node soft daily cap (`softCap`) lives on the node record. Probe/wake stay on the Nodes page.
          </div>
          {nodes.length === 0 ? (
            <EmptyState
              title="No nodes"
              description="Register a worker node first, then set its soft cap here."
              actionText="Open Nodes"
              onAction={() => {
                window.location.hash = '#/nodes';
              }}
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                    <th className="py-3 px-3 font-semibold">Node</th>
                    <th className="py-3 px-3 font-semibold text-right">Soft cap</th>
                    <th className="py-3 px-3 font-semibold text-right">Used today</th>
                    <th className="py-3 px-3 font-semibold">Enabled</th>
                    <th className="py-3 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--rule)] font-mono-data">
                  {nodes.map((n: any) => (
                    <tr
                      key={n.name}
                      className={`hover:bg-[var(--surface-2)] transition-colors ${
                        focusName === n.name ? 'bg-[var(--accent)]/5' : ''
                      }`}
                    >
                      <td className="py-3 px-3 font-semibold text-[var(--ink)]">
                        {n.name}
                        {n.label ? <span className="text-[var(--muted)] font-normal"> · {n.label}</span> : null}
                      </td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">{n.softCap ?? 150}</td>
                      <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">{n.usedToday ?? 0}</td>
                      <td className="py-3 px-3">
                        <label className="inline-flex items-center gap-2 text-[var(--muted)] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={n.enabled !== false}
                            onChange={(e) => void toggleNodeEnabled(n.name, e.target.checked)}
                            className="accent-[var(--accent)]"
                          />
                          <span className="text-[11px]">{n.enabled === false ? 'off' : 'on'}</span>
                        </label>
                      </td>
                      <td className="py-3 px-3 text-right">
                        <button
                          type="button"
                          className="btn-secondary text-[11px] py-1 px-2"
                          onClick={() => {
                            fillNodeForm(n);
                            setEditNode(n);
                            setCreateOpen(true);
                            writeDeepLink('nodes', n.name);
                            setFocusName(n.name);
                          }}
                        >
                          Edit
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      <Dialog
        isOpen={createOpen && tab === 'rules'}
        onClose={() => setCreateOpen(false)}
        title="Add Routing Policy Rule"
      >
        <form onSubmit={handleCreateRule} className="space-y-4">
          <div>
            <label htmlFor="Policies-action" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Action
            </label>
            <select
              id="Policies-action"
              value={action}
              onChange={(e: any) => setAction(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              <option value="allow">Allow</option>
              <option value="limit">Limit (Rate / Tokens)</option>
              <option value="deny">Deny</option>
            </select>
          </div>
          <EntityPicker
            label="Token match"
            options={clientOptions}
            value={clientGlob}
            onChange={setClientGlob}
            allowAny
            placeholder="Pick token or *"
          />
          <EntityPicker
            label="Model match"
            options={modelOptions}
            value={modelGlob}
            onChange={setModelGlob}
            allowAny
            placeholder="Pick model or *"
          />
          {action === 'limit' && (
            <>
              <div>
                <label htmlFor="Policies-rpm" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Max Requests Per Minute (RPM)
                </label>
                <input
                  id="Policies-rpm"
                  type="number"
                  min={1}
                  placeholder="no limit"
                  value={rpm}
                  onChange={(e) => setRpm(e.target.value)}
                  className="w-full font-mono-data"
                />
              </div>
              <div>
                <label htmlFor="Policies-max-out" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
                  Max Output Tokens
                </label>
                <input
                  id="Policies-max-out"
                  type="number"
                  min={1}
                  placeholder="no cap"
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

      <Dialog
        isOpen={createOpen && tab === 'tokens'}
        onClose={() => {
          setCreateOpen(false);
          setEditClient(null);
        }}
        title={editClient ? `Edit token policy · ${editClient.name}` : 'Edit token policy'}
      >
        <form onSubmit={handleSaveClient} className="space-y-4">
          <EntityPicker label="Token" options={clientOptions} value={clientName} onChange={setClientName} />
          <div>
            <label htmlFor="Policies-client-rpm" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              RPM (blank clears)
            </label>
            <input
              id="Policies-client-rpm"
              type="number"
              value={clientRpm}
              onChange={(e) => setClientRpm(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-client-allow" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Allowed models (comma-separated)
            </label>
            <input
              id="Policies-client-allow"
              type="text"
              value={clientAllow}
              onChange={(e) => setClientAllow(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-client-deny" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Denied models (comma-separated)
            </label>
            <input
              id="Policies-client-deny"
              type="text"
              value={clientDeny}
              onChange={(e) => setClientDeny(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-client-body" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Max body bytes
            </label>
            <input
              id="Policies-client-body"
              type="number"
              value={clientMaxBody}
              onChange={(e) => setClientMaxBody(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-client-tools" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Free-lane tools mode
            </label>
            <select
              id="Policies-client-tools"
              value={clientToolsMode}
              onChange={(e) => setClientToolsMode(e.target.value)}
              className="w-full font-mono-data"
            >
              <option value="">default ({data?.tools_mode ?? 'merge'})</option>
              <option value="merge">merge (CLI roster + client tools)</option>
              <option value="template">template (CLI roster only; chat clients)</option>
              <option value="client">client (client tools only)</option>
            </select>
            <p className="text-[11px] text-[var(--muted)] mt-1">
              If the free gate rejects the tools this token's app sends (inspector "gate" badge), template avoids it but
              the app's own tools can't be called.
            </p>
          </div>
          <div>
            <label htmlFor="Policies-client-exp" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Expires: never, a date, or 30d / 12h / 30m (blank = never)
            </label>
            <input
              id="Policies-client-exp"
              type="text"
              value={clientExpires}
              onChange={(e) => setClientExpires(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-client-up" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Upstreams (comma-separated names)
            </label>
            <input
              id="Policies-client-up"
              type="text"
              value={clientUpstreams}
              onChange={(e) => setClientUpstreams(e.target.value)}
              className="w-full font-mono-data"
              placeholder={upstreamOptions.map((u: { value: string }) => u.value).join(', ')}
            />
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setEditClient(null);
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        isOpen={createOpen && tab === 'upstreams'}
        onClose={() => {
          setCreateOpen(false);
          setEditUpstream(null);
        }}
        title={editUpstream ? `Edit upstream policy · ${editUpstream.name}` : 'Edit upstream policy'}
      >
        <form onSubmit={handleSaveUpstream} className="space-y-4">
          <EntityPicker label="Upstream" options={upstreamOptions} value={upstreamName} onChange={setUpstreamName} />
          <div>
            <label htmlFor="Policies-up-rpm" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              RPM
            </label>
            <input
              id="Policies-up-rpm"
              type="number"
              value={upstreamRpm}
              onChange={(e) => setUpstreamRpm(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-up-conc" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Concurrency
            </label>
            <input
              id="Policies-up-conc"
              type="number"
              value={upstreamConcurrency}
              onChange={(e) => setUpstreamConcurrency(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Policies-up-weight" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Weight
            </label>
            <input
              id="Policies-up-weight"
              type="number"
              value={upstreamWeight}
              onChange={(e) => setUpstreamWeight(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <input
              type="checkbox"
              checked={upstreamEnabled}
              onChange={(e) => setUpstreamEnabled(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Enabled
          </label>
          <div className="flex justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setEditUpstream(null);
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        isOpen={createOpen && tab === 'nodes'}
        onClose={() => {
          setCreateOpen(false);
          setEditNode(null);
        }}
        title={editNode ? `Edit node soft cap · ${editNode.name}` : 'Edit node soft cap'}
      >
        <form onSubmit={handleSaveNode} className="space-y-4">
          <EntityPicker
            label="Node"
            options={nodeOptions}
            value={nodeName}
            onChange={setNodeName}
            placeholder={nodeOptions.length ? 'Pick a registered node' : 'No nodes loaded — Refresh'}
            emptyLabel={nodeOptions.length === 0 ? 'No nodes registered.' : 'No matches.'}
          />
          <div>
            <label htmlFor="Policies-node-cap" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Soft daily cap
            </label>
            <input
              id="Policies-node-cap"
              type="number"
              min={1}
              value={nodeCap}
              onChange={(e) => setNodeCap(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <input
              type="checkbox"
              checked={nodeEnabled}
              onChange={(e) => setNodeEnabled(e.target.checked)}
              className="accent-[var(--accent)]"
            />
            Enabled in pool
          </label>
          <div className="flex justify-end gap-3 pt-4">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setEditNode(null);
              }}
              className="btn-secondary"
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save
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
