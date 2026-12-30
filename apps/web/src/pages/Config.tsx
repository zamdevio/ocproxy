import { type FormEvent, useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { configNames, configOwner, isManagedConfigKey, itemHref } from '../lib/hashItem';
import { usePageRefresh } from '../usePageRefresh';

function flatten(value: unknown, prefix = '', out: Array<{ key: string; value: unknown }> = []) {
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flatten(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out.push({ key: prefix, value });
  }
  return out;
}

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

/** Raw config keys for settings without a dedicated form (get/set/unset, validate, import dry-run). */
export function ConfigView() {
  const [config, setConfig] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [selected, setSelected] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [importText, setImportText] = useState('');
  const [importReplace, setImportReplace] = useState(false);
  const [importPlan, setImportPlan] = useState<{ changed: string[]; kept: string[] } | null>(null);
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

  const rows = config ? flatten(config).filter((row) => row.key !== '_reload_error') : [];
  const visible = rows.filter((row) => !filter.trim() || row.key.toLowerCase().includes(filter.trim().toLowerCase()));
  const current = visible.find((row) => row.key === selected) ?? null;
  const tokenNames = configNames(config?.clients);
  const providerNames = configNames(config?.upstreams);
  const ownerNames = [...tokenNames, ...providerNames];
  const selectedOwner = current ? configOwner(current.key, ownerNames) : null;
  const managed = Boolean(current && isManagedConfigKey(current.key));

  const select = (key: string) => {
    setSelected(key);
    const found = rows.find((row) => row.key === key);
    setEditValue(isSecretKey(key, found?.value) ? '' : stringify(found?.value));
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
      if (isSecretKey(selected, current?.value) && (parsed === '' || parsed === '***')) {
        showToast('Leave the secret blank to keep the stored value', 'error');
        return;
      }
      await api.setConfigKey(selected, parsed);
      showToast(`${selected} updated`, 'success');
      setEditValue('');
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
      setImportPlan({ changed: plan.changed ?? [], kept: plan.kept ?? [] });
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
            Raw <span className="font-mono-data">config.json</span> keys, validation, and an import dry-run diff. API
            token and provider keys are read-only here; Edit opens that item on its own page. Secret-bearing keys can
            only be read or changed from this machine.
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

      <div className="grid gap-4 md:grid-cols-2">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold">API tokens</h2>
          {tokenNames.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No API tokens in this config.</p>
          ) : (
            <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-md">
              {tokenNames.map((name) => (
                <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="font-mono-data text-xs truncate">{name}</span>
                  <button type="button" className="btn-secondary text-xs" onClick={() => openOwner('token', name)}>
                    Edit
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 space-y-3">
          <h2 className="text-sm font-semibold">Providers</h2>
          {providerNames.length === 0 ? (
            <p className="text-xs text-[var(--muted)]">No providers in this config.</p>
          ) : (
            <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-md">
              {providerNames.map((name) => (
                <div key={name} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span className="font-mono-data text-xs truncate">{name}</span>
                  <button type="button" className="btn-secondary text-xs" onClick={() => openOwner('provider', name)}>
                    Edit
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      <div className="grid gap-5 lg:grid-cols-[1fr_320px]">
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden">
          <div className="p-3 border-b border-[var(--rule)] flex items-center justify-between gap-3">
            <span className="text-xs font-semibold text-[var(--muted)]">{visible.length} keys</span>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter keys…"
              className="w-56 font-mono-data text-xs"
            />
          </div>
          <div className="max-h-[560px] overflow-y-auto divide-y divide-[var(--rule)] font-mono-data text-xs">
            {visible.map((row) => (
              <button
                type="button"
                key={row.key}
                className={`w-full text-left flex items-center justify-between gap-3 px-3 py-2 cursor-pointer hover:bg-[var(--surface-2)] ${
                  selected === row.key ? 'bg-[var(--surface-2)]' : ''
                }`}
                onClick={() => select(row.key)}
              >
                <span className="text-[var(--ink)] truncate">{row.key}</span>
                <span className="text-[var(--muted)] truncate max-w-[45%]">
                  {isSecretKey(row.key, row.value) ? '***' : stringify(row.value)}
                </span>
              </button>
            ))}
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 space-y-4 shadow-xs h-fit">
          <h2 className="text-sm font-semibold">{selected ?? 'Select a key'}</h2>
          {current ? (
            <>
              <p className="text-[11px] text-[var(--muted)]">
                {managed
                  ? 'Read-only. Change this token or provider on its own page.'
                  : isSecretKey(current.key, current.value)
                    ? 'Secret value hidden. Type a replacement or leave blank to keep.'
                    : 'Current value'}
              </p>
              {current.key === 'schema_version' ? (
                <p className="text-xs text-[var(--muted)]">
                  Read-only. config migrate owns this number. A hand-edited future version can be restored from the
                  reload error above.
                </p>
              ) : managed ? (
                <div className="space-y-3">
                  <pre className="whitespace-pre-wrap break-all font-mono-data text-xs text-[var(--ink)]">
                    {isSecretKey(current.key, current.value) ? '***' : stringify(current.value)}
                  </pre>
                  {selectedOwner ? (
                    <button
                      type="button"
                      className="btn-secondary text-xs w-full"
                      onClick={() => openOwner(selectedOwner.kind, selectedOwner.name)}
                    >
                      Edit {selectedOwner.kind === 'token' ? 'token' : 'provider'} {selectedOwner.name}
                    </button>
                  ) : null}
                </div>
              ) : (
                <form onSubmit={saveKey} className="space-y-3">
                  <textarea
                    rows={4}
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    placeholder={isSecretKey(current.key, current.value) ? 'unchanged' : 'JSON or plain string'}
                    className="w-full font-mono-data text-xs"
                  />
                  <div className="flex justify-end gap-2">
                    <button type="button" className="btn-secondary text-xs" onClick={() => setUnsetKey(current.key)}>
                      Unset
                    </button>
                    <button type="submit" className="btn-primary text-xs">
                      Set
                    </button>
                  </div>
                </form>
              )}
            </>
          ) : (
            <p className="text-xs text-[var(--muted)]">Pick a key from the list to inspect or change it.</p>
          )}
          <button
            type="button"
            className="btn-secondary text-xs w-full"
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

      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 space-y-3 shadow-xs">
        <h2 className="text-sm font-semibold">Import with dry-run diff</h2>
        <p className="text-xs text-[var(--muted)]">
          Paste a config to preview which top-level keys would change. <span className="font-mono-data">***</span> keeps
          the current secret; nothing is written until you confirm.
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

      <ConfirmDialog
        isOpen={Boolean(unsetKey)}
        onClose={() => setUnsetKey(null)}
        onConfirm={() => {
          const key = unsetKey;
          if (!key) return;
          void api
            .unsetConfigKey(key)
            .then(() => {
              setUnsetKey(null);
              setSelected(null);
              showToast(`${key} unset`, 'success');
              return load(true);
            })
            .catch((err: any) => showToast(err.message || 'Could not unset key', 'error'));
        }}
        title="Unset config key"
        message={`Remove ${unsetKey ?? 'this key'} from config.json?`}
        confirmText="Unset"
        isDanger
      />
      <ConfirmDialog
        isOpen={Boolean(importPlan)}
        onClose={() => setImportPlan(null)}
        onConfirm={() => {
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
              setImportText('');
              showToast(`Imported (${res.changed?.length ?? 0} key(s) changed)`, 'success');
              return load(true);
            })
            .catch((err: any) => showToast(err.message || 'Import failed', 'error'));
        }}
        title={importReplace ? 'Replace configuration' : 'Merge configuration'}
        message={
          importPlan && importPlan.changed.length > 0
            ? `Changes: ${importPlan.changed.join(', ')}.${importPlan.kept.length ? ` Keeps ${importPlan.kept.length} secret(s).` : ''}`
            : 'No differences from the current config.'
        }
        confirmText="Import"
        isDanger={importReplace}
      />
    </div>
  );
}
