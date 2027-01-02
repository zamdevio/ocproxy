import { type FormEvent, useEffect, useMemo, useState } from 'react';
import { type PolicyRule, api } from '../api';
import { type Column, DataTable, Pager, pageSlice } from '../components/DataTable';
import { Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { EntityPicker, isPickedEntity } from '../components/EntityPicker';
import { LoadingBlock } from '../components/LoadingBlock';
import { ModelAllowlistPicker } from '../components/ModelAllowlistPicker';
import { PageHeader } from '../components/PageHeader';
import { ProviderIcon } from '../components/ProviderIcon';
import { ProviderPicker } from '../components/ProviderPicker';
import { QueryError } from '../components/QueryError';
import { RowMenu } from '../components/RowMenu';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { useModelCatalog } from '../lib/useModelCatalog';
import { usePageQuery } from '../usePageQuery';
import { RulesPanel } from './PolicyRules';

type PolicyTab = 'rules' | 'tokens' | 'providers' | 'nodes';

const TABS: { id: PolicyTab; label: string }[] = [
  { id: 'rules', label: 'Rules' },
  { id: 'tokens', label: 'Tokens' },
  { id: 'providers', label: 'Providers' },
  { id: 'nodes', label: 'Nodes' },
];

function parseDeepLink(): { tab: PolicyTab; name: string } {
  const hash = window.location.hash.replace(/^#\/?/, '');
  const query = hash.includes('?') ? hash.slice(hash.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const type = params.get('type') ?? params.get('tab');
  const name = params.get('name') ?? '';
  if (type === 'token' || type === 'tokens') return { tab: 'tokens', name };
  if (type === 'provider' || type === 'providers' || type === 'upstream' || type === 'upstreams')
    return { tab: 'providers', name };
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

async function fetchPoliciesBundle() {
  const [res, modelRes] = await Promise.all([api.getPolicies(), api.getModels()]);
  const raw = modelRes?.models ?? {};
  const models = [
    ...new Set(
      Object.values(raw as Record<string, unknown>).flatMap((ids) =>
        Array.isArray(ids) ? ids.map((item) => String(item)).filter((id) => id.length > 0) : [],
      ),
    ),
  ].sort();
  return {
    policies: {
      ...(res && typeof res === 'object' ? res : {}),
      rules: Array.isArray(res?.rules) ? res.rules : [],
      clients: Array.isArray(res?.clients) ? res.clients : [],
      upstreams: Array.isArray(res?.upstreams) ? res.upstreams : [],
      nodes: Array.isArray(res?.nodes) ? res.nodes : [],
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
  const { data: bundle, isLoading, error, invalidate, refetch } = usePageQuery('policies', fetchPoliciesBundle);
  const data = bundle?.policies;
  const models = bundle?.models ?? [];
  const [tab, setTab] = useState<PolicyTab>(initial.tab);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [focusName, setFocusName] = useState(initial.name);

  const [createOpen, setCreateOpen] = useState(false);
  const [editClient, setEditClient] = useState<any | null>(null);
  const [editUpstream, setEditUpstream] = useState<any | null>(null);
  const [editNode, setEditNode] = useState<any | null>(null);

  const [clientName, setClientName] = useState('');
  const [clientRpm, setClientRpm] = useState('');
  const [clientAllow, setClientAllow] = useState<string[]>([]);
  const [clientMaxBody, setClientMaxBody] = useState('');
  const [clientExpires, setClientExpires] = useState('');
  const [clientUpstreams, setClientUpstreams] = useState<string[]>([]);
  const [clientToolsMode, setClientToolsMode] = useState('');
  const [saving, setSaving] = useState(false);

  const [upstreamName, setUpstreamName] = useState('');
  const [upstreamRpm, setUpstreamRpm] = useState('');
  const [upstreamConcurrency, setUpstreamConcurrency] = useState('');
  const [upstreamEnabled, setUpstreamEnabled] = useState(true);

  const [nodeName, setNodeName] = useState('');
  const [nodeCap, setNodeCap] = useState('150');
  const [nodeEnabled, setNodeEnabled] = useState(true);
  const [pendingToggle, setPendingToggle] = useState<string | null>(null);

  const { showToast } = useToast();
  const modelCatalog = useModelCatalog(tab === 'tokens');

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
        keywords: [...(c.upstreams ?? [])].filter(Boolean).map(String),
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

  const toggleUpstreamEnabled = async (name: string, enabled: boolean) => {
    const key = `provider:${name}`;
    if (pendingToggle) return;
    setPendingToggle(key);
    try {
      await api.setUpstreamPolicy(name, { enabled });
      reload();
      showToast(`${name} ${enabled ? 'enabled' : 'disabled'}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to toggle provider', 'error');
    } finally {
      setPendingToggle(null);
    }
  };

  const toggleNodeEnabled = async (name: string, enabled: boolean) => {
    const key = `node:${name}`;
    if (pendingToggle) return;
    setPendingToggle(key);
    try {
      await api.setNodePolicy(name, { enabled });
      reload();
      showToast(`${name} ${enabled ? 'enabled' : 'disabled'}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to toggle node', 'error');
    } finally {
      setPendingToggle(null);
    }
  };

  const selectTab = (next: PolicyTab) => {
    setTab(next);
    setFocusName('');
    writeDeepLink(next);
  };

  const openCreate = () => {
    if (tab === 'tokens') {
      const names = (data?.clients ?? []).map((c: any) => String(c.name));
      const name = pickEntityName(focusName, names);
      setClientRpm('');
      setClientAllow([]);
      setClientMaxBody('');
      setClientExpires('');
      setClientUpstreams([]);
      setClientToolsMode('');
      const existing = (data?.clients ?? []).find((c: any) => c.name === name);
      if (existing) fillClientForm(existing);
      else setClientName(name);
    } else if (tab === 'providers') {
      const names = (data?.upstreams ?? []).map((u: any) => String(u.name));
      const name = pickEntityName(focusName, names);
      setUpstreamRpm('');
      setUpstreamConcurrency('');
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
    setClientAllow([...(client.allowed_models ?? [])].map(String));
    setClientMaxBody(client.max_body_bytes != null ? String(client.max_body_bytes) : '');
    setClientExpires(client.expires_at && client.expires_at !== 'never' ? String(client.expires_at) : '');
    setClientUpstreams([...(client.upstreams ?? [])].map(String));
    setClientToolsMode(client.tools_mode ?? '');
  };

  const selectClient = (name: string) => {
    setClientName(name);
    const existing = (data?.clients ?? []).find((c: any) => c.name === name);
    if (existing) fillClientForm(existing);
  };

  const selectProvider = (name: string) => {
    setUpstreamName(name);
    const existing = (data?.upstreams ?? []).find((u: any) => u.name === name);
    if (existing) fillUpstreamForm(existing);
  };

  const selectNode = (name: string) => {
    setNodeName(name);
    const existing = (data?.nodes ?? []).find((n: any) => n.name === name);
    if (existing) fillNodeForm(existing);
  };

  const fillUpstreamForm = (upstream: any) => {
    setUpstreamName(upstream.name);
    setUpstreamRpm(upstream.rpm != null ? String(upstream.rpm) : '');
    setUpstreamConcurrency(upstream.concurrency != null ? String(upstream.concurrency) : '');
    setUpstreamEnabled(upstream.enabled !== false);
  };

  const fillNodeForm = (node: any) => {
    setNodeName(node.name);
    setNodeCap(String(node.softCap ?? 150));
    setNodeEnabled(node.enabled !== false);
  };

  const handleSaveClient = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!isPickedEntity(clientName, clientOptions)) {
      showToast('Pick an existing token', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.setTokenPolicy(clientName, {
        rpm: clientRpm.trim() ? Number(clientRpm) : null,
        allowed_models: clientAllow,
        max_body_bytes: clientMaxBody.trim() ? Number(clientMaxBody) : null,
        expires_at: clientExpires.trim() || 'never',
        upstreams: clientUpstreams,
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
    } finally {
      setSaving(false);
    }
  };

  const handleSaveUpstream = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!isPickedEntity(upstreamName, upstreamOptions)) {
      showToast('Pick an existing provider', 'error');
      return;
    }
    setSaving(true);
    try {
      await api.setUpstreamPolicy(upstreamName, {
        rpm: upstreamRpm.trim() ? Number(upstreamRpm) : null,
        concurrency: upstreamConcurrency.trim() ? Number(upstreamConcurrency) : null,
        enabled: upstreamEnabled,
      });
      setCreateOpen(false);
      setEditUpstream(null);
      writeDeepLink('providers', upstreamName);
      setFocusName(upstreamName);
      reload();
      showToast(`Provider policy updated for ${upstreamName}`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to update provider policy', 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveNode = async (e: FormEvent) => {
    e.preventDefault();
    if (saving) return;
    if (!isPickedEntity(nodeName, nodeOptions)) {
      showToast('Pick an existing node', 'error');
      return;
    }
    setSaving(true);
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
    } finally {
      setSaving(false);
    }
  };

  if (error && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Policies" description="Token, provider, node, and rule policy." />
        <QueryError error={error} onRetry={() => void refetch()} label="Could not load policies" />
      </div>
    );
  }
  if (isLoading && !data) {
    return <LoadingBlock label="Loading policies" />;
  }

  const rules: PolicyRule[] = data?.rules || [];
  const clients = data?.clients || [];
  const upstreams = data?.upstreams || [];
  const nodes = data?.nodes || [];

  const addLabel =
    tab === 'rules'
      ? 'Add Rule'
      : tab === 'tokens'
        ? 'Edit Token'
        : tab === 'providers'
          ? 'Edit Provider'
          : 'Edit Node';

  const openTokenPolicy = (c: any) => {
    fillClientForm(c);
    setEditClient(c);
    setCreateOpen(true);
    writeDeepLink('tokens', c.name);
    setFocusName(c.name);
  };

  const openProviderPolicy = (u: any) => {
    fillUpstreamForm(u);
    setEditUpstream(u);
    setCreateOpen(true);
    writeDeepLink('providers', u.name);
    setFocusName(u.name);
  };

  const openNodePolicy = (n: any) => {
    fillNodeForm(n);
    setEditNode(n);
    setCreateOpen(true);
    writeDeepLink('nodes', n.name);
    setFocusName(n.name);
  };

  const policyTokenColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Token',
      width: '26%',
      cellClass: 'font-semibold text-[var(--ink)] min-w-0 overflow-hidden',
      truncate: true,
      render: (c: any) => c.name,
    },
    {
      key: 'rpm',
      header: 'RPM',
      width: '10%',
      hideBelow: 'sm',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      render: (c: any) => (c.rpm != null ? c.rpm : '—'),
    },
    {
      key: 'models',
      header: 'Allowed models',
      width: '34%',
      truncate: true,
      cellClass: 'text-[var(--muted)]',
      render: (c: any) => (c.allowed_models ?? []).join(', ') || 'all',
    },
    {
      key: 'providers',
      header: 'Providers',
      width: '18%',
      hideBelow: 'md',
      truncate: true,
      render: (c: any) =>
        (c.upstreams ?? []).length > 0 ? (
          <span className="flex -space-x-1.5 items-center">
            {(c.upstreams ?? []).slice(0, 3).map((name: string) => (
              <span key={name} className="rounded-full ring-2 ring-[var(--surface)]" title={name}>
                <ProviderIcon name={name} size="xs" />
              </span>
            ))}
            {(c.upstreams ?? []).length > 3 ? (
              <span className="font-mono-data text-[10px] text-[var(--muted)] ml-1.5">
                +{(c.upstreams ?? []).length - 3}
              </span>
            ) : null}
          </span>
        ) : (
          <span className="text-[var(--muted)]">default</span>
        ),
    },
    {
      key: 'actions',
      header: '',
      width: '48px',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (c: any) => (
        <RowMenu
          label={`Actions for token ${c.name}`}
          items={[{ label: 'Edit policy', onSelect: () => openTokenPolicy(c) }]}
        />
      ),
    },
  ];

  const policyProviderColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Provider',
      width: '38%',
      cellClass: 'font-semibold text-[var(--ink)] min-w-0 overflow-hidden',
      render: (u: any) => (
        <span className="inline-flex items-center gap-2 min-w-0">
          <ProviderIcon name={u.name} size="sm" />
          <span className="truncate">
            {u.name}
            {u.type ? <span className="text-[var(--muted)] font-normal"> · {u.type}</span> : null}
          </span>
        </span>
      ),
    },
    {
      key: 'rpm',
      header: 'RPM',
      width: '15%',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      render: (u: any) => (u.rpm != null ? u.rpm : '—'),
    },
    {
      key: 'concurrency',
      header: 'Concurrency',
      width: '15%',
      hideBelow: 'md',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      render: (u: any) => (u.concurrency != null ? u.concurrency : '—'),
    },
    {
      key: 'enabled',
      header: 'Enabled',
      width: '20%',
      render: (u: any) => (
        <div className="inline-flex items-center gap-2 text-[var(--muted)]">
          <Toggle
            checked={u.enabled !== false}
            disabled={pendingToggle !== null}
            onChange={(next) => void toggleUpstreamEnabled(u.name, next)}
            label={`${u.name} enabled`}
          />
          <span className="text-[11px]">
            {pendingToggle === `provider:${u.name}` ? 'saving…' : u.enabled === false ? 'off' : 'on'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '48px',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (u: any) => (
        <RowMenu
          label={`Actions for provider ${u.name}`}
          items={[{ label: 'Edit policy', onSelect: () => openProviderPolicy(u) }]}
        />
      ),
    },
  ];

  const policyNodeColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Node',
      width: '32%',
      cellClass: 'font-semibold text-[var(--ink)] min-w-0 overflow-hidden',
      render: (n: any) => (
        <>
          {n.name}
          {n.label ? <span className="text-[var(--muted)] font-normal"> · {n.label}</span> : null}
        </>
      ),
    },
    {
      key: 'usage',
      header: 'Used today / cap',
      width: '36%',
      cellClass: 'text-[var(--muted)] min-w-0 overflow-hidden',
      render: (n: any) => {
        const cap = n.cap ?? n.softCap ?? 150;
        const used = n.usedToday ?? 0;
        const pct = cap > 0 ? Math.min(100, Math.round((used / cap) * 100)) : 0;
        return (
          <span className="inline-flex items-center gap-2 min-w-0">
            <span className="w-20 h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden shrink-0">
              <span
                className={`block h-full rounded-full ${pct >= 100 ? 'bg-[var(--danger)]' : pct >= 80 ? 'bg-[var(--warn)]' : 'bg-[var(--live)]'}`}
                style={{ width: `${pct}%` }}
              />
            </span>
            <span className="tabular-nums text-[11px]">
              {used} / {cap}
            </span>
          </span>
        );
      },
    },
    {
      key: 'enabled',
      header: 'Enabled',
      width: '16%',
      render: (n: any) => (
        <div className="inline-flex items-center gap-2 text-[var(--muted)]">
          <Toggle
            checked={n.enabled !== false}
            disabled={pendingToggle !== null}
            onChange={(next) => void toggleNodeEnabled(n.name, next)}
            label={`${n.name} enabled`}
          />
          <span className="text-[11px]">
            {pendingToggle === `node:${n.name}` ? 'saving…' : n.enabled === false ? 'off' : 'on'}
          </span>
        </div>
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '48px',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (n: any) => (
        <RowMenu
          label={`Actions for node ${n.name}`}
          items={[{ label: 'Edit policy', onSelect: () => openNodePolicy(n) }]}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Policies"
        description="One store, many doors. Start with a token RPM or an allow/deny rule; rule order matters."
        actions={
          <button type="button" onClick={openCreate} className="btn-primary shrink-0">
            {addLabel}
          </button>
        }
      />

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
        <RulesPanel
          rules={rules}
          tokenNames={clients.map((c: any) => String(c.name))}
          models={models}
          focusName={focusName}
          adding={createOpen}
          onAdd={openCreate}
          onAddClose={() => setCreateOpen(false)}
          onChanged={reload}
        />
      )}

      {tab === 'tokens' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)]">
            Token policy lives on the token record (`rpm`, model allow list, body cap, expires, providers). Same fields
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
            <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
              <DataTable
                columns={policyTokenColumns}
                rows={pageSlice(clients, page, pageSize)}
                rowKey={(c: any) => String(c.name)}
                rowClass={(c: any) => (focusName === c.name ? 'bg-[var(--accent)]/5' : '')}
                minWidth="640px"
              />
              <Pager
                page={page}
                pageSize={pageSize}
                total={clients.length}
                onPage={setPage}
                onPageSize={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
            </div>
          )}
        </>
      )}

      {tab === 'providers' && (
        <>
          <div className="p-4 bg-[var(--surface)] border border-[var(--rule)] rounded-md text-xs text-[var(--muted)]">
            Provider policy: rpm, concurrency. Same fields as `ocproxy policy provider set`.
          </div>
          {upstreams.length === 0 ? (
            <EmptyState
              title="No providers"
              description="Add a provider first."
              actionText="Open Providers"
              onAction={() => {
                window.location.hash = '#/providers';
              }}
            />
          ) : (
            <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
              <DataTable
                columns={policyProviderColumns}
                rows={pageSlice(upstreams, page, pageSize)}
                rowKey={(u: any) => String(u.name)}
                rowClass={(u: any) => (focusName === u.name ? 'bg-[var(--accent)]/5' : '')}
                minWidth="560px"
              />
              <Pager
                page={page}
                pageSize={pageSize}
                total={upstreams.length}
                onPage={setPage}
                onPageSize={(size) => {
                  setPageSize(size);
                  setPage(1);
                }}
              />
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
            <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
              <DataTable
                columns={policyNodeColumns}
                rows={pageSlice(nodes, page, pageSize)}
                rowKey={(n: any) => String(n.name)}
                rowClass={(n: any) => (focusName === n.name ? 'bg-[var(--accent)]/5' : '')}
                minWidth="520px"
              />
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
          )}
        </>
      )}

      <Dialog
        isOpen={createOpen && tab === 'tokens'}
        onClose={() => {
          setCreateOpen(false);
          setEditClient(null);
        }}
        title={editClient ? `Edit token policy · ${editClient.name}` : 'Edit token policy'}
      >
        <form onSubmit={handleSaveClient} className="space-y-4">
          <EntityPicker label="Token" options={clientOptions} value={clientName} onChange={selectClient} />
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
          <ModelAllowlistPicker
            providers={clientUpstreams}
            modelsByProvider={modelCatalog.modelsByProvider}
            selected={clientAllow}
            onChange={setClientAllow}
            loading={modelCatalog.modelsLoading}
            error={modelCatalog.modelsError}
          />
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
          <ProviderPicker
            options={modelCatalog.options}
            selected={clientUpstreams}
            onChange={setClientUpstreams}
            loading={modelCatalog.upstreamsLoading}
            error={modelCatalog.upstreamsError}
            emptyNote="Pick at least one provider; a token with none fails every request."
          />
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
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Dialog>

      <Dialog
        isOpen={createOpen && tab === 'providers'}
        onClose={() => {
          setCreateOpen(false);
          setEditUpstream(null);
        }}
        title={editUpstream ? `Edit provider policy · ${editUpstream.name}` : 'Edit provider policy'}
      >
        <form onSubmit={handleSaveUpstream} className="space-y-4">
          <EntityPicker label="Provider" options={upstreamOptions} value={upstreamName} onChange={selectProvider} />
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
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Toggle checked={upstreamEnabled} onChange={setUpstreamEnabled} label="Enabled" />
            Enabled
          </div>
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
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Save'}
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
          <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
            <Toggle checked={nodeEnabled} onChange={setNodeEnabled} label="Enabled in pool" />
            Enabled in pool
          </div>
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
            <button type="submit" disabled={saving} className="btn-primary">
              {saving ? 'Saving…' : 'Save'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  );
}
