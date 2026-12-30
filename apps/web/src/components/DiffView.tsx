import type { DiffRow } from '../lib/diff';

/**
 * Git-style diff renderer: red `-` rows, green `+` rows, muted `··· skipped ···`
 * markers, and unchanged context rows in the key column color.
 */
export function DiffView({ rows }: { rows: DiffRow[] }) {
  if (rows.length === 0) {
    return <p className="text-xs text-[var(--muted)]">No differences.</p>;
  }
  return (
    <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg font-mono-data text-xs overflow-hidden">
      {rows.map((row, index) => {
        if (row.kind === 'gap') {
          return (
            <div
              key={`gap-${index}-${row.text}`}
              className="px-3 py-1 text-[var(--muted)] justify-center flex items-center bg-[var(--surface-2)]/40"
            >
              {row.text}
            </div>
          );
        }
        const sign = row.kind === 'del' ? '−' : row.kind === 'add' ? '+' : ' ';
        const color =
          row.kind === 'del'
            ? 'text-[var(--danger)] bg-[var(--danger)]/5'
            : row.kind === 'add'
              ? 'text-[var(--live)] bg-[var(--live)]/5'
              : 'text-[var(--ink)]';
        return (
          <div key={`${row.kind}-${index}-${row.text}`} className={`px-3 py-1.5 flex gap-2 ${color}`}>
            <span className="shrink-0 w-3 select-none">{sign}</span>
            <span className="break-all">{row.text}</span>
          </div>
        );
      })}
    </div>
  );
}
