import { type FormEvent, useEffect, useState } from 'react';
import { type FormatEntry, type UpstreamHealth, api } from '../api';
import { ConfirmDialog, Dialog } from '../components/Dialog';
import { EmptyState } from '../components/EmptyState';
import { FormatEditor, formatChips } from '../components/FormatEditor';
import { LoadingBlock } from '../components/LoadingBlock';
import { PolicyChip, upstreamPolicySummary } from '../components/PolicyChip';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';
import { UpstreamEditDialog } from './UpstreamEdit';

const TYPE_LABELS: Record<string, string> = {
  'openai-compatible': 'openai-compatible (any OpenAI-style API: Ollama, vLLM, gateways)',
  openai: 'openai',
  anthropic: 'anthropic',
  google: 'google (Gemini)',
  'opencode-go': 'opencode-go',
  'opencode-console': 'opencode-console',
  'opencode-free': 'opencode-free',
};

export function UpstreamsView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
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
      showToast(err.message || 'Failed to load upstreams', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUpstreams(false);
  }, []);

  usePageRefresh(() => loadUpstreams(true), 'upstreams');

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
      showToast('Upstream created successfully', 'success');
    } catch (err: any) {
      showToast(err.message || 'Failed to create upstream', 'error');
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
          ? `Default upstream set to ${choice}`
          : 'No default upstream: new tokens without upstreams get every enabled one',
        'success',
      );
    } catch (err: any) {
      showToast(err.message || 'Failed to change the default upstream', 'error');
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
      showToast(`Upstream ${upstreamName} deleted`, 'success');
    } catch (err: any) {
      showToast(err.message || 'Cannot delete built-in upstream', 'error');
    }
  };

  if (loading && !data) {
    return <LoadingBlock label="Loading upstreams" />;
  }

  const upstreams = data?.upstreams || [];

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center pb-6 border-b border-[var(--rule)]">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Upstream Providers</h1>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Configure upstream AI model providers and route destinations.
          </p>
        </div>
        <div className="flex gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setDefaultOpen(true)}
            disabled={upstreams.length === 0}
            className="btn-secondary"
          >
            Default
          </button>
          <button type="button" onClick={() => setCreateOpen(true)} className="btn-primary">
            Add Upstream
          </button>
        </div>
      </div>

      {upstreams.length === 0 ? (
        <EmptyState
          title="No upstreams configured"
          description="Add an upstream provider like Anthropic, OpenAI, or a custom LLM gateway."
          actionText="Add Upstream"
          onAction={() => setCreateOpen(true)}
        />
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                <th className="py-3 px-3 font-semibold">Name</th>
                <th className="py-3 px-3 font-semibold">ID</th>
                <th className="py-3 px-3 font-semibold">Type</th>
                <th className="py-3 px-3 font-semibold">Base URL</th>
                <th className="py-3 px-3 font-semibold">Formats</th>
                <th className="py-3 px-3 font-semibold">Status</th>
                <th className="py-3 px-3 font-semibold">Policy</th>
                <th className="py-3 px-3 font-semibold">Kind</th>
                <th className="py-3 px-3 font-semibold text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {upstreams.map((u: any) => {
                const isEnabled = u.cfg?.enabled !== false;
                return (
                  <tr key={u.name} className="hover:bg-[var(--hover-fill)] transition-colors">
                    <td className="py-3 px-3 font-semibold text-[var(--ink)] flex items-center gap-2">
                      <span>{u.name}</span>
                      {u.default && (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-[var(--accent)]/15 text-[var(--accent)]">
                          default
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-3 font-mono-data text-[var(--muted)]">
                      {u.id ?? u.name.toLowerCase().replace(/[^a-z0-9]/g, '')}
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">{u.cfg?.type}</td>
                    <td className="py-3 px-3 text-[var(--muted)] truncate max-w-xs" title={u.base_url ?? ''}>
                      {u.base_url || '—'}
                    </td>
                    <td className="py-3 px-3">
                      {formatChips(u.formats ?? u.cfg?.formats).length ? (
                        <span className="inline-flex flex-wrap gap-1">
                          {formatChips(u.formats ?? u.cfg?.formats).map((entry) => (
                            <span
                              key={entry.type}
                              title={`${entry.type}: ${entry.label}`}
                              className={`text-[10px] px-1.5 py-0.5 rounded font-mono-data ${
                                entry.probe === 'passed'
                                  ? 'bg-[var(--live)]/15 text-[var(--live)]'
                                  : entry.probe === 'failed'
                                    ? 'bg-[var(--danger)]/15 text-[var(--danger)]'
                                    : 'bg-[var(--surface-2)] text-[var(--muted)]'
                              }`}
                            >
                              {entry.type}
                            </span>
                          ))}
                        </span>
                      ) : (
                        <span className="text-[var(--muted)]">—</span>
                      )}
                    </td>
                    <td className="py-3 px-3" title={results[u.name]?.error ?? ''}>
                      <span className="inline-flex items-center gap-2">
                        <span className="relative flex h-2.5 w-2.5 items-center justify-center">
                          {isEnabled ? (
                            <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--live)]" />
                          ) : (
                            <span className="relative inline-flex rounded-full h-2.5 w-2.5 border border-[var(--muted)]" />
                          )}
                        </span>
                        <span className={isEnabled ? 'text-[var(--live)]' : 'text-[var(--muted)]'}>
                          {isEnabled ? 'Enabled' : 'Disabled'}
                        </span>
                        {results[u.name] ? (
                          <span className={results[u.name]?.ok ? 'text-[var(--muted)]' : 'text-[var(--danger)]'}>
                            {results[u.name]?.ok ? `${results[u.name]?.ms}ms` : 'unreachable'}
                          </span>
                        ) : null}
                      </span>
                    </td>
                    <td className="py-3 px-3">
                      <PolicyChip type="upstreams" name={u.name} summary={upstreamPolicySummary(u.cfg ?? {})} />
                    </td>
                    <td className="py-3 px-3 text-[var(--muted)]">{u.builtin ? 'Built-in' : 'Custom'}</td>
                    <td className="py-3 px-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setEditTarget(u.name)}
                        className="btn-secondary text-[11px] py-1 px-2"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={testing === u.name}
                        onClick={() => handleTest(u.name)}
                        className="btn-secondary text-[11px] py-1 px-2"
                      >
                        {testing === u.name ? 'Testing…' : 'Test'}
                      </button>
                      {!u.builtin && (
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(u.name)}
                          className="btn-danger text-[11px] py-1 px-2"
                        >
                          Delete
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Create Upstream Modal */}
      <Dialog isOpen={createOpen} onClose={() => setCreateOpen(false)} title="Add Upstream Provider">
        <form onSubmit={handleCreate} className="space-y-4">
          <div>
            <label htmlFor="Upstreams-field-0" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Upstream Name
            </label>
            <input
              id="Upstreams-field-0"
              type="text"
              required
              placeholder="e.g. custom-llm, corporate-proxy"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Upstreams-field-id" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Model prefix ID (auto-derived from name)
            </label>
            <input
              id="Upstreams-field-id"
              type="text"
              readOnly
              value={name.toLowerCase().replace(/[^a-z0-9]/g, '')}
              placeholder="auto-generated"
              className="w-full font-mono-data opacity-75"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              Lowercase letters and digits only. Use <span className="font-mono-data">id:model</span> to target this
              upstream when two providers share a model name.
            </p>
          </div>
          <div>
            <label htmlFor="Upstreams-field-1" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Type
            </label>
            <select
              id="Upstreams-field-1"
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
            <label htmlFor="Upstreams-field-2" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              Base URL (optional)
            </label>
            <input
              id="Upstreams-field-2"
              type="text"
              placeholder="https://api.openai.com/v1"
              value={baseUrl}
              onChange={(e) => setBaseUrl(e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Upstreams-field-3" className="block text-[12px] font-medium text-[var(--muted)] mb-1">
              API Key (password)
            </label>
            <input
              id="Upstreams-field-3"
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
              <div key={header.id} className="grid grid-cols-2 gap-2">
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
              Save Upstream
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

      <UpstreamEditDialog name={editTarget} onClose={() => setEditTarget(null)} onSaved={() => loadUpstreams(true)} />

      <ConfirmDialog
        isOpen={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => deleteTarget && handleDelete(deleteTarget)}
        title="Delete Upstream Provider"
        message={`Are you sure you want to delete upstream "${deleteTarget}"?`}
        confirmText="Delete Upstream"
        isDanger
      />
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
        name="Upstreams-default"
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
    <Dialog isOpen={isOpen} onClose={onClose} title="Default upstream">
      <form onSubmit={handleSubmit} className="space-y-3">
        <p className="text-[11px] text-[var(--muted)]">
          New tokens created without upstreams get the default. Same as{' '}
          <span className="font-mono-data">ocproxy upstream default</span>.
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
          {option('', 'No default', 'Tokens without upstreams get every enabled upstream')}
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
