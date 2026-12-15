import { useEffect, useId, useMemo, useRef, useState } from 'react';

export interface EntityOption {
  value: string;
  label?: string;
  hint?: string;
  /** Extra searchable tokens (url, type, scopes, …). */
  keywords?: string[];
}

/**
 * Searchable single-select. Submitters must pick a listed value (or an allowAny
 * sentinel like `*`). Typing alone does not count as a selection.
 * Filters across value, label, hint, and keywords (name / url / type).
 */
export function EntityPicker({
  label,
  options,
  value,
  onChange,
  allowAny,
  anyLabel = 'Any (*)',
  placeholder = 'Search name, url, type…',
  disabled,
  required = true,
  emptyLabel = 'No matches.',
}: {
  label: string;
  options: EntityOption[];
  value: string;
  onChange: (next: string) => void;
  allowAny?: boolean;
  anyLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  required?: boolean;
  emptyLabel?: string;
}) {
  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');

  const catalog = useMemo(() => {
    const base = options.map((opt) => ({
      value: opt.value,
      label: opt.label ?? opt.value,
      hint: opt.hint,
      keywords: opt.keywords ?? [],
    }));
    if (allowAny) {
      return [
        { value: '*', label: anyLabel, hint: undefined as string | undefined, keywords: [] as string[] },
        ...base,
      ];
    }
    return base;
  }, [allowAny, anyLabel, options]);

  const selected = catalog.find((item) => item.value === value);
  const filterText = query.trim().toLowerCase();
  const visible = catalog.filter((item) => {
    if (!filterText) return true;
    const hay = [item.value, item.label, item.hint ?? '', ...item.keywords].join(' ').toLowerCase();
    return hay.includes(filterText);
  });

  useEffect(() => {
    if (!open) return;
    const onDoc = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQuery('');
      return;
    }
    searchRef.current?.focus();
  }, [open]);

  const pick = (next: string) => {
    onChange(next);
    setOpen(false);
    setQuery('');
  };

  const clear = () => {
    onChange('');
    setQuery('');
  };

  return (
    <div ref={rootRef} className="space-y-1 relative">
      <div className="flex items-center justify-between gap-2">
        <span className="block text-[12px] font-medium text-[var(--muted)]">{label}</span>
        {required && !value ? (
          <span className="text-[10px] font-mono-data text-[var(--warn)]">pick required</span>
        ) : null}
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-3 py-2 rounded-md border border-[var(--rule)] bg-[var(--surface)] text-left font-mono-data text-xs hover:border-[var(--rule-strong)] disabled:opacity-50"
      >
        <span className={selected ? 'text-[var(--ink)] truncate' : 'text-[var(--muted)] truncate'}>
          {selected ? selected.label : placeholder}
        </span>
        <span className="text-[var(--muted)] shrink-0">{open ? '▴' : '▾'}</span>
      </button>
      {value && !selected ? (
        <p className="text-[11px] text-[var(--danger)]">
          `{value}` is not in the list
          {options.length === 0
            ? ' (nothing loaded yet — close and Refresh).'
            : '. Clear and pick an existing entry.'}
        </p>
      ) : null}
      {open ? (
        <div
          id={listId}
          className="absolute z-20 left-0 right-0 mt-1 rounded-md border border-[var(--rule)] bg-[var(--surface)] shadow-md overflow-hidden"
        >
          <div className="p-2 border-b border-[var(--rule)] space-y-1">
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={placeholder}
              aria-label={`Filter ${label}`}
              className="w-full font-mono-data text-xs"
            />
            <p className="text-[10px] text-[var(--muted)]">Filters name, url, and type</p>
          </div>
          <div className="max-h-48 overflow-y-auto divide-y divide-[var(--rule)]">
            {options.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[var(--muted)]">No entities loaded yet.</p>
            ) : visible.length === 0 ? (
              <p className="px-3 py-2 text-xs text-[var(--muted)]">{emptyLabel}</p>
            ) : (
              visible.map((item) => {
                const active = item.value === value;
                return (
                  <button
                    type="button"
                    key={item.value}
                    aria-pressed={active}
                    onClick={() => pick(item.value)}
                    className={`w-full text-left px-3 py-2 text-xs font-mono-data ${
                      active
                        ? 'bg-[var(--surface-2)] text-[var(--ink)]'
                        : 'text-[var(--muted)] hover:bg-[var(--surface-2)]'
                    }`}
                  >
                    <span className="block truncate text-[var(--ink)]">{item.label}</span>
                    {item.hint ? (
                      <span className="block text-[11px] text-[var(--muted)] truncate">{item.hint}</span>
                    ) : null}
                  </button>
                );
              })
            )}
          </div>
          {value ? (
            <div className="border-t border-[var(--rule)] p-2">
              <button type="button" onClick={clear} className="btn-secondary text-[11px] py-1 px-2 w-full">
                Clear selection
              </button>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

export function isPickedEntity(value: string, options: EntityOption[], allowAny = false): boolean {
  if (!value) return false;
  if (allowAny && value === '*') return true;
  return options.some((opt) => opt.value === value);
}
