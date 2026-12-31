import { type FormEvent, useEffect, useState } from 'react';
import { type FormatEntry, type UpstreamHealth, api } from '../api';
import { ICON_BTN, ICON_BTN_GHOST, IconEdit, IconTest } from '../components/ActionIcons';
import { type Column, DataTable, Pager, pageSlice } from '../components/DataTable';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { FormatEditor, formatChips } from '../components/FormatEditor';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip, upstreamPolicySummary } from '../components/PolicyChip';
import { RowMenu } from '../components/RowMenu';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { useHashItem } from '../lib/useHashItem';
import { usePageRefresh } from '../usePageRefresh';
import { ProviderEditDialog } from './ProviderEdit';

const TYPE_LABELS: Record<string, string> = {
  'openai-compatible': 'openai-compatible (any OpenAI-style API: Ollama, vLLM, gateways)',
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google (Gemini)',
  'opencode-go': 'opencode-go',
  'opencode-console': 'opencode-console',
  'opencode-free': 'opencode-free',
};

export function ProvidersView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);

  const [name, setName] = useState('');
  const [type, setType] = useState('openai-compatible');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [formats, setFormats] = useState<FormatEntry[]>([]);
  const [headers, setHeaders] = useState<Array<{ id: string; name: string; value: string }>>([
    { id: 'header-0', name: '', value: '' },
  ]);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    name: string;
    rows: Array<{ time: string; action: string; detail: string }> | null;
  } | null>(null);
  const [defaultOpen, setDefaultOpen] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, UpstreamHealth>>({});
  const { showToast } = useToast();

  const loadUpstreams = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getUpstreams();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load providers', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUpstreams(false);
  }, []);

  usePageRefresh(() => loadUpstreams(true), 'providers');

  const providerNames: string[] = Array.isArray(data?.upstreams)
    ? data.upstreams.map((item: { name?: string }) => String(item?.name ?? '')).filter(Boolean)
    : [];
  useHashItem('providers', data !== null, (name) => {
    if (providerNames.includes(name)) setEditTarget(name);
  });

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      const custom: Record<string, string> = {};
      for (const header of headers) {
        if (header.name.trim()) custom[header.name.trim()] = header.value;
      }
      await api.createUpstream({
        name: name.trim(),
        type,
        base_url: baseUrl.trim() || undefined,
        api_key: apiKey.trim() || undefined,
        formats: formats.length ? formats : undefined,
        headers: Object.keys(custom).length ? custom : undefined,
      });
      setCreateOpen(false);
      setName('');
      setBaseUrl('');
      setApiKey('');
      setFormats([]);
      setHeaders([{ id: 'header-0', name: '', value: '' }]);
      loadUpstreams();
      showToast('Provider created successfully', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to create provider', 'error');
    }
  };

  const handleDefaultChoice = async (choice: string | null) => {
    const current = (data?.upstreams ?? []).find((u: any) => u.default)?.name ?? null;
    if (choice === current) {
      setDefaultOpen(false);
      return;
    }
    try {
      if (choice) await api.setDefaultUpstream(choice);
      else if (current) await api.clearDefaultUpstream(current);
      setDefaultOpen(false);
      loadUpstreams(true);
      showToast(
        choice
          ? `Default provider set to ${choice}`
          : 'No default provider: new tokens without providers get every enabled one',
        'success',
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to change the default provider', 'error');
    }
  };

  const handleTest = async (upstreamName: string) => {
    setTesting(upstreamName);
    try {
      const health = await api.testUpstream(upstreamName);
      setResults((prev) => ({ ...prev, [upstreamName]: health }));
      if (health.ok) showToast(`${upstreamName}: reachable, HTTP ${health.status} in ${health.ms}ms`, 'success');
      else showToast(`${upstreamName}: ${health.error ?? 'unreachable'} in ${health.ms}ms`, 'error');
    } catch (err: any) {
      showToast(err.message || 'Test failed', 'error');
    } finally {
      setTesting(null);
    }
  };

  const handleDelete = async (upstreamName: string) => {
    try {
      await api.deleteUpstream(upstreamName);
      loadUpstreams();
      showToast(`Provider ${upstreamName} deleted`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Cannot delete built-in provider', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading providers" />;
  }

  const upstreams = data?.upstreams || [];

  const providerColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Name',
      render: (u: any) => (
        <span className="font-semibold text-[var(--ink)] inline-flex items-center gap-2">
          <span>{u.name}</span>
          {u.default && <StatusChip tone="accent">default</StatusChip>}
        </span>
      ),
    },
    {
      key: 'id',
      header: 'ID',
      cellClass: 'font-mono-data text-[var(--muted)]',
      render: (u: any) => u.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, ''),
    },
    { key: 'type', header: 'Type', cellClass: 'text-[var(--muted)]', render: (u: any) => u.cfg?.type },
    {
      key: 'base_url',
      header: 'Base URL',
      truncate: true,
      cellClass: 'text-[var(--muted)]',
      title: (u: any) => u.base_url ?? '',
      render: (u: any) => u.base_url || '—',
    },
    {
      key: 'formats',
      header: 'Formats',
      render: (u: any) =>
        formatChips(u.formats ?? u.cfg?.formats).length ? (
          <span className="inline-flex flex-wrap gap-1">
            {formatChips(u.formats ?? u.cfg?.formats).map((entry) => (
              <span
                key={entry.type}
                title={`${entry.type}: ${entry.label}`}
                className={`chip ${
                  entry.probe === 'passed' ? 'chip-live' : entry.probe === 'failed' ? 'chip-danger' : 'chip-muted'
                } font-mono-data`}
              >
                {entry.type}
              </span>
            ))}
          </span>
        ) : (
          <span className="text-[var(--muted)]">—</span>
        ),
    },
    {
      key: 'status',
      header: 'Status',
      title: (u: any) => results[u.name]?.error ?? '',
      render: (u: any) => {
        const isEnabled = u.cfg?.enabled !== false;
        return (
          <span className="inline-flex items-center gap-2">
            <span className="relative flex h-2.5 w-2.5 items-center justify-center">
              {isEnabled ? (
                <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--live)]" />
              ) : (
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 border border-[var(--muted)]" />
              )}
            </span>
            <StatusChip tone={isEnabled ? 'live' : 'muted'}>{isEnabled ? 'Enabled' : 'Disabled'}</StatusChip>
            {results[u.name] ? (
              <span className={results[u.name]?.ok ? 'text-[var(--muted)]' : 'text-[var(--danger)]'}>
                {results[u.name]?.ok ? `${results[u.name]?.ms}ms` : 'unreachable'}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'policy',
      header: 'Policy',
      render: (u: any) => <PolicyChip type="providers" name={u.name} summary={upstreamPolicySummary(u.cfg ?? {})} />,
    },
    {
      key: 'kind',
      header: 'Kind',
      cellClass: 'text-[var(--muted)]',
      render: (u: any) => (u.builtin ? 'Built-in' : 'Custom'),
    },
    {
      key: 'actions',
      header: 'Actions',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (u: any) => {
        const isEnabled = u.cfg?.enabled !== false;
        return (
          <div className="inline-flex items-center gap-2">
            <button
              type="button"
              onClick={() => setEditTarget(u.name)}
              title={`Edit ${u.name}`}
              aria-label={`Edit ${u.name}`}
              className={ICON_BTN}
            >
              <IconEdit />
            </button>
            <button
              type="button"
              disabled={testing === u.name}
              aria-label={testing === u.name ? `Testing ${u.name}` : `Test ${u.name}`}
              title={testing === u.name ? 'Testing…' : `Test ${u.name}`}
              onClick={() => handleTest(u.name)}
              className={testing === u.name ? ICON_BTN_GHOST : ICON_BTN}
            >
              <IconTest />
            </button>
            <RowMenu
              label={`More actions for ${u.name}`}
              items={[
                {
                  label: 'History',
                  onSelect: () => {
                    setHistory({ name: u.name, rows: null });
                    void api
                      .getAudit(u.name)
                      .then((res) => setHistory({ name: u.name, rows: [...res.audit].reverse() }))
                      .catch((err: any) => {
                        setHistory(null);
                        showToast(err.message || 'Failed to load history', 'error');
                      });
                  },
                },
                {
                  label: isEnabled ? 'Disable' : 'Enable',
                  onSelect: () => {
                    void api
                      .updateUpstream(u.name, { enabled: !isEnabled })
                      .then(() => {
                        showToast(`${u.name} ${isEnabled ? 'disabled' : 'enabled'}`, 'success');
                        void loadUpstreams(true);
                      })
                      .catch((err: any) => showToast(err.message || 'Could not update provider', 'error'));
                  },
                },
                ...(!u.builtin ? [{ label: 'Delete', danger: true, onSelect: () => setDeleteTarget(u.name) }] : []),
              ]}
            />
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Providers"
        description="Configure providers and route destinations."
        actions={
          <>
            <button
              type="button"
              onClick={() => setDefaultOpen(true)}
              disabled={upstreams.length === 0}
              className="btn-secondary"
            >
              Default
            </button>
            <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
              Add Provider
            </button>
          </>
        }
      />

      {upstreams.length === 0 ? (
        <EmptyState
          title="No providers configured"
          description="Add a provider like Anthropic, OpenAI, or a custom LLM gateway."
          actionText="Add Provider"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable
            columns={providerColumns}
            rows={pageSlice(upstreams, page, pageSize)}
            rowKey={(u: any) => u.name}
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

      {/* Create provider modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Provider">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Providers-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Provider Name
            </label>
            <input
              id="Providers-field-0"
              type="text"
              required
              placeholder="e.g. custom-llm, corporate-proxy"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Providers-field-id" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Model prefix ID (auto-derived from name)
            </label>
            <input
              id="Providers-field-id"
              type="text"
              readOnly
              value={name.toLowerCase().replace(/[^a-z0-9]/g, '')}
              placeholder="auto-generated"
              className="w-full font-mono-data opacity-75"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              Lowercase letters and digits only. Use <span className="font-mono-data">id:model</span> to target this
              provider when two providers share a model name.
            </p>
          </div>
          <div>
            <label htmlFor="Providers-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Type
            </label>
            <select
              id="Providers-field-1"
              value={type}
              onChange={(e) => setType(e.target.value)}
              className="w-full font-mono-data cursor-pointer"
            >
              {(data?.types ?? Object.keys(TYPE_LABELS)).map((name: string) => (
                <option key={name} value={name}>
                  {TYPE_LABELS[name] ?? name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="Providers-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Base URL (optional)
            </label>
            <input
              id="Providers-field-2"
              type="text"
              placeholder="https://api.openai.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Providers-field-3" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              API Key (password)
            </label>
            <input
              id="Providers-field-3"
              type="password"
              placeholder="sk-..."
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[var(--muted)]">Wire formats</span>
            <FormatEditor formats={formats} onChange={setFormats} disabled={!name.trim()} />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="block text-[12px] font-medium text-[var(--muted)]">Custom headers</span>
              <button
                type="button"
                className="btn-secondary text-[11px] py-1 px-2"
                onClick={() =>
                  setHeaders((prev) => [...prev, { id: `header-${Date.now()}-${prev.length}`, name: '', value: '' }])
                }
              >
                Add header
              </button>
            </div>
            {headers.map((header, index) => (
              <div key={header.id} className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <input
                  value={header.name}
                  placeholder="Header name"
                  className="font-mono-data"
                  onChange={(e) =>
                    setHeaders((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, name: e.target.value } : item)),
                    )
                  }
                />
                <input
                  value={header.value}
                  placeholder="Value"
                  className="font-mono-data"
                  onChange={(e) =>
                    setHeaders((prev) =>
                      prev.map((item, i) => (i === index ? { ...item, value: e.target.value } : item)),
                    )
                  }
                />
              </div>
            ))}
          </div>
          <div className="flex justify-end gap-3 pt-4">
            <button type="button" onClick={() => setCreateOpen(false)} className="btn-secondary">
              Cancel
            </button>
            <button type="submit" className="btn-primary">
              Save Provider
            </button>
          </div>
        </form>
      </Dialog>

      <DefaultUpstreamDialog
        isOpen={defaultOpen}
        upstreams={upstreams}
        onClose={() => setDefaultOpen(false)}
        onChoose={handleDefaultChoice}
      />

      <ProviderEditDialog name={editTarget} onClose={() => setEditTarget(null)} onSaved={() => loadUpstreams(true)} />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Delete Provider"
        message={`Are you sure you want to delete provider "${deleteTarget}"?`}
        confirmText="Delete Provider"
        isDanger
      />

      <Dialog
        isOpen={Boolean(history)}
        onClose={() => setHistory(null)}
        title={history ? `History · ${history.name}` : 'History'}
        wide
      >
        <div className="space-y-3">
          {!history?.rows ? (
            <LoadingBlock label="Loading history" />
          ) : history.rows.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No entries yet.</p>
          ) : (
            <div className="max-h-80 overflow-y-auto border border-[var(--rule)] rounded-md divide-y divide-[var(--rule)]">
              {history.rows.map((row, index) => (
                <div key={`${row.time}-${index}`} className="px-3 py-2 text-[11px] font-mono-data">
                  <div className="text-[var(--ink)]">{row.action.replace(/^upstream\./, 'provider.')}</div>
                  {row.detail ? <div className="text-[var(--muted)] break-all mt-0.5">{row.detail}</div> : null}
                </div>
              ))}
            </div>
          )}
        </div>
      </Dialog>
    </div>
  );
}

/**
 * One "Default" button for the page instead of a button per row: pick the
 * provider tokens without upstreams fall back to, or none.
 */
function DefaultUpstreamDialog({
  isOpen,
  upstreams,
  onClose,
  onChoose,
}: {
  isOpen: boolean;
  upstreams: any[];
  onClose: () => void;
  onChoose: (name: string | null) => Promise<void>;
}) {
  const current: string | null = upstreams.find((u) => u.default)?.name ?? null;
  const [choice, setChoice] = useState<string>('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (isOpen) setChoice(current ?? '');
  }, [isOpen, current]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await onChoose(choice || null);
    } finally {
      setSaving(false);
    }
  };

  const option = (value: string, label: string, hint: string, disabled = false) => (
    <label
      key={value || 'none'}
      className={`flex items-start gap-3 rounded-md border border-[var(--rule)] px-3 py-2 ${
        disabled ? 'opacity-50' : 'cursor-pointer hover:bg-[var(--surface-2)]'
      }`}
    >
      <input
        type="radio"
        name="Providers-default"
        value={value}
        checked={choice === value}
        disabled={disabled}
        onChange={() => setChoice(value)}
        className="mt-0.5"
      />
      <span>
        <span className="block font-mono-data text-[12px] text-[var(--ink)]">{label}</span>
        <span className="block text-[11px] text-[var(--muted)]">{hint}</span>
      </span>
    </label>
  );

  return (
    <Dialog isOpen={isOpen} onClose={onClose} title="Default provider">
      <form onSubmit={handleSubmit} className="space-y-3">
        <p className="text-[11px] text-[var(--muted)]">
          New tokens created without providers get the default. Same as{' '}
          <span className="font-mono-data">ocproxy provider default</span>.
        </p>
        <div className="space-y-2 max-h-80 overflow-y-auto">
          {upstreams.map((u) =>
            u.name === 'opencode-free'
              ? option(u.name, u.name, 'Free lane: never a default; point tokens at it explicitly', true)
              : option(
                  u.name,
                  u.name,
                  [u.type ?? u.cfg?.type, u.enabled === false ? 'disabled' : null, u.default ? 'current' : null]
                    .filter(Boolean)
                    .join(' · '),
                ),
          )}
          {option('', 'No default', 'Tokens without providers get every enabled provider')}
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={onClose} className="btn-secondary">
            Cancel
          </button>
          <button type="submit" disabled={saving} className="btn-primary">
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Dialog>
  );
}
