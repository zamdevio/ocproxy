import { type FormEvent, useEffect, useState } from 'react';
import { type FormatEntry, type UpstreamHealth, api } from '../api';
import type { PresetSummary } from '../api/types';
import { type Column, DataTable, Pager, pageSlice } from '../components/DataTable';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { DisabledReason } from '../components/DisabledReason';
import { EmptyState } from '../components/EmptyState';
import { FormatEditor, formatChips } from '../components/FormatEditor';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip, upstreamPolicySummary } from '../components/PolicyChip';
import { ProviderIcon } from '../components/ProviderIcon';
import { RowMenu } from '../components/RowMenu';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { useHashItem } from '../lib/useHashItem';
import { useAccess } from '../useAccess';
import { usePageRefresh } from '../usePageRefresh';
import { ProviderEditDialog } from './ProviderEdit';

const TYPE_LABELS: Record<string, string> = {
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google (Gemini)',
  'opencode-go': 'opencode-go',
  'opencode-console': 'opencode-console',
};

export function ProvidersView() {
  const access = useAccess();
  const canUpstreams = access.can('manage-upstreams');
  const upstreamCopy = access.reason('manage-upstreams');
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [createOpen, setCreateOpen] = useState(false);
  /** Gallery step: null = browsing presets, 'custom' = raw type form. */
  const [pickedPreset, setPickedPreset] = useState<PresetSummary | null>(null);
  const [presetFormat, setPresetFormat] = useState<string>('');

  const [name, setName] = useState('');
  const [type, setType] = useState('openai');
  const [baseUrl, setBaseUrl] = useState('');
  const [apiKey, setApiKey] = useState('');
  const [defaultModel, setDefaultModel] = useState('');
  const [formats, setFormats] = useState<FormatEntry[]>([]);
  const [headers, setHeaders] = useState<Array<{ id: string; name: string; value: string }>>([
    { id: 'header-0', name: '', value: '' },
  ]);

  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [probeOffer, setProbeOffer] = useState<string | null>(null);
  const [editTarget, setEditTarget] = useState<string | null>(null);
  const [history, setHistory] = useState<{
    name: string;
    rows: Array<{ time: string; action: string; detail: string }> | null;
  } | null>(null);
  const [defaultOpen, setDefaultOpen] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [results, setResults] = useState<Record<string, UpstreamHealth>>({});
  const [modelCounts, setModelCounts] = useState<Record<string, number>>({});
  const [creating, setCreating] = useState(false);
  const [acting, setActing] = useState<string | null>(null);
  const { showToast } = useToast();

  const loadUpstreams = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getUpstreams();
      setData(res);
      void api
        .getModelsRich()
        .then((rich) => {
          const counts: Record<string, number> = {};
          for (const upstream of rich?.upstreams ?? []) {
            counts[String(upstream.name)] = Array.isArray(upstream.models) ? upstream.models.length : 0;
          }
          setModelCounts(counts);
        })
        .catch(() => {});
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
    if (providerNames.includes(name)) {
      setEditTarget(name);
      return true;
    }
    void api
      .getUpstream(name)
      .then(() => setEditTarget(name))
      .catch(() => {});
    return true;
  });

  const presets: PresetSummary[] = Array.isArray(data?.presets) ? data.presets : [];

  const openGallery = () => {
    if (!canUpstreams) return;
    setPickedPreset(null);
    setCreateOpen(true);
  };

  const pickPreset = (preset: PresetSummary) => {
    setPickedPreset(preset);
    setPresetFormat(preset.formats[0] ?? 'openai');
    // Preset defaults prefill the form; every field stays editable (mirrors,
    // enterprise endpoints), and the type comes from the preset.
    setType(preset.upstream_type);
    setBaseUrl(preset.base_url);
    setFormats([{ type: preset.formats[0] ?? 'openai', probe: 'untested' as const }]);
  };

  const resetCreateForm = () => {
    setName('');
    setType('openai');
    setBaseUrl('');
    setApiKey('');
    setDefaultModel('');
    setFormats([]);
    setHeaders([{ id: 'header-0', name: '', value: '' }]);
    setPickedPreset(null);
    setPresetFormat('');
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim() || creating) return;
    setCreating(true);
    try {
      const custom: Record<string, string> = {};
      for (const header of headers) {
        if (header.name.trim()) custom[header.name.trim()] = header.value;
      }
      const createdName = name.trim();
      await api.createUpstream({
        name: createdName,
        type,
        base_url: baseUrl.trim() || undefined,
        api_key: apiKey.trim() || undefined,
        default_model: defaultModel.trim() || undefined,
        formats: formats.length ? formats : undefined,
        headers: Object.keys(custom).length ? custom : undefined,
      });
      setCreateOpen(false);
      resetCreateForm();
      loadUpstreams();
      setProbeOffer(createdName);
      showToast(
        pickedPreset
          ? `${createdName} created from the ${pickedPreset.display} preset`
          : `Provider ${createdName} created`,
        'success',
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to create provider', 'error');
    } finally {
      setCreating(false);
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
    if (acting) return;
    setActing(upstreamName);
    try {
      await api.deleteUpstream(upstreamName);
      await loadUpstreams();
      showToast(`Provider ${upstreamName} deleted`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Cannot delete built-in provider', 'error');
    } finally {
      setActing(null);
    }
  };

  const handleToggleEnabled = async (upstreamName: string, enabled: boolean) => {
    if (acting) return;
    setActing(upstreamName);
    try {
      await api.updateUpstream(upstreamName, { enabled });
      showToast(`${upstreamName} ${enabled ? 'enabled' : 'disabled'}`, 'success');
      await loadUpstreams(true);
    } catch (err: any) {
      showToast(err.message || 'Could not update provider', 'error');
    } finally {
      setActing(null);
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading providers" />;
  }

  const upstreams = data?.upstreams || [];

  const providerColumns: Array<Column<any>> = [
    {
      key: 'name',
      header: 'Provider',
      width: '24%',
      cellClass: 'min-w-0 overflow-hidden',
      title: (u: any) =>
        `${u.name}${u.default ? ' (default)' : ''} · id ${u.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
      render: (u: any) => {
        const id = u.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, '');
        return (
          <span className="flex items-center gap-2 min-w-0 w-full">
            <ProviderIcon name={u.name} size="md" />
            <span className="min-w-0 flex-1">
              <span className="flex items-center gap-1.5 min-w-0">
                <span className="truncate font-semibold text-[var(--ink)]">{u.name}</span>
                {u.default && (
                  <span className="shrink-0">
                    <StatusChip tone="accent">default</StatusChip>
                  </span>
                )}
              </span>
              <span className="block truncate font-mono-data text-[10px] text-[var(--muted)]">{id}</span>
            </span>
          </span>
        );
      },
    },
    {
      key: 'type',
      header: 'Type',
      width: '12%',
      cellClass: 'min-w-0 overflow-hidden',
      render: (u: any) => (
        <span className="block min-w-0">
          <span className="block truncate text-[var(--muted)]">{u.type}</span>
          <span className="block text-[10px] text-[var(--muted)]">{u.builtin ? 'Built-in' : 'Custom'}</span>
        </span>
      ),
    },
    {
      key: 'models',
      header: 'Models',
      width: '6%',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      title: (u: any) =>
        modelCounts[u.name] === undefined
          ? 'Model catalog not refreshed yet'
          : `${modelCounts[u.name]} discovered models`,
      render: (u: any) => (modelCounts[u.name] === undefined ? '—' : modelCounts[u.name].toLocaleString()),
    },
    {
      key: 'base_url',
      header: 'Base URL',
      width: '15%',
      hideBelow: 'md',
      truncate: true,
      cellClass: 'text-[var(--muted)]',
      title: (u: any) => u.base_url ?? '',
      render: (u: any) => u.base_url || '—',
    },
    {
      key: 'formats',
      header: 'Formats',
      width: '8%',
      hideBelow: 'lg',
      cellClass: 'min-w-0 overflow-hidden',
      render: (u: any) => {
        const chips = formatChips(u.formats);
        const declared = Array.isArray(u.formats) && u.formats.length > 0;
        const usable = !declared || u.formats.some((entry: FormatEntry) => entry.probe === 'passed');
        return (
          <span className="inline-flex flex-wrap items-center gap-1 min-w-0">
            {chips.length ? (
              chips.map((entry) => (
                <span
                  key={entry.type}
                  title={`${entry.type}: ${entry.label}`}
                  className={`chip ${
                    entry.probe === 'passed' ? 'chip-live' : entry.probe === 'failed' ? 'chip-danger' : 'chip-muted'
                  } font-mono-data`}
                >
                  {entry.type}
                </span>
              ))
            ) : (
              <span className="text-[var(--muted)]" title="No declared formats; uses the provider type's native wire">
                native
              </span>
            )}
            {!usable ? <StatusChip tone="danger">no usable format</StatusChip> : null}
          </span>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      width: '17%',
      cellClass: 'min-w-0 overflow-hidden',
      title: (u: any) => results[u.name]?.error ?? '',
      render: (u: any) => {
        const isEnabled = u.enabled !== false;
        const health = results[u.name];
        return (
          <span className="inline-flex items-center gap-2 min-w-0 whitespace-nowrap">
            <span
              className={`relative inline-flex rounded-full h-2 w-2 shrink-0 ${
                isEnabled ? 'bg-[var(--live)]' : 'border border-[var(--muted)]'
              }`}
            />
            <span className="text-[var(--muted)] truncate">
              {acting === u.name ? 'Updating…' : isEnabled ? 'Enabled' : 'Disabled'}
            </span>
            {health ? (
              <span className={`truncate ${health.ok ? 'text-[var(--muted)]' : 'text-[var(--danger)]'}`}>
                {health.ok ? `${health.ms}ms` : 'unreachable'}
              </span>
            ) : null}
          </span>
        );
      },
    },
    {
      key: 'policy',
      header: 'Policy',
      width: '12%',
      cellClass: 'min-w-0 overflow-hidden',
      render: (u: any) => (
        <PolicyChip
          type="providers"
          name={u.name}
          summary={upstreamPolicySummary({ rpm: u.rpm, concurrency: u.concurrency })}
        />
      ),
    },
    {
      key: 'actions',
      header: '',
      width: '6%',
      align: 'right',
      cellClass: 'whitespace-nowrap',
      render: (u: any) => {
        const isEnabled = u.enabled !== false;
        return (
          <RowMenu
            label={`Actions for ${u.name}`}
            items={[
              { label: 'Edit', disabled: acting === u.name, onSelect: () => setEditTarget(u.name) },
              {
                label: 'Test connection',
                disabled: testing === u.name || acting === u.name,
                onSelect: () => void handleTest(u.name),
              },
              {
                label: 'History',
                disabled: acting === u.name,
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
                disabled: acting === u.name,
                onSelect: () => void handleToggleEnabled(u.name, !isEnabled),
              },
              ...(!u.builtin
                ? [
                    {
                      label: 'Delete',
                      danger: true,
                      disabled: acting === u.name,
                      onSelect: () => setDeleteTarget(u.name),
                    },
                  ]
                : []),
            ]}
          />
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
            <button
              type="button"
              onClick={openGallery}
              disabled={!canUpstreams}
              title={canUpstreams ? undefined : upstreamCopy.reason}
              className="btn-primary"
            >
              Add Provider
            </button>
            {!canUpstreams ? (
              <DisabledReason
                label="Add Provider"
                reason={upstreamCopy.reason}
                remedy={upstreamCopy.remedy}
                command={upstreamCopy.command}
              />
            ) : null}
          </>
        }
      />

      {upstreams.length === 0 ? (
        <EmptyState
          title="No providers configured"
          description="Add a provider like Anthropic, OpenAI, or a custom LLM gateway."
          actionText="Add Provider"
          onAction={openGallery}
        />
      ) : (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable
            columns={providerColumns}
            rows={pageSlice(upstreams, page, pageSize)}
            rowKey={(u: any) => u.name}
            minWidth="920px"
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
      <Dialog
        isOpen={createOpen}
        onClose={() => {
          setCreateOpen(false);
          resetCreateForm();
        }}
        title={pickedPreset ? `Add Provider — ${pickedPreset.display}` : 'Add Provider'}
      >
        {!pickedPreset && (
          <div className="mb-5">
            <div className="text-[12px] font-medium text-[var(--muted)] mb-2">
              Start from a preset — base URL and auth come baked in, then verify with a live probe
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2 max-h-72 overflow-y-auto pr-1">
              {presets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() => pickPreset(preset)}
                  title={preset.summary}
                  className="group text-left border border-[var(--border)] hover:border-[var(--accent)] hover:bg-[var(--surface-2)] p-3 transition-colors rounded-md"
                >
                  <div className="flex items-center gap-2.5 mb-1.5">
                    <ProviderIcon name={preset.icon_name ?? preset.id} size="md" />
                    <span className="text-[12px] font-medium leading-tight">{preset.display}</span>
                  </div>
                  <div className="text-[10px] text-[var(--muted)] font-mono-data">{preset.formats.join(' · ')}</div>
                  <div className="text-[10px] text-[var(--muted)] truncate mt-0.5">{preset.base_url}</div>
                </button>
              ))}
            </div>
            <button
              type="button"
              className="btn-secondary text-[11px] py-1 px-2 mt-2"
              onClick={() =>
                setPickedPreset({
                  id: 'custom',
                  display: 'Custom provider',
                  formats: ['openai', 'anthropic', 'gemini'],
                  auth: 'bearer',
                  base_url: '',
                  upstream_type: 'openai',
                  session_mode: 'off',
                  summary: 'Bring your own endpoint',
                })
              }
            >
              Custom provider (pick a wire format)
            </button>
          </div>
        )}
        {pickedPreset && (
          <form onSubmit={handleCreate} className="space-y-4">
            <div>
              <div className="flex items-center justify-between">
                <label htmlFor="Providers-field-0" className="block text-[12px] font-medium text-[var(--muted)]">
                  Provider Name
                </label>
                <button
                  type="button"
                  className="text-[11px] text-[var(--muted)] hover:text-[var(--fg)] underline"
                  onClick={resetCreateForm}
                >
                  ← all presets
                </button>
              </div>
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
            {pickedPreset.id !== 'custom' ? (
              <div>
                <span className="block text-[12px] font-medium text-[var(--muted)] mb-1">Wire format</span>
                {pickedPreset.formats.length > 1 ? (
                  <div className="flex gap-2">
                    {pickedPreset.formats.map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => {
                          setPresetFormat(f);
                          setFormats([{ type: f, probe: 'untested' }]);
                        }}
                        className={`chip font-mono-data ${presetFormat === f ? 'chip-live' : 'chip-muted'}`}
                      >
                        {f}
                      </button>
                    ))}
                  </div>
                ) : (
                  <span className="chip chip-muted font-mono-data">{pickedPreset.formats[0]}</span>
                )}
              </div>
            ) : (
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
                  {(data?.types ?? Object.keys(TYPE_LABELS))
                    .filter((name: string) => name !== 'opencode-free')
                    .map((name: string) => (
                      <option key={name} value={name}>
                        {TYPE_LABELS[name] ?? name}
                      </option>
                    ))}
                </select>
              </div>
            )}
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
              <label
                htmlFor="Providers-field-default-model"
                className="block text-[12px] font-medium text-[var(--muted)] mb-1"
              >
                Default probe model (optional)
              </label>
              <input
                id="Providers-field-default-model"
                type="text"
                placeholder="model id used by format probes"
                value={defaultModel}
                onChange={(e) => setDefaultModel(e.target.value)}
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
              <button type="submit" disabled={creating} className="btn-primary">
                {creating ? 'Saving…' : 'Save Provider'}
              </button>
            </div>
          </form>
        )}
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

      <ConfirmDialog
        isOpen={Boolean(probeOffer)}
        onClose={() => setProbeOffer(null)}
        onConfirm={() => {
          const target = probeOffer;
          setProbeOffer(null);
          if (target) setEditTarget(target);
        }}
        title="Provider created"
        message={`Probe ${probeOffer ?? 'this provider'}'s wire formats now? A declared format is only usable after its probe passes.`}
        confirmText="Probe now"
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
                  [u.type, u.enabled === false ? 'disabled' : null, u.default ? 'current' : null]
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
