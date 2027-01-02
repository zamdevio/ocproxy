import { useMemo, useState } from 'react';
import { Toggle } from './Toggle';

/** Unique sorted model ids available from the selected providers. */
export function modelsForProviders(modelsByProvider: Record<string, string[]>, providers: string[]): string[] {
  const out = new Set<string>();
  for (const provider of providers) {
    for (const model of modelsByProvider[provider] ?? []) {
      if (model.trim()) out.add(model.trim());
    }
  }
  return [...out].sort((a, b) => a.localeCompare(b));
}

/** Toggle one model in an allowlist; empty allowlist means every available model is allowed. */
export function toggleAllowedModel(selected: string[], available: string[], model: string): string[] {
  const allAllowed = selected.length === 0;
  const current = allAllowed ? available : selected;
  const next = current.includes(model) ? current.filter((item) => item !== model) : [...current, model];
  const coversAll = available.length > 0 && available.every((item) => next.includes(item));
  return coversAll ? [] : next;
}

/** Pick models allowed for a node token from its selected providers. */
export function ModelAllowlistPicker({
  providers,
  modelsByProvider,
  selected,
  onChange,
  loading = false,
  error = null,
  emptyNote = 'Leave empty to allow every model on the selected providers.',
}: {
  providers: string[];
  modelsByProvider: Record<string, string[]>;
  selected: string[];
  onChange: (next: string[]) => void;
  loading?: boolean;
  error?: string | null;
  emptyNote?: string;
}) {
  const [query, setQuery] = useState('');
  const available = useMemo(() => modelsForProviders(modelsByProvider, providers), [modelsByProvider, providers]);
  const visible = available.filter((model) => {
    const q = query.trim().toLowerCase();
    return !q || model.toLowerCase().includes(q);
  });
  const allAllowed = selected.length === 0;
  const selectedSet = new Set(selected);
  const checkedSet = allAllowed ? new Set(available) : selectedSet;
  const toggle = (model: string) => onChange(toggleAllowedModel(selected, available, model));

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] font-medium text-[var(--muted)]">Allowed models</span>
        <span className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
          <Toggle checked={allAllowed} onChange={(next) => onChange(next ? [] : available)} label="Allow all models" />
          <button
            type="button"
            className={allAllowed ? 'text-[var(--ink)]' : 'hover:text-[var(--ink)]'}
            onClick={() => onChange([])}
          >
            Allow all models
          </button>
        </span>
      </div>
      {providers.length === 0 ? (
        <p className="text-[11px] text-[var(--muted)]">Pick providers first to choose from their models.</p>
      ) : loading ? (
        <p className="text-[11px] text-[var(--muted)] animate-pulse">Loading provider models…</p>
      ) : error ? (
        <p className="text-[11px] text-[var(--danger)]">{error}</p>
      ) : available.length === 0 ? (
        <p className="text-[11px] text-[var(--muted)]">
          No cached models for the selected providers. Refresh provider models on the Models page or leave this empty.
        </p>
      ) : (
        <>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Filter models"
            aria-label="Filter models"
            className="w-full font-mono-data"
          />
          <div className="max-h-40 overflow-y-auto border border-[var(--rule)] rounded-md divide-y divide-[var(--rule)]">
            {visible.length === 0 ? (
              <p className="px-3 py-2 text-[11px] text-[var(--muted)]">No models match that filter.</p>
            ) : (
              visible.map((model) => (
                <div key={model} className="flex items-center gap-2 px-3 py-1.5">
                  <Toggle checked={checkedSet.has(model)} onChange={() => toggle(model)} label={model} />
                  <button
                    type="button"
                    onClick={() => toggle(model)}
                    className="min-w-0 flex-1 text-left font-mono-data text-[11px] text-[var(--ink)] truncate cursor-pointer"
                  >
                    {model}
                  </button>
                </div>
              ))
            )}
          </div>
        </>
      )}
      {allAllowed ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="chip chip-live font-mono-data">
            {available.length > 0 ? `All ${available.length} models allowed` : 'All models allowed'}
          </span>
          <span className="text-[var(--muted)]">Toggle any model off to restrict the list.</span>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="chip chip-muted font-mono-data">
            {selected.length} model{selected.length === 1 ? '' : 's'} allowed
          </span>
          {available.length > 0 ? (
            <span className="text-[var(--muted)]">of {available.length} available</span>
          ) : (
            <span className="text-[var(--muted)]">{emptyNote}</span>
          )}
        </div>
      )}
    </div>
  );
}
