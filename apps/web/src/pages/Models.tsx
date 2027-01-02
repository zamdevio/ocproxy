import React, { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { EmptyState } from '../components/EmptyState';
import { PageHeader } from '../components/PageHeader';
import { PolicyChip } from '../components/PolicyChip';
import { useToast } from '../components/Toasts';
import { recallPage, rememberPage } from '../lib/cache';
import { playgroundHref } from '../lib/playgroundLink';
import { formatDate, useTimeZone } from '../lib/time';
import { usePageRefresh } from '../usePageRefresh';

interface ModelInfo {
  id: string;
  name?: string;
  description?: string;
  context_length?: number;
  max_output?: number;
  pricing_in?: number;
  pricing_out?: number;
  capabilities?: string[];
  quantization?: string;
  created?: string;
  owned_by?: string;
}

interface RichUpstream {
  name: string;
  type: string;
  enabled: boolean;
  source: 'network' | 'cache' | 'ids';
  error?: string;
  models: ModelInfo[];
}

function countSuffix(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(n % 1_000_000 === 0 ? 0 : 1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(n % 1_000 === 0 ? 0 : 1)}K`;
  return String(n);
}

function price(n?: number): string | null {
  if (n === undefined) return null;
  return `$${n.toFixed(n < 1 ? 3 : 2)}`;
}

const PROVIDER_COLORS: Record<string, string> = {
  openai: 'bg-[#10A37F]/15 text-[#10A37F]',
  anthropic: 'bg-[#D97757]/15 text-[#D97757]',
  google: 'bg-[#4285F4]/15 text-[#4285F4]',
  gemini: 'bg-[#4285F4]/15 text-[#4285F4]',
  deepseek: 'bg-[#4D6BFE]/15 text-[#4D6BFE]',
  venice: 'bg-[#8B5CF6]/15 text-[#8B5CF6]',
  openrouter: 'bg-[#7C8AFF]/15 text-[#7C8AFF]',
  'opencode-free': 'bg-[#EAB308]/15 text-[#EAB308]',
  opencode: 'bg-[#EAB308]/15 text-[#EAB308]',
};

function vendorOf(model: ModelInfo, upstream: string): string {
  const owned = model.owned_by?.toLowerCase();
  if (owned) return owned;
  const lower = model.id.toLowerCase();
  if (lower.startsWith('gpt') || lower.startsWith('o1') || lower.startsWith('o3')) return 'openai';
  if (lower.includes('claude')) return 'anthropic';
  if (lower.includes('gemini') || lower.includes('nano-banana')) return 'google';
  if (lower.includes('deepseek')) return 'deepseek';
  return upstream;
}

const CAP_LABELS: Record<string, string> = {
  vision: 'Vision',
  tools: 'Function calling',
  function_calling: 'Function calling',
  reasoning: 'Reasoning',
  image: 'Image output',
  generate: 'Generation',
  web_search: 'Web search',
};

type MeshRow = {
  model: ModelInfo;
  upstream: string;
  providerType: string;
  via: string;
};

export function ModelsView() {
  const cached = recallPage<RichUpstream[]>('models');
  const [upstreams, setUpstreams] = useState<RichUpstream[]>(cached ?? []);
  const [meshRows, setMeshRows] = useState<MeshRow[]>([]);
  const [meshStale, setMeshStale] = useState(false);
  const [loading, setLoading] = useState(!cached);
  const [refreshing, setRefreshing] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selected, setSelected] = useState<{ model: ModelInfo; upstream: string } | null>(null);
  const [rules, setRules] = useState<Array<{ id: string; match?: { model?: string } }>>([]);
  const { showToast } = useToast();
  useTimeZone();

  const load = async (refresh = false, soft = false) => {
    try {
      if (refresh) setRefreshing(true);
      else if (!soft && upstreams.length === 0) setLoading(true);
      if (!refresh) {
        try {
          const rich = await api.getModelsRich(false);
          const next = rich?.upstreams ?? [];
          if (next.length > 0) {
            setUpstreams(next);
            rememberPage('models', next);
            setLoading(false);
          }
        } catch {
          /* mesh still loads below */
        }
      }
      try {
        const mesh = await api.getModelsMesh(refresh);
        const rows: MeshRow[] = (mesh.entries ?? []).map((entry) => {
          const via = entry.backends
            .map((b) => (b.kind === 'local' ? `via local:${b.upstream}` : `via node:${b.node}/${b.upstream}`))
            .join(' · ');
          const first = entry.backends[0];
          const upstream =
            first?.kind === 'local'
              ? first.upstream
              : first?.kind === 'node'
                ? `${first.node}/${first.upstream}`
                : entry.providerType;
          const info = (entry.info ?? {}) as unknown as ModelInfo;
          return {
            providerType: entry.providerType,
            via,
            upstream,
            model: {
              id: entry.modelId,
              name: info.name,
              description: info.description,
              context_length: info.context_length,
              max_output: info.max_output,
              pricing_in: info.pricing_in,
              pricing_out: info.pricing_out,
              capabilities: info.capabilities,
              quantization: info.quantization,
              created: info.created,
              owned_by: info.owned_by ?? entry.providerType,
            },
          };
        });
        setMeshRows(rows);
        setMeshStale(Boolean(mesh.stale));
        const next = (mesh.upstreams as RichUpstream[]) ?? [];
        setUpstreams(next);
        rememberPage('models', next);
      } catch {
        const res = await api.getModelsRich(refresh);
        const next = res?.upstreams ?? [];
        const failed = refresh && next.every((up: RichUpstream) => up.error && up.source !== 'network');
        if (failed && upstreams.length > 0) {
          showToast('Refresh failed; keeping the last model list', 'error');
        } else {
          setUpstreams(next);
          setMeshRows([]);
          rememberPage('models', next);
        }
      }
    } catch (err: any) {
      showToast(err.message || 'Failed to load model catalog', 'error');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    void load(false, false);
    api
      .getPolicies()
      .then((res) => setRules(Array.isArray(res?.rules) ? res.rules : []))
      .catch(() => {});
  }, []);

  usePageRefresh(() => load(false, true), 'models');

  const matchingRules = useMemo(() => {
    if (!selected) return [];
    const id = selected.model.id;
    return rules.filter((rule) => {
      const match = rule.match?.model ?? '*';
      if (!match || match === '*') return true;
      if (match === id) return true;
      if (match.endsWith('*') && id.startsWith(match.slice(0, -1))) return true;
      return false;
    });
  }, [rules, selected]);

  const flat = useMemo(() => {
    if (meshRows.length > 0) {
      const rows = meshRows.filter((row) => {
        if (filter === 'all') return true;
        return row.via.includes(filter) || row.upstream === filter || row.providerType === filter;
      });
      const q = query.trim().toLowerCase();
      if (!q) return rows.map(({ model, upstream, via }) => ({ model, upstream, via }));
      return rows
        .filter(
          ({ model, via }) =>
            model.id.toLowerCase().includes(q) ||
            (model.name ?? '').toLowerCase().includes(q) ||
            (model.description ?? '').toLowerCase().includes(q) ||
            via.toLowerCase().includes(q),
        )
        .map(({ model, upstream, via }) => ({ model, upstream, via }));
    }
    const rows: Array<{ model: ModelInfo; upstream: string; via?: string }> = [];
    for (const up of upstreams) {
      if (filter !== 'all' && filter !== up.name) continue;
      for (const model of up.models) rows.push({ model, upstream: up.name, via: `via local:${up.name}` });
    }
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      ({ model }) =>
        model.id.toLowerCase().includes(q) ||
        (model.name ?? '').toLowerCase().includes(q) ||
        (model.description ?? '').toLowerCase().includes(q),
    );
  }, [upstreams, meshRows, filter, query]);

  const total = meshRows.length > 0 ? meshRows.length : upstreams.reduce((sum, up) => sum + up.models.length, 0);
  const chips = upstreams.filter((up) => up.models.length > 0);

  const copy = (text: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    showToast('Copied to clipboard', 'success');
  };

  const tryInPlayground = (model: ModelInfo, provider: string) => {
    window.location.hash = playgroundHref(provider, model.id);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Models"
        description={
          <>
            Provider-first merge: local providers and enrolled nodes
            {total > 0 ? ` · ${total} models` : ''}
            {meshStale ? ' · stale node data kept' : ''}
            {meshRows.length > 0 ? ' · provenance on each row' : ''}
          </>
        }
        actions={
          <>
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search models…"
              className="w-64 font-mono-data"
            />
            <button type="button" onClick={() => void load(true)} className="btn-secondary" disabled={refreshing}>
              {refreshing ? 'Refreshing…' : 'Refresh'}
            </button>
          </>
        }
      />

      {chips.length > 1 && (
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setFilter('all')}
            className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
              filter === 'all'
                ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--rule)] hover:text-[var(--ink)]'
            }`}
          >
            All {total}
          </button>
          {chips.map((up) => (
            <button
              type="button"
              key={up.name}
              onClick={() => setFilter(up.name)}
              className={`px-3 py-1.5 rounded-md text-xs font-medium border transition-colors ${
                filter === up.name
                  ? 'bg-[var(--ink)] text-[var(--bg)] border-[var(--ink)]'
                  : 'bg-[var(--surface)] text-[var(--muted)] border-[var(--rule)] hover:text-[var(--ink)]'
              }`}
            >
              {up.name} {up.models.length}
              {up.source === 'ids' ? ' (ids only)' : ''}
            </button>
          ))}
        </div>
      )}

      {loading && upstreams.length === 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {Array.from({ length: 6 }).map((_, i) => (
            <div
              // biome-ignore lint/suspicious/noArrayIndexKey: positional key is intentional here
              key={i}
              className="h-[120px] rounded-lg bg-[var(--surface)] border border-[var(--rule)] animate-pulse"
            />
          ))}
        </div>
      ) : flat.length === 0 ? (
        <EmptyState
          title="No models found"
          description={
            query
              ? 'No model matches your search.'
              : 'Model catalogs populate automatically as requests flow through ocproxy providers.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {flat.map(({ model, upstream, via }) => {
            const vendor = vendorOf(model, upstream);
            const label = model.name ?? model.id;
            const colors = PROVIDER_COLORS[vendor] ?? 'bg-[var(--surface-2)] text-[var(--muted)]';
            const caps = model.capabilities ?? [];
            return (
              <div
                // biome-ignore lint/a11y/useSemanticElements: card contains a nested copy button, so it cannot be a <button>
                key={`${upstream}:${model.id}:${via ?? ''}`}
                role="button"
                tabIndex={0}
                onClick={() => setSelected({ model, upstream })}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    setSelected({ model, upstream });
                  }
                }}
                className="cursor-pointer text-left bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-4 hover:border-[var(--rule-strong)] hover:shadow-sm transition-all flex gap-3"
              >
                <div className={`shrink-0 w-10 h-10 rounded-lg grid place-items-center text-sm font-bold ${colors}`}>
                  {label.slice(0, 2).toUpperCase()}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-semibold text-sm truncate">{label}</span>
                    {model.context_length ? (
                      <span className="shrink-0 text-[10px] font-mono-data text-[var(--muted)] bg-[var(--surface-2)] px-1.5 py-0.5 rounded">
                        {countSuffix(model.context_length)}
                      </span>
                    ) : null}
                  </div>
                  <div className="font-mono-data text-[11px] text-[var(--muted)] break-words mt-0.5">
                    <span className="font-semibold">{upstream}:</span> {model.id}
                  </div>
                  <p className="text-xs text-[var(--muted)] mt-1.5 line-clamp-2">
                    {model.description ?? <span className="italic opacity-60">No description provided</span>}
                  </p>
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {caps.slice(0, 2).map((c) => (
                      <span
                        key={c}
                        className="text-[10px] font-mono-data px-1.5 py-0.5 rounded bg-[var(--accent)]/10 text-[var(--accent)]"
                      >
                        {CAP_LABELS[c] ?? c}
                      </span>
                    ))}
                    {model.pricing_out !== undefined ? (
                      <span className="text-[10px] font-mono-data px-1.5 py-0.5 rounded bg-[var(--live)]/10 text-[var(--live)]">
                        {price(model.pricing_in) ?? '?'} → {price(model.pricing_out)}
                      </span>
                    ) : null}
                  </div>
                </div>
                <button
                  type="button"
                  aria-label="Copy model ID"
                  title="Copy model ID"
                  className="self-start text-[var(--muted)] hover:text-[var(--ink)] p-1.5 rounded border border-[var(--rule)]"
                  onClick={(event) => {
                    event.stopPropagation();
                    copy(model.id);
                  }}
                >
                  <svg aria-hidden="true" className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      strokeWidth={1.75}
                      d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z"
                    />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Detail dialog */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-black/35 flex justify-end"
          onClick={() => setSelected(null)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') setSelected(null);
          }}
          role="presentation"
        >
          <div
            className="model-drawer bg-[var(--surface)] border-l border-[var(--rule-strong)] w-full max-w-xl h-full overflow-y-auto shadow-[var(--shadow-dialog)]"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => {
              if (e.key === 'Escape') setSelected(null);
            }}
            role="presentation"
          >
            <div className="p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="page-title truncate">{selected.model.name ?? selected.model.id}</h2>
                  <div className="flex items-center gap-2 mt-1">
                    <code className="font-mono-data text-xs text-[var(--muted)]">{selected.model.id}</code>
                    <button
                      type="button"
                      onClick={() => copy(selected.model.id)}
                      className="text-[10px] font-mono-data text-[var(--muted)] hover:text-[var(--ink)] px-1.5 py-0.5 rounded border border-[var(--rule)]"
                    >
                      copy
                    </button>
                  </div>
                  {selected.model.created ? (
                    <p className="text-[11px] text-[var(--muted)] mt-1">
                      Added {formatDate(selected.model.created)}
                      {selected.model.context_length ? ` · ${countSuffix(selected.model.context_length)} context` : ''}
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={() => setSelected(null)}
                  className="w-8 h-8 grid place-items-center rounded text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-2)]"
                  aria-label="Close"
                >
                  ✕
                </button>
              </div>

              <p className="text-sm text-[var(--ink)] leading-relaxed">
                {selected.model.description ?? (
                  <span className="italic text-[var(--muted)] opacity-70">
                    This provider does not publish a model description — showing what the vendor reports.
                  </span>
                )}
              </p>

              {(selected.model.capabilities?.length ?? 0) > 0 && (
                <div className="flex flex-wrap gap-2">
                  {selected.model.capabilities?.map((c) => (
                    <span
                      key={c}
                      className="text-xs font-mono-data px-2 py-1 rounded bg-[var(--surface-2)] border border-[var(--rule)] text-[var(--ink)]"
                    >
                      {CAP_LABELS[c] ?? c}
                    </span>
                  ))}
                </div>
              )}

              <div className="flex flex-wrap gap-3 items-center">
                <button
                  type="button"
                  onClick={() => tryInPlayground(selected.model, selected.upstream)}
                  className="btn-primary text-xs"
                >
                  ▶ Try in Playground
                </button>
                <span className="text-xs font-mono-data text-[var(--muted)]">
                  via {selected.upstream}
                  {selected.model.quantization ? ` · ${selected.model.quantization}` : ''}
                </span>
                <PolicyChip
                  type="rules"
                  name={selected.model.id}
                  summary={
                    matchingRules.length === 0
                      ? 'no ordered rules match'
                      : `${matchingRules.length} ordered rule${matchingRules.length === 1 ? '' : 's'} match`
                  }
                />
              </div>

              {(selected.model.pricing_in !== undefined || selected.model.pricing_out !== undefined) && (
                <div className="space-y-2">
                  <h3 className="text-xs font-medium text-[var(--muted)]">Pricing</h3>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono-data text-sm">
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase">Input</div>
                      <div>{price(selected.model.pricing_in) ?? '—'}</div>
                      <div className="text-[10px] text-[var(--muted)]">per 1M tokens</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase">Output</div>
                      <div>{price(selected.model.pricing_out) ?? '—'}</div>
                      <div className="text-[10px] text-[var(--muted)]">per 1M tokens</div>
                    </div>
                    <div>
                      <div className="text-[10px] text-[var(--muted)] uppercase">Cached input</div>
                      <div>—</div>
                      <div className="text-[10px] text-[var(--muted)]">per 1M tokens</div>
                    </div>
                  </div>
                </div>
              )}

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Specifications</h3>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 font-mono-data text-sm">
                  <div>
                    <div className="text-[10px] text-[var(--muted)] uppercase">Context length</div>
                    <div>
                      {selected.model.context_length
                        ? `${countSuffix(selected.model.context_length)} tokens`
                        : 'not reported'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--muted)] uppercase">Max output</div>
                    <div>
                      {selected.model.max_output ? `${countSuffix(selected.model.max_output)} tokens` : 'not reported'}
                    </div>
                  </div>
                  <div>
                    <div className="text-[10px] text-[var(--muted)] uppercase">Quantization</div>
                    <div>{selected.model.quantization ?? 'not reported'}</div>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">Quickstart</h3>
                  <button
                    type="button"
                    onClick={() =>
                      copy(
                        `curl ${typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:7410'}/openai/v1/chat/completions -H "Authorization: Bearer ocp_YOUR_TOKEN" -H "Content-Type: application/json" -d '{"model":"${selected.model.id}","messages":[{"role":"user","content":"Hello!"}]}'`,
                      )
                    }
                    className="text-[10px] font-mono-data text-[var(--muted)] hover:text-[var(--ink)] px-1.5 py-0.5 rounded border border-[var(--rule)]"
                  >
                    copy
                  </button>
                </div>
                <pre className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md text-[11px] font-mono-data overflow-x-auto text-[var(--muted)]">
                  {`curl ${typeof window !== 'undefined' ? window.location.origin : 'http://127.0.0.1:7410'}/openai/v1/chat/completions \\
  -H "Authorization: Bearer ocp_YOUR_TOKEN" \\
  -H "Content-Type: application/json" \\
  -d '{"model":"${selected.model.id}","messages":[{"role":"user","content":"Hello!"}]}'`}
                </pre>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
