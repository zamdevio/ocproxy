/** Deep-link chip into the Policies board (same store fields as entity pages). */
export function PolicyChip({
  type,
  name,
  summary,
}: {
  type: 'tokens' | 'providers' | 'upstreams' | 'nodes' | 'rules';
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
      className="chip chip-muted max-w-full hover:text-[var(--ink)] hover:border-[var(--rule-strong)] transition-colors"
    >
      <span className="text-[11px] text-[var(--accent)] shrink-0">policy</span>
      <span className="truncate font-mono-data">{summary}</span>
    </button>
  );
}

export function tokenPolicySummary(data: {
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
      ? `prv ${(data.upstreams ?? (data.upstream ? [data.upstream] : [])).length}`
      : null,
  ].filter(Boolean);
  return parts.join(' · ');
}

export function upstreamPolicySummary(cfg: {
  rate_limit?: { requests_per_minute?: number };
  concurrency?: number;
}): string {
  return [
    cfg.rate_limit?.requests_per_minute != null ? `${cfg.rate_limit.requests_per_minute} rpm` : 'no rpm',
    cfg.concurrency != null ? `c${cfg.concurrency}` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}
