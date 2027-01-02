import { type FormEvent, useEffect, useRef, useState } from 'react';
import {
  type FormatEntry,
  type ProbeOutcome,
  type UpstreamFormat,
  type UpstreamInfo,
  type UpstreamPatch,
  api,
} from '../api';
import { Dialog } from '../components/Dialog';
import { FormatEditor } from '../components/FormatEditor';
import { ProviderIcon, providerCustomIconUrl } from '../components/ProviderIcon';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';

const FIELD_LABEL = 'block text-[12px] font-medium text-[var(--muted)] mb-1';
const MASK = '***';

interface HeaderRow {
  id: string;
  name: string;
  value: string;
  /** Stored value is hidden; a blank value keeps it. */
  masked: boolean;
}

interface EditForm {
  baseUrl: string;
  apiKey: string;
  clearApiKey: boolean;
  session: string;
  clearSession: boolean;
  sessionMode: 'auto' | 'static' | 'off';
  contextWindow: string;
  rpm: string;
  concurrency: string;
  enabled: boolean;
  catalogUrl: string;
  defaultModel: string;
  formats: FormatEntry[];
  headers: HeaderRow[];
}

function text(value: number | null): string {
  return value === null ? '' : String(value);
}

function optionalNumber(value: string): number | null {
  return value.trim() ? Number(value) : null;
}

function formFor(info: UpstreamInfo): EditForm {
  return {
    baseUrl: info.base_url ?? '',
    apiKey: '',
    clearApiKey: false,
    session: '',
    clearSession: false,
    sessionMode: info.session_mode,
    contextWindow: text(info.context_window),
    rpm: text(info.rpm),
    concurrency: text(info.concurrency),
    enabled: info.enabled,
    catalogUrl: info.catalog_url ?? '',
    defaultModel: info.default_model ?? '',
    formats: info.formats ?? [],
    headers: Object.entries(info.headers).map(([name, value], index) => ({
      id: `h-${index}`,
      name,
      value: value === MASK ? '' : value,
      masked: value === MASK,
    })),
  };
}

function headerMap(rows: HeaderRow[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const row of rows) {
    const name = row.name.trim();
    if (name) out[name] = row.masked && !row.value ? MASK : row.value;
  }
  return out;
}

/** Only the fields the user changed; secrets are sent only when replaced or cleared. */
function patchFor(info: UpstreamInfo, form: EditForm): UpstreamPatch {
  const before = formFor(info);
  const patch: UpstreamPatch = {};
  if (form.baseUrl.trim() !== before.baseUrl) patch.base_url = form.baseUrl.trim() || null;
  if (form.catalogUrl.trim() !== before.catalogUrl) patch.catalog_url = form.catalogUrl.trim() || null;
  if (form.defaultModel.trim() !== before.defaultModel) patch.default_model = form.defaultModel.trim() || null;
  if (form.clearApiKey) patch.api_key = null;
  else if (form.apiKey) patch.api_key = form.apiKey;
  if (form.clearSession) patch.session = null;
  else if (form.session) patch.session = form.session;
  if (form.sessionMode !== before.sessionMode) patch.session_mode = form.sessionMode;
  if (form.contextWindow.trim() !== before.contextWindow) patch.context_window = optionalNumber(form.contextWindow);
  if (form.rpm.trim() !== before.rpm) patch.rpm = optionalNumber(form.rpm);
  if (form.concurrency.trim() !== before.concurrency) patch.concurrency = optionalNumber(form.concurrency);
  if (form.enabled !== before.enabled) patch.enabled = form.enabled;
  if (JSON.stringify(form.formats) !== JSON.stringify(before.formats)) {
    patch.formats = form.formats.length ? form.formats : null;
  }
  const headers = headerMap(form.headers);
  if (JSON.stringify(headers) !== JSON.stringify(headerMap(before.headers))) {
    patch.headers = Object.keys(headers).length ? headers : null;
  }
  return patch;
}

/** Edit one provider through `PATCH /api/providers/:name` (same rules as `ocproxy provider set`). */
export function ProviderEditDialog({
  name,
  onClose,
  onSaved,
}: {
  name: string | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [info, setInfo] = useState<UpstreamInfo | null>(null);
  const [form, setForm] = useState<EditForm | null>(null);
  const [saving, setSaving] = useState(false);
  const [catalog, setCatalog] = useState<{ loading: boolean; error: string | null; models: string[] }>({
    loading: false,
    error: null,
    models: [],
  });
  const { showToast } = useToast();
  // Load once per opened name; callers may pass fresh callbacks every render.
  const loadFailed = useRef<(message: string) => void>(() => {});
  loadFailed.current = (message) => {
    showToast(message, 'error');
    onClose();
  };

  useEffect(() => {
    setInfo(null);
    setForm(null);
    if (!name) return;
    api
      .getUpstream(name)
      .then((loaded) => {
        setInfo(loaded);
        setForm(formFor(loaded));
      })
      .catch((err: Error) => loadFailed.current(err.message || 'Failed to load provider'));
  }, [name]);

  useEffect(() => {
    if (!info?.name) {
      setCatalog({ loading: false, error: null, models: [] });
      return;
    }
    let cancelled = false;
    setCatalog({ loading: true, error: null, models: [] });
    api
      .getModelsRich()
      .then((res) => {
        if (cancelled) return;
        const upstream = (res?.upstreams ?? []).find((item: any) => String(item?.name) === info.name);
        const models = Array.isArray(upstream?.models)
          ? upstream.models.map((model: any) => String(model?.id ?? '')).filter(Boolean)
          : [];
        setCatalog({ loading: false, error: null, models });
      })
      .catch((err: Error) => {
        if (!cancelled) setCatalog({ loading: false, error: err.message || 'Failed to load models', models: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [info?.name]);

  const setField = <K extends keyof EditForm>(key: K, value: EditForm[K]) =>
    setForm((prev) => (prev ? { ...prev, [key]: value } : prev));

  const setHeader = (index: number, change: Partial<HeaderRow>) =>
    setForm((prev) =>
      prev ? { ...prev, headers: prev.headers.map((row, i) => (i === index ? { ...row, ...change } : row)) } : prev,
    );

  const handleSave = async (e: FormEvent) => {
    e.preventDefault();
    if (!info || !form) return;
    const patch = patchFor(info, form);
    if (Object.keys(patch).length) {
      setSaving(true);
      try {
        await api.updateUpstream(info.name, patch);
        showToast(`Provider ${info.name} saved`, 'success');
      } catch (err: any) {
        showToast(err.message || 'Failed to save provider', 'error');
        return;
      } finally {
        setSaving(false);
      }
    }
    onSaved();
    onClose();
  };

  const handleProbe = (format: UpstreamFormat, outcome: ProbeOutcome) => {
    // The probe already persisted its verdict; sync `info` so a later Save does
    // not send the pre-probe format list and reset it to `untested`.
    setInfo((prev) =>
      prev
        ? {
            ...prev,
            formats: [...prev.formats.filter((entry) => entry.type !== format), { type: format, probe: outcome.probe }],
          }
        : prev,
    );
    showToast(
      `${info?.name}: ${format} probe ${outcome.probe}${outcome.error ? ` — ${outcome.error}` : ''}`,
      outcome.probe === 'passed' ? 'success' : 'error',
    );
    onSaved();
  };

  return (
    <Dialog isOpen={Boolean(name)} onClose={onClose} title={`Edit provider · ${name ?? ''}`} wide>
      {info && form ? (
        <form onSubmit={handleSave} className="space-y-4">
          <p className="text-[11px] text-[var(--muted)] font-mono-data">
            {info.type} · {info.builtin ? 'built-in' : 'custom'}
            {info.default ? ' · default' : ''}
          </p>
          <IconUploadRow info={info} onChanged={onSaved} onError={(message) => showToast(message, 'error')} />
          <div className="rounded-md border border-[var(--rule)] p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[12px] font-medium text-[var(--muted)]">Discovered models</span>
              {catalog.loading ? (
                <span className="text-[11px] text-[var(--muted)] animate-pulse">Loading…</span>
              ) : catalog.error ? (
                <span className="text-[11px] text-[var(--danger)]">{catalog.error}</span>
              ) : (
                <span className="chip chip-muted font-mono-data">
                  {catalog.models.length} model{catalog.models.length === 1 ? '' : 's'}
                </span>
              )}
            </div>
            {!catalog.loading && !catalog.error ? (
              catalog.models.length === 0 ? (
                <p className="text-[11px] text-[var(--muted)]">
                  No models discovered yet. Refresh the Models page or run a provider probe.
                </p>
              ) : (
                <div className="max-h-32 overflow-y-auto border-t border-[var(--rule)] pt-2 flex flex-wrap gap-1.5">
                  {catalog.models.slice(0, 200).map((model) => (
                    <span key={model} className="chip chip-muted font-mono-data max-w-full">
                      <span className="truncate">{model}</span>
                    </span>
                  ))}
                  {catalog.models.length > 200 ? (
                    <span className="text-[11px] text-[var(--muted)]">+{catalog.models.length - 200} more</span>
                  ) : null}
                </div>
              )
            ) : null}
          </div>
          <div>
            <label htmlFor="Providers-edit-id" className={FIELD_LABEL}>
              Model prefix ID (auto-derived from name)
            </label>
            <input
              id="Providers-edit-id"
              type="text"
              readOnly
              value={info.id ?? info.name.toLowerCase().replace(/[^a-z0-9]/g, '')}
              className="w-full font-mono-data opacity-75"
            />
            <p className="text-[11px] text-[var(--muted)] mt-1">
              Send{' '}
              <span className="font-mono-data">
                {info.id ?? info.name.toLowerCase().replace(/[^a-z0-9]/g, '')}:&lt;model&gt;
              </span>{' '}
              to force this provider when a token can access several providers with the same model name.
            </p>
          </div>
          <div>
            <label htmlFor="Providers-edit-base" className={FIELD_LABEL}>
              Base URL (blank: adapter default)
            </label>
            <input
              id="Providers-edit-base"
              type="text"
              value={form.baseUrl}
              onChange={(e) => setField('baseUrl', e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Providers-edit-catalog" className={FIELD_LABEL}>
              Catalog URL (blank: this provider's /models)
            </label>
            <input
              id="Providers-edit-catalog"
              type="text"
              value={form.catalogUrl}
              onChange={(e) => setField('catalogUrl', e.target.value)}
              className="w-full font-mono-data"
            />
          </div>
          <div>
            <label htmlFor="Providers-edit-default-model" className={FIELD_LABEL}>
              Default probe model (optional)
            </label>
            <input
              id="Providers-edit-default-model"
              type="text"
              value={form.defaultModel}
              onChange={(e) => setField('defaultModel', e.target.value)}
              placeholder="model id used by format probes"
              className="w-full font-mono-data"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="Providers-edit-key" className={FIELD_LABEL}>
                API key {info.has_api_key ? '(stored; type to replace)' : '(not set)'}
              </label>
              <input
                id="Providers-edit-key"
                type="password"
                autoComplete="off"
                placeholder={info.has_api_key ? 'unchanged' : 'sk-…'}
                value={form.apiKey}
                disabled={form.clearApiKey}
                onChange={(e) => setField('apiKey', e.target.value)}
                className="w-full font-mono-data"
              />
              {info.has_api_key ? (
                <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--muted)]">
                  <Toggle
                    checked={form.clearApiKey}
                    onChange={(next) => setField('clearApiKey', next)}
                    label="Remove the stored key"
                  />
                  Remove the stored key
                </div>
              ) : null}
            </div>
            <div>
              <label htmlFor="Providers-edit-session" className={FIELD_LABEL}>
                Session {info.has_session ? '(stored; type to replace)' : '(not set)'}
              </label>
              <input
                id="Providers-edit-session"
                type="password"
                autoComplete="off"
                placeholder={info.has_session ? 'unchanged' : 'only for session-based providers'}
                value={form.session}
                disabled={form.clearSession}
                onChange={(e) => setField('session', e.target.value)}
                className="w-full font-mono-data"
              />
              {info.has_session ? (
                <div className="mt-1 flex items-center gap-2 text-[11px] text-[var(--muted)]">
                  <Toggle
                    checked={form.clearSession}
                    onChange={(next) => setField('clearSession', next)}
                    label="Remove the stored session"
                  />
                  Remove the stored session
                </div>
              ) : null}
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="Providers-edit-context" className={FIELD_LABEL}>
                Context window
              </label>
              <input
                id="Providers-edit-context"
                type="number"
                min={1}
                placeholder="adapter default"
                value={form.contextWindow}
                onChange={(e) => setField('contextWindow', e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="Providers-edit-rpm" className={FIELD_LABEL}>
                Requests per minute
              </label>
              <input
                id="Providers-edit-rpm"
                type="number"
                min={1}
                placeholder="no limit"
                value={form.rpm}
                onChange={(e) => setField('rpm', e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
            <div>
              <label htmlFor="Providers-edit-concurrency" className={FIELD_LABEL}>
                Concurrency
              </label>
              <input
                id="Providers-edit-concurrency"
                type="number"
                min={1}
                placeholder="no limit"
                value={form.concurrency}
                onChange={(e) => setField('concurrency', e.target.value)}
                className="w-full font-mono-data"
              />
            </div>
          </div>
          <div className="flex flex-wrap gap-6 text-[12px]">
            <div className="flex items-center gap-2">
              <Toggle checked={form.enabled} onChange={(next) => setField('enabled', next)} label="Enabled" />
              Enabled (requests get 403 while disabled)
            </div>
            <div className="flex items-center gap-2">
              <label htmlFor="Providers-edit-session-mode" className="text-[12px] text-[var(--muted)]">
                Session mode
              </label>
              <select
                id="Providers-edit-session-mode"
                value={form.sessionMode}
                onChange={(e) => setField('sessionMode', e.target.value as EditForm['sessionMode'])}
                className="font-mono-data cursor-pointer"
              >
                <option value="auto">auto (hint, static override, or derived)</option>
                <option value="static">static (require hint or configured session)</option>
                <option value="off">off</option>
              </select>
            </div>
          </div>
          <div className="space-y-2">
            <span className="block text-[12px] font-medium text-[var(--muted)]">
              Wire formats &amp; translation probes
            </span>
            <FormatEditor
              formats={form.formats}
              onChange={(formats) => setField('formats', formats)}
              upstreamName={info.name}
              onProbe={handleProbe}
              onProbeError={(message) => showToast(message, 'error')}
              disabled={saving}
              probeBlocked={
                form.baseUrl.trim() !== (info.base_url ?? '') ||
                form.defaultModel.trim() !== (info.default_model ?? '') ||
                Boolean(form.apiKey) ||
                form.clearApiKey ||
                Boolean(form.session) ||
                form.clearSession ||
                form.formats.some(
                  (entry) =>
                    entry.base_url?.trim() !== (info.formats.find((f) => f.type === entry.type)?.base_url ?? ''),
                ) ||
                JSON.stringify(headerMap(form.headers)) !== JSON.stringify(headerMap(formFor(info).headers))
                  ? 'Save the base URL, key, session, endpoints, or headers before probing'
                  : undefined
              }
            />
          </div>
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="block text-[12px] font-medium text-[var(--muted)]">Custom headers</span>
              <button
                type="button"
                className="btn-secondary text-[11px] py-1 px-2"
                onClick={() =>
                  setField('headers', [...form.headers, { id: `h-${Date.now()}`, name: '', value: '', masked: false }])
                }
              >
                Add header
              </button>
            </div>
            {form.headers.length === 0 ? <p className="text-[11px] text-[var(--muted)]">No custom headers.</p> : null}
            {form.headers.map((row, index) => (
              <div key={row.id} className="grid grid-cols-[1fr_1fr_auto] gap-2">
                <input
                  value={row.name}
                  placeholder="Header name"
                  aria-label="Header name"
                  className="font-mono-data"
                  onChange={(e) => setHeader(index, { name: e.target.value })}
                />
                <input
                  value={row.value}
                  placeholder={row.masked ? 'unchanged (hidden)' : 'Value'}
                  aria-label="Header value"
                  className="font-mono-data"
                  onChange={(e) => setHeader(index, { value: e.target.value })}
                />
                <button
                  type="button"
                  className="btn-secondary text-[11px] py-1 px-2"
                  onClick={() =>
                    setField(
                      'headers',
                      form.headers.filter((_, i) => i !== index),
                    )
                  }
                >
                  Remove
                </button>
              </div>
            ))}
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
      ) : null}
    </Dialog>
  );
}

const ACCEPTED_IMAGES = 'image/png,image/jpeg,image/webp,image/svg+xml';

/**
 * Custom icon upload for non-built-in providers. Stored server-side under the
 * data dir; presets keep their baked-in brand marks and offer no upload.
 */
function IconUploadRow({
  info,
  onChanged,
  onError,
}: {
  info: UpstreamInfo;
  onChanged: () => void;
  onError: (message: string) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [exists, setExists] = useState<boolean | null>(null);
  const [cacheBust, setCacheBust] = useState(0);
  if (info.builtin) return null;

  const iconUrl = `${providerCustomIconUrl(info.name)}?v=${cacheBust}`;

  const upload = async (file: File) => {
    setBusy(true);
    try {
      await api.putProviderIcon(info.name, await file.arrayBuffer(), file.type);
      setExists(true);
      setCacheBust((value) => value + 1);
      onChanged();
    } catch (err: any) {
      onError(err.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    setBusy(true);
    try {
      await api.deleteProviderIcon(info.name);
      setExists(false);
      setCacheBust((value) => value + 1);
      onChanged();
    } catch (err: any) {
      onError(err.message || 'Could not remove the icon');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex items-center gap-3">
      <span className="w-8 h-8 rounded-full overflow-hidden border border-[var(--rule)] flex items-center justify-center bg-[var(--surface-2)]">
        {exists !== false ? (
          <img
            src={iconUrl}
            alt=""
            aria-hidden="true"
            onError={() => setExists(false)}
            className="w-full h-full object-cover"
            draggable={false}
          />
        ) : (
          <ProviderIcon name={info.name} size="md" />
        )}
      </span>
      <label className={`btn-secondary text-[11px] py-1 px-2 ${busy ? 'pointer-events-none opacity-50' : ''}`}>
        {exists ? 'Replace icon' : 'Upload icon'}
        <input
          type="file"
          accept={ACCEPTED_IMAGES}
          className="sr-only"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void upload(file);
            e.currentTarget.value = '';
          }}
        />
      </label>
      {exists ? (
        <button
          type="button"
          className="btn-secondary text-[11px] py-1 px-2"
          disabled={busy}
          onClick={() => void remove()}
        >
          Remove
        </button>
      ) : null}
      <span className="text-[11px] text-[var(--muted)]">PNG, JPEG, WebP, or SVG up to 256 KiB.</span>
    </div>
  );
}
