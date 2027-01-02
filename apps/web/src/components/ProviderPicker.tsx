import { useMemo, useState } from 'react';
import { ProviderIcon } from './ProviderIcon';
import { Toggle } from './Toggle';

export interface ProviderChoice {
  name: string;
  type: string;
  enabled: boolean;
  builtin: boolean;
}

/** Normalize an `/api/providers` payload into picker options. */
export function providerChoices(payload: any): ProviderChoice[] {
  const list = Array.isArray(payload) ? payload : Array.isArray(payload?.upstreams) ? payload.upstreams : [];
  return list
    .map((item: any) => ({
      name: String(item?.name ?? ''),
      type: String(item?.type ?? 'upstream'),
      enabled: item?.enabled !== false,
      builtin: Boolean(item?.builtin),
    }))
    .filter((item: ProviderChoice) => item.name.length > 0);
}

export function ProviderPicker({
  options,
  selected,
  onChange,
  loading,
  error,
  emptyNote = 'Nothing selected: the token gets the default provider, else every enabled one.',
}: {
  options: ProviderChoice[];
  selected: string[];
  onChange: (next: string[]) => void;
  loading: boolean;
  error: string | null;
  emptyNote?: string;
}) {
  const [query, setQuery] = useState('');
  const selectedSet = useMemo(() => new Set(selected), [selected]);
  const selectedEnabled = options.filter((item) => selectedSet.has(item.name) && item.enabled).length;
  const visible = options.filter((item) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return item.name.toLowerCase().includes(q) || item.type.toLowerCase().includes(q);
  });

  const toggle = (name: string) => {
    if (selectedSet.has(name)) onChange(selected.filter((item) => item !== name));
    else onChange([...selected, name]);
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[12px] font-medium text-[var(--muted)]">Allowed providers</span>
        <div className="flex gap-2">
          <button
            type="button"
            className="btn-secondary text-[11px] py-1 px-2"
            onClick={() => onChange(options.filter((item) => item.enabled).map((item) => item.name))}
            disabled={options.length === 0}
          >
            Select enabled
          </button>
          <button
            type="button"
            className="btn-secondary text-[11px] py-1 px-2"
            onClick={() => onChange([])}
            disabled={selected.length === 0}
          >
            Clear
          </button>
        </div>
      </div>
      <input
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Filter providers"
        aria-label="Filter providers"
        className="w-full font-mono-data"
      />
      <div className="max-h-52 overflow-y-auto border border-[var(--rule)] rounded-md divide-y divide-[var(--rule)]">
        {loading ? (
          <output className="block px-3 py-3 text-xs text-[var(--muted)] animate-pulse">Loading providers</output>
        ) : error ? (
          <p className="px-3 py-3 text-xs text-[var(--danger)]">{error}</p>
        ) : visible.length === 0 ? (
          <p className="px-3 py-3 text-xs text-[var(--muted)]">
            {options.length === 0 ? 'No providers configured.' : 'No providers match that filter.'}
          </p>
        ) : (
          visible.map((item) => {
            const checked = selectedSet.has(item.name);
            return (
              <div
                key={item.name}
                className={`flex items-center gap-3 px-3 py-2 ${
                  checked ? 'bg-[var(--surface-2)]' : 'hover:bg-[var(--surface-2)]'
                }`}
              >
                <Toggle checked={checked} onChange={() => toggle(item.name)} label={item.name} />
                <ProviderIcon name={item.name} size="sm" />
                <button
                  type="button"
                  className="min-w-0 flex-1 text-left cursor-pointer"
                  onClick={() => toggle(item.name)}
                >
                  <span className="block font-mono-data text-xs text-[var(--ink)] truncate">{item.name}</span>
                  <span className="block text-[11px] text-[var(--muted)]">
                    {item.type}
                    {item.builtin ? ' · built-in' : ' · custom'}
                    {item.enabled ? '' : ' · disabled'}
                  </span>
                </button>
              </div>
            );
          })
        )}
      </div>
      {selected.length > 0 ? (
        <div className="flex flex-wrap items-center gap-2 text-[11px]">
          <span className="chip chip-muted font-mono-data">
            {selected.length} provider{selected.length === 1 ? '' : 's'} selected
          </span>
          <span className="text-[var(--muted)]">
            {selectedEnabled} enabled
            {selected.length > selectedEnabled ? ` · ${selected.length - selectedEnabled} disabled` : ''}
          </span>
        </div>
      ) : (
        <p className="text-[11px] text-[var(--muted)]">{emptyNote}</p>
      )}
    </div>
  );
}
