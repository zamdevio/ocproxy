import type React from 'react';

export interface Column<T> {
  key: string;
  header: React.ReactNode;
  /** Right-aligned columns (numbers and the action cell). */
  align?: 'left' | 'right';
  /** Extra cell classes; truncation for long values belongs here. */
  cellClass?: string;
  /** Truncate + full value on hover. Use for provider lists, model lists. */
  truncate?: boolean;
  /** Optional explicit column width (CSS length or percentage). */
  width?: string;
  /** Hide this secondary column below a viewport breakpoint. */
  hideBelow?: 'sm' | 'md' | 'lg' | 'xl';
  title?: (row: T) => string | undefined;
  render: (row: T) => React.ReactNode;
}

interface DataTableProps<T> {
  columns: Array<Column<T>>;
  rows: T[];
  rowKey: (row: T) => string;
  rowClass?: (row: T) => string;
  /** Keep dense tables readable on narrow screens with an inner scroll. */
  minWidth?: string;
}

/**
 * Shared list table: one column model, no page-level horizontal scroll (long
 * values truncate with the full value on hover), and a consistent header/row
 * chrome across routing and list pages. Paging lives in `<Pager />`.
 */
export function DataTable<T>({ columns, rows, rowKey, rowClass, minWidth }: DataTableProps<T>) {
  return (
    <div className="w-full overflow-hidden">
      <div className="overflow-x-auto">
        <table
          className="w-full table-fixed text-left border-collapse text-xs"
          style={minWidth ? { minWidth } : undefined}
        >
          <colgroup>
            {columns.map((col) => (
              <col key={col.key} style={col.width ? { width: col.width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
              {columns.map((col) => (
                <th
                  key={col.key}
                  className={`py-2 px-2.5 sm:px-3 font-semibold ${col.align === 'right' ? 'text-right' : ''} ${
                    col.truncate ? 'max-w-0' : ''
                  }`}
                >
                  {col.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-[var(--rule)] font-mono-data">
            {rows.map((row) => (
              <tr
                key={rowKey(row)}
                className={`hover:bg-[var(--hover-fill)] transition-colors ${rowClass?.(row) ?? ''}`}
              >
                {columns.map((col) => (
                  <td
                    key={col.key}
                    className={`py-2 px-2.5 sm:px-3 align-middle ${col.align === 'right' ? 'text-right' : ''} ${
                      col.truncate ? 'max-w-0 truncate' : ''
                    } ${col.cellClass ?? ''}`}
                    title={col.title?.(row)}
                  >
                    {col.render(row)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export const PAGE_SIZES = [10, 25, 50, 100] as const;

interface PagerProps {
  page: number;
  pageSize: number;
  total: number;
  onPage: (next: number) => void;
  onPageSize: (next: number) => void;
}

/**
 * Shared pager. Page is 1-based. Presets come from the phase doc; a custom
 * size is accepted through the input, clamped to 1..1000.
 */
export function Pager({ page, pageSize, total, onPage, onPageSize }: PagerProps) {
  const pages = Math.max(1, Math.ceil(total / Math.max(1, pageSize)));
  const clamped = Math.min(Math.max(1, page), pages);
  const from = total === 0 ? 0 : (clamped - 1) * pageSize + 1;
  const to = Math.min(total, clamped * pageSize);
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5 border-t border-[var(--rule)] text-[11px] text-[var(--muted)]">
      <span className="tabular-nums">{total === 0 ? '0 items' : `${from}–${to} of ${total}`}</span>
      <div className="flex items-center gap-2">
        <label className="flex items-center gap-1.5">
          <span>Rows</span>
          <select
            value={PAGE_SIZES.includes(pageSize as (typeof PAGE_SIZES)[number]) ? String(pageSize) : 'custom'}
            onChange={(e) => {
              const value = e.target.value;
              if (value === 'custom') return;
              onPageSize(Number(value));
              onPage(1);
            }}
            className="text-[11px] py-0.5 px-1.5"
            aria-label="Rows per page"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
            <option value="custom">Custom</option>
          </select>
        </label>
        <input
          type="number"
          min={1}
          max={1000}
          value={pageSize}
          aria-label="Custom rows per page"
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isFinite(next) && next >= 1) {
              onPageSize(Math.min(1000, Math.round(next)));
              onPage(1);
            }
          }}
          className="w-14 text-[11px] py-0.5 px-1.5 tabular-nums"
        />
        <button
          type="button"
          className="btn-secondary text-[11px] py-0.5 px-2 disabled:opacity-40"
          disabled={clamped <= 1}
          onClick={() => onPage(clamped - 1)}
          aria-label="Previous page"
        >
          Prev
        </button>
        <span className="tabular-nums">
          {clamped} / {pages}
        </span>
        <button
          type="button"
          className="btn-secondary text-[11px] py-0.5 px-2 disabled:opacity-40"
          disabled={clamped >= pages}
          onClick={() => onPage(clamped + 1)}
          aria-label="Next page"
        >
          Next
        </button>
      </div>
    </div>
  );
}

/** Slice a client-side list for the pager (small fixed lists only). */
export function pageSlice<T>(rows: T[], page: number, pageSize: number): T[] {
  const pages = Math.max(1, Math.ceil(rows.length / Math.max(1, pageSize)));
  const clamped = Math.min(Math.max(1, page), pages);
  const start = (clamped - 1) * pageSize;
  return rows.slice(start, start + pageSize);
}
