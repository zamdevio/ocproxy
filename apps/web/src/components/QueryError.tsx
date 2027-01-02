/** Shared inline error for page queries: surfaces the message with a retry. */
export function QueryError({
  error,
  onRetry,
  label = 'Could not load this page',
}: {
  error: unknown;
  onRetry: () => void;
  label?: string;
}) {
  const message =
    error instanceof Error ? error.message : typeof error === 'string' ? error : String(error ?? 'Unknown error');
  return (
    <div className="bg-[var(--surface)] border border-[var(--danger)]/40 rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
      <div className="min-w-0">
        <div className="text-xs font-semibold text-[var(--danger)]">{label}</div>
        <div className="text-[11px] text-[var(--muted)] break-words mt-0.5">{message}</div>
      </div>
      <button type="button" className="btn-secondary text-xs" onClick={onRetry}>
        Retry
      </button>
    </div>
  );
}
