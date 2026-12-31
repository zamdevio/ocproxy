import { useState } from 'react';
import { Dialog } from './Dialog';
import { ProviderIcon } from './ProviderIcon';

const MAX_INLINE = 3;

/**
 * Compact provider roster for a table cell: up to 3 stacked icons, then a
 * `+N` chip that opens the full list. Clicking a provider there jumps to
 * `#/providers?item=<name>`, which auto-opens its edit dialog.
 */
export function ProvidersCell({ names }: { names: string[] }) {
  const [open, setOpen] = useState(false);
  if (names.length === 0) return <span className="text-[var(--muted)]">none</span>;

  const shown = names.slice(0, MAX_INLINE);
  const extra = names.length - shown.length;

  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="flex -space-x-1.5">
        {shown.map((name) => (
          <span key={name} className="rounded-full ring-2 ring-[var(--surface)]" title={name}>
            <ProviderIcon name={name} size="sm" />
          </span>
        ))}
      </span>
      {extra > 0 ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="font-mono-data text-[10px] px-1.5 py-0.5 rounded-full border border-[var(--rule)] bg-[var(--surface-2)] text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--accent)]"
          title={`Show all ${names.length} providers`}
          aria-label={`Show all ${names.length} providers for this token`}
        >
          +{extra}
        </button>
      ) : null}

      <Dialog isOpen={open} onClose={() => setOpen(false)} title="Token providers">
        <div className="space-y-1.5 max-h-80 overflow-y-auto">
          {names.map((name) => (
            <a
              key={name}
              href={`#/providers?item=${encodeURIComponent(name)}`}
              onClick={() => setOpen(false)}
              className="flex items-center gap-3 rounded-md border border-[var(--rule)] px-3 py-2 hover:bg-[var(--surface-2)] hover:border-[var(--accent)] transition-colors"
            >
              <ProviderIcon name={name} size="md" />
              <span className="font-mono-data text-xs text-[var(--ink)] truncate">{name}</span>
            </a>
          ))}
        </div>
      </Dialog>
    </span>
  );
}
