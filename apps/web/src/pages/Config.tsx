import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { Dialog } from '../components/Dialog';
import { DiffView } from '../components/DiffView';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { type DiffRow, diffRows, flattenConfig } from '../lib/diff';
import { configNames, configOwner, configPage, configSection, isManagedConfigKey, itemHref } from '../lib/hashItem';
import { sectionHref } from '../lib/sectionLink';
import { usePageRefresh } from '../usePageRefresh';

function stringify(value: unknown): string {
  if (value === undefined) return '';
  if (typeof value === 'string') return value;
  return JSON.stringify(value);
}

function parseValue(raw: string): unknown {
  const trimmed = raw.trim();
  if (trimmed === 'true') return true;
  if (trimmed === 'false') return false;
  if (trimmed === 'null') return null;
  if (/^-?\d+(\.\d+)?$/.test(trimmed)) return Number(trimmed);
  if (trimmed.startsWith('[') || trimmed.startsWith('{')) return JSON.parse(trimmed);
  return raw;
}

function isSecretKey(key: string, value?: unknown): boolean {
  return (
    value === '***' ||
    /(?:^|\.)(?:token|token_hash|api_key|session|proxy_token|authorization|password)(?:\.|$)/i.test(key)
  );
}

function deepMergePreview(base: unknown, incoming: unknown): unknown {
  if (
    base !== null &&
    typeof base === 'object' &&
    !Array.isArray(base) &&
    incoming !== null &&
    typeof incoming === 'object' &&
    !Array.isArray(incoming)
  ) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
      out[key] = key in out ? deepMergePreview(out[key], value) : value;
    }
    return out;
  }
  return incoming;
}

/** Raw config keys for settings without a dedicated form (get/set/unset, validate, import dry-run). */
export function ConfigView() {
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [importText, setImportText] = useState('');
  const [importReplace, setImportReplace] = useState(false);
  const [importPlan, setImportPlan] = useState<{ changed: string[]; kept: string[]; unknown: string[] } | null>(null);
  const [importDiff, setImportDiff] = useState<DiffRow[] | null>(null);
  const [unsetKey, setUnsetKey] = useState<string | null>(null);
  const { showToast } = useToast();

  const load = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const cfg = await api.getConfig();
      setConfig(cfg);
      try {
        const validation = await api.validateConfig();
        if (!validation?.valid) showToast('Config validation failed', 'error');
      } catch {
        showToast('Config validation failed', 'error');
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load config', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load(false);
  }, []);

  usePageRefresh(() => load(true), 'config');

  const rows = config ? [...flattenConfig(config).entries()].filter(([key]) => key !== '_reload_error') : [];
  const visible = rows.filter(([key]) => !filter.trim() || key.toLowerCase().includes(filter.trim().toLowerCase()));
  const current = selected ? rows.find(([key]) => key === selected) : undefined;
  const currentKey = current?.[0] ?? null;
  const currentValue = current?.[1];
  const tokenNames = configNames(config?.clients);
  const providerNames = configNames(config?.upstreams);
  const ownerNames = [...tokenNames, ...providerNames];
  const selectedOwner = currentKey ? configOwner(currentKey, ownerNames) : null;
  const selectedPage = currentKey ? configPage(currentKey) : null;
  const managed = Boolean(currentKey && isManagedConfigKey(currentKey));

  const select = (key: string) => {
    setSelected(key);
    const found = rows.find(([rowKey]) => rowKey === key);
    setEditValue(isSecretKey(key, found?.[1]) ? '' : stringify(found?.[1]));
  };

  const closeEditor = () => {
    setSelected(null);
    setEditValue('');
  };

  const openOwner = (kind: 'token' | 'provider', name: string) => {
    window.location.hash = itemHref(kind === 'token' ? 'tokens' : 'providers', name);
  };

  const saveKey = async (e: FormEvent) => {
    e.preventDefault();
    if (!selected || isManagedConfigKey(selected)) return;
    try {
      let parsed: any;
      try {
        parsed = parseValue(editValue);
      } catch {
        showToast('Value is not valid JSON', 'error');
        return;
      }
      if (isSecretKey(selected, currentValue) && (parsed === '' || parsed === '***')) {
        showToast('Leave the secret blank to keep the stored value', 'error');
        return;
      }
      await api.setConfigKey(selected, parsed);
      showToast(`${selected} updated`, 'success');
      closeEditor();
      await load(true);
    } catch (err: any) {
      showToast(err.message || 'Could not update key', 'error');
    }
  };

  const dryRun = async (e: FormEvent) => {
    e.preventDefault();
    let parsed: any;
    try {
      parsed = JSON.parse(importText) as { config?: unknown };
    } catch {
      showToast('Not valid JSON', 'error');
      return;
    }
    try {
      const plan = await api.importConfig(parsed?.config ?? parsed, { replace: importReplace, dryRun: true });
      setImportPlan({ changed: plan.changed ?? [], kept: plan.kept ?? [], unknown: plan.unknown ?? [] });
      const incoming = parsed?.config ?? parsed;
      const preview = importReplace ? incoming : deepMergePreview(config, incoming);
      setImportDiff(diffRows(config, preview, { mask: (key) => isSecretKey(key) }));
    } catch (err: any) {
      showToast(err.message || 'Validation failed', 'error');
    }
  };

  if (loading && !config) return <LoadingBlock label="Loading configuration" />;

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        title="Config"
        description={
          <>
            Raw <span className="font-mono-data">config.json</span> keys, validation, and an import dry-run diff. Keys
            that have their own page are read-only here; Edit opens that page. Secret-bearing keys can only be read or
            changed from this machine.
          </>
        }
      />

      {(config as any)?._reload_error ? (
        <div className="p-3 text-xs text-[var(--danger)] bg-[var(--danger)]/10 border border-[var(--danger)] rounded-md space-y-2">
          <p>Last good config shown. Reload error: {String((config as any)._reload_error)}</p>
          {/newer than this CLI/.test(String((config as any)._reload_error)) ? (
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                const supported = String((config as any)._reload_error).match(/supports \((\d+)\)/)?.[1];
                if (!supported) {
                  showToast('Could not read the supported schema version', 'error');
                  return;
                }
                void api
                  .setConfigKey('schema_version', Number(supported))
                  .then(() => {
                    showToast('Restored the supported schema version', 'success');
                    return load(true);
                  })
                  .catch((err: Error) => showToast(err.message || 'Could not restore schema version', 'error'));
              }}
            >
              Restore supported schema
            </button>
          ) : null}
        </div>
      ) : null}

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
        <div className="p-3 border-b border-[var(--rule)] flex items-center justify-between gap-3">
          <span className="text-xs font-semibold text-[var(--muted)]">{visible.length} keys</span>
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter keys…"
              className="w-56 font-mono-data text-xs"
            />
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() =>
                void api
                  .validateConfig()
                  .then((res) =>
                    showToast(res?.valid ? 'Config is valid' : 'Config is invalid', res?.valid ? 'success' : 'error'),
                  )
                  .catch((err: any) => showToast(err.message || 'Validation failed', 'error'))
              }
            >
              Validate config
            </button>
          </div>
        </div>
        <div className="max-h-[560px] overflow-y-auto divide-y divide-[var(--rule)] font-mono-data text-xs">
          {visible.map(([key, value]) => (
            <button
              type="button"
              key={key}
              className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-[var(--surface-2)] ${
                selected === key ? 'bg-[var(--surface-2)]' : ''
              }`}
              onClick={() => select(key)}
            >
              <span className="text-[var(--ink)] truncate">{key}</span>
              <span className="text-[var(--muted)] truncate max-w-[45%]">
                {isSecretKey(key, value) ? '***' : stringify(value)}
              </span>
            </button>
          ))}
        </div>
      </div>

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-3 shadow-xs">
        <h2 className="text-sm font-semibold">Import with dry-run diff</h2>
        <p className="text-xs text-[var(--muted)]">
          Paste a config to preview the exact key changes. <span className="font-mono-data">***</span> keeps the current
          secret; nothing is written until you confirm.
        </p>
        <form onSubmit={dryRun} className="space-y-3">
          <textarea
            rows={4}
            value={importText}
            onChange={(e) => setImportText(e.target.value)}
            placeholder="Paste config JSON…"
            className="w-full font-mono-data text-xs"
          />
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-[var(--muted)]">
              <Toggle checked={importReplace} onChange={setImportReplace} label="Replace the whole config" />
              Replace the whole config
            </div>
            <button type="submit" className="btn-secondary text-xs">
              Check diff
            </button>
          </div>
        </form>
      </div>

      <Dialog isOpen={Boolean(selected && currentKey)} onClose={closeEditor} title={currentKey ?? ''} wide>
        {currentKey ? (
          <div className="space-y-3">
            <p className="text-[11px] text-[var(--muted)]">
              {managed
                ? 'Read-only. Change this on its own page.'
                : isSecretKey(currentKey, currentValue)
                  ? 'Secret value hidden. Type a replacement or leave blank to keep.'
                  : 'Current value'}
            </p>
            {currentKey === 'schema_version' ? (
              <p className="text-xs text-[var(--muted)]">
                Read-only. config migrate owns this number. A hand-edited future version can be restored from the reload
                error on the page.
              </p>
            ) : managed ? (
              <div className="space-y-3">
                <pre className="whitespace-pre-wrap break-all font-mono-data text-xs text-[var(--ink)]">
                  {isSecretKey(currentKey, currentValue) ? '***' : stringify(currentValue)}
                </pre>
                {selectedOwner ? (
                  <button
                    type="button"
                    className="btn-secondary text-xs w-full"
                    onClick={() => {
                      closeEditor();
                      openOwner(selectedOwner.kind, selectedOwner.name);
                    }}
                  >
                    Edit {selectedOwner.kind === 'token' ? 'token' : 'provider'} {selectedOwner.name}
                  </button>
                ) : selectedPage ? (
                  <button
                    type="button"
                    className="btn-secondary text-xs w-full"
                    onClick={() => {
                      closeEditor();
                      const section = currentKey ? configSection(currentKey) : null;
                      window.location.hash = section
                        ? sectionHref(selectedPage.view, section)
                        : `#/${selectedPage.view}`;
                    }}
                  >
                    Edit on {selectedPage.label}
                  </button>
                ) : null}
              </div>
            ) : (
              <form onSubmit={saveKey} className="space-y-3">
                <textarea
                  rows={5}
                  value={editValue}
                  onChange={(e) => setEditValue(e.target.value)}
                  placeholder={isSecretKey(currentKey, currentValue) ? 'unchanged' : 'JSON or plain string'}
                  className="w-full font-mono-data text-xs"
                />
                <div className="flex justify-end gap-2">
                  <button type="button" className="btn-secondary text-xs" onClick={() => setUnsetKey(currentKey)}>
                    Unset
                  </button>
                  <button type="submit" className="btn-primary text-xs">
                    Set
                  </button>
                </div>
              </form>
            )}
          </div>
        ) : null}
      </Dialog>

      <Dialog
        isOpen={Boolean(importPlan)}
        onClose={() => {
          setImportPlan(null);
          setImportDiff(null);
        }}
        title={importReplace ? 'Replace configuration' : 'Merge configuration'}
        wide
      >
        <div className="space-y-3">
          {importPlan && importPlan.unknown.length > 0 ? (
            <div className="text-[11px] text-[var(--warn)] bg-[var(--warn)]/10 border border-[var(--warn)] rounded-md p-2.5">
              <p className="font-medium">
                {importPlan.unknown.length} unknown key(s) will be ignored (not in the config schema):
              </p>
              <p className="font-mono-data break-all mt-1">{importPlan.unknown.join(', ')}</p>
            </div>
          ) : null}
          {importPlan && importPlan.kept.length > 0 ? (
            <p className="text-[11px] text-[var(--muted)]">
              Keeps {importPlan.kept.length} current secret(s) in place.
            </p>
          ) : null}
          {importDiff ? <DiffView rows={importDiff} /> : <p className="text-xs text-[var(--muted)]">No differences.</p>}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                setImportPlan(null);
                setImportDiff(null);
              }}
            >
              Cancel
            </button>
            <button
              type="button"
              className={importReplace ? 'btn-danger text-xs' : 'btn-primary text-xs'}
              onClick={() => {
                let parsed: any;
                try {
                  parsed = JSON.parse(importText) as { config?: unknown };
                } catch {
                  return;
                }
                void api
                  .importConfig(parsed?.config ?? parsed, { replace: importReplace })
                  .then((res) => {
                    setImportPlan(null);
                    setImportDiff(null);
                    setImportText('');
                    showToast(`Imported (${res.changed?.length ?? 0} key(s) changed)`, 'success');
                    return load(true);
                  })
                  .catch((err: any) => showToast(err.message || 'Import failed', 'error'));
              }}
            >
              Import
            </button>
          </div>
        </div>
      </Dialog>

      <Dialog isOpen={Boolean(unsetKey)} onClose={() => setUnsetKey(null)} title="Unset config key">
        <p className="text-[13px] text-[var(--muted)] mb-5 leading-relaxed">
          Remove {unsetKey ?? 'this key'} from config.json?
        </p>
        <div className="flex justify-end gap-3">
          <button type="button" className="btn-secondary text-xs" onClick={() => setUnsetKey(null)}>
            Cancel
          </button>
          <button
            type="button"
            className="btn-danger text-xs"
            onClick={() => {
              const key = unsetKey;
              if (!key) return;
              void api
                .unsetConfigKey(key)
                .then(() => {
                  setUnsetKey(null);
                  closeEditor();
                  showToast(`${key} unset`, 'success');
                  return load(true);
                })
                .catch((err: any) => showToast(err.message || 'Could not unset key', 'error'));
            }}
          >
            Unset
          </button>
        </div>
      </Dialog>
    </div>
  );
}
