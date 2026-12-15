/** Deep-link chip into the Policies board (same store fields as entity pages). */
export function PolicyChip({
  type,
  name,
  summary,
}: {
  type: 'clients' | 'upstreams' | 'nodes' | 'rules';
  name: string;
  summary: string;
}) {
  return (
    <button
      type="button"
      title="Open in Policies"
      onClick={() => {
        window.location.hash = `#/policies?type=${type}&name=${encodeURIComponent(name)}`;
      }}
      className="inline-flex max-w-full items-center gap-1.5 rounded border border-[var(--rule)] bg-[var(--surface-2)] px-2 py-0.5 text-[11px] font-mono-data text-[var(--muted)] hover:text-[var(--ink)] hover:border-[var(--rule-strong)] transition-colors"
    >
      <span className="uppercase tracking-wide text-[10px] text-[var(--accent)] shrink-0">policy</span>
      <span className="truncate">{summary}</span>
    </button>
  );
}

export function clientPolicySummary(data: {
  rate_limit?: { requests_per_minute?: number } | number;
  allowed_models?: string[];
  denied_models?: string[];
  upstreams?: string[];
  upstream?: string;
}): string {
  const rpm = typeof data.rate_limit === 'number' ? data.rate_limit : data.rate_limit?.requests_per_minute;
  const parts = [
    rpm != null ? `${rpm} rpm` : 'no rpm',
    data.allowed_models?.length ? `allow ${data.allowed_models.length}` : null,
    data.denied_models?.length ? `deny ${data.denied_models.length}` : null,
    (data.upstreams?.length ? data.upstreams : data.upstream ? [data.upstream] : []).length
      ? `up ${(data.upstreams ?? (data.upstream ? [data.upstream] : [])).length}`
      : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function upstreamPolicySummary(cfg: {
  rate_limit?: { requests_per_minute?: number };
  concurrency?: number;
  weight?: number;
}): string {
  return [
    cfg.rate_limit?.requests_per_minute != null ? `${cfg.rate_limit.requests_per_minute} rpm` : 'no rpm',
    cfg.concurrency != null ? `c${cfg.concurrency}` : null,
    cfg.weight != null ? `w${cfg.weight}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
