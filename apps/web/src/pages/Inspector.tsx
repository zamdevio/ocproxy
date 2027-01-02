import React, { useEffect, useMemo, useState } from 'react';
import { api, subscribeEvents } from '../api';
import { ICON_BTN, IconCopy } from '../components/ActionIcons';
import { EmptyState } from '../components/EmptyState';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { QueryError } from '../components/QueryError';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { Toggle } from '../components/Toggle';
import { sectionHref } from '../lib/sectionLink';
import { formatTime, useTimeZone } from '../lib/time';
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';
import { usePageQuery } from '../usePageQuery';

interface TraceMedia {
  kind: 'image' | 'video' | 'audio' | 'file';
  direction: 'request' | 'response';
  name: string;
  mime: string;
  bytes: number;
  truncated?: boolean;
}

interface Trace {
  id: string;
  timestamp: string;
  client: string;
  model: string;
  upstream: string;
  protocol?: string;
  method?: string;
  path?: string;
  status: number;
  status_text?: string;
  egress?: string;
  streaming?: boolean;
  request_headers?: Record<string, string>;
  request_body?: string;
  response_headers?: Record<string, string>;
  response_content_type?: string;
  response_body?: string;
  media?: TraceMedia[];
  bytes?: number;
  latency_ms: number;
  ttfb_ms?: number;
  prompt?: string;
  reason?: string;
  tools?: { total: number; client: number };
}

const GATE_REASON = 'free-gate-tools';

function GateBadge() {
  return (
    <span title="The free gate refused the merged client tool roster (not a rate limit)">
      <StatusChip tone="danger">gate</StatusChip>
    </span>
  );
}

type Tab = 'timeline' | 'request' | 'response' | 'media';
type ResponseMode = 'raw' | 'parsed' | 'reply';

function prettyJson(raw?: string): string {
  if (!raw) return '';
  try {
    return JSON.stringify(JSON.parse(raw), null, 2);
  } catch {
    return raw;
  }
}

function parseStream(raw?: string): { events: unknown[]; reply: string } | null {
  if (!raw?.trim()) return null;
  const events: unknown[] = [];
  let reply = '';
  const take = (value: any) => {
    const delta =
      value?.choices?.[0]?.delta?.content ??
      value?.choices?.[0]?.message?.content ??
      value?.delta?.text ??
      value?.content_block?.text ??
      (typeof value?.delta?.content === 'string' ? value.delta.content : undefined);
    if (typeof delta === 'string') reply += delta;
    if (Array.isArray(value?.content)) {
      for (const part of value.content) {
        if (typeof part?.text === 'string') reply += part.text;
      }
    }
    const candidate = Array.isArray(value?.candidates) ? value.candidates[0] : null;
    const parts = candidate?.content?.parts;
    if (Array.isArray(parts)) {
      for (const part of parts) {
        if (typeof part?.text === 'string' && part.thought !== true) reply += part.text;
      }
    }
  };
  const trimmed = raw.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed);
      events.push(parsed);
      take(parsed);
      return { events, reply };
    } catch {
      return null;
    }
  }
  let saw = false;
  for (const line of raw.split('\n')) {
    const text = line.trim();
    if (!text.startsWith('data:')) continue;
    const payload = text.slice(5).trim();
    if (!payload || payload === '[DONE]') continue;
    try {
      const parsed = JSON.parse(payload);
      events.push(parsed);
      take(parsed);
      saw = true;
    } catch {
      /* skip a broken event */
    }
  }
  return saw ? { events, reply } : null;
}

function headersText(headers?: Record<string, string>): string {
  return Object.entries(headers ?? {})
    .map(([key, value]) => `${key}: ${value}`)
    .join('\n');
}

function fmtBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${n} B`;
}

function fmtMs(n?: number): string {
  if (n === undefined) return '—';
  return n >= 1000 ? `${(n / 1000).toFixed(2)} s` : `${Math.round(n)} ms`;
}

function statusTone(status: number): 'live' | 'warn' | 'danger' {
  if (status < 300) return 'live';
  if (status < 500) return 'warn';
  return 'danger';
}

function HeadersTable({ headers }: { headers: Record<string, string> }) {
  const rows = Object.entries(headers);
  if (rows.length === 0) return <div className="text-xs text-[var(--muted)] italic">No headers captured.</div>;
  return (
    <div className="divide-y divide-[var(--rule)] border border-[var(--rule)] rounded-lg overflow-hidden">
      {rows.map(([key, value]) => (
        <div key={key} className="flex text-[11px] font-mono-data hover:bg-[var(--surface-2)]/60">
          <span className="w-56 shrink-0 px-3 py-1.5 text-[var(--muted)] break-all">{key}</span>
          <span className="flex-1 px-3 py-1.5 text-[var(--ink)] break-all">{value}</span>
        </div>
      ))}
    </div>
  );
}

function MediaBlock({
  traceId,
  media,
  onDownload,
}: {
  traceId: string;
  media: TraceMedia;
  onDownload: (traceId: string, media: TraceMedia) => void;
}) {
  const url = `/api/inspector/media/${traceId}/${media.name}`;
  return (
    <div className="border border-[var(--rule)] rounded-lg overflow-hidden bg-[var(--surface-2)]">
      <div className="flex items-center justify-between px-3 py-2 border-b border-[var(--rule)]">
        <div className="min-w-0">
          <span className="text-xs font-semibold capitalize">{media.kind}</span>
          <span className="ml-2 text-[10px] tabular-nums text-[var(--muted)]">
            {media.direction} · {media.mime} · {fmtBytes(media.bytes)}
            {media.truncated ? ' (truncated)' : ''}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <a href={url} download={media.name} className="btn-secondary text-[11px] py-1 px-2">
            Download
          </a>
          <button type="button" onClick={() => onDownload(traceId, media)} className="btn-ghost text-[11px] py-1 px-2">
            Save as…
          </button>
        </div>
      </div>
      <div className="p-3 flex justify-center bg-black/30">
        {media.kind === 'image' && <img src={url} alt={media.name} className="max-h-80 rounded" />}
        {media.kind === 'video' && (
          <video src={url} controls className="max-h-80 rounded w-full">
            <track kind="captions" />
          </video>
        )}
        {media.kind === 'audio' && (
          <audio src={url} controls className="w-full">
            <track kind="captions" />
          </audio>
        )}
        {media.kind === 'file' && (
          <div className="text-xs text-[var(--muted)] font-mono-data">
            {media.name} — {media.mime} ({fmtBytes(media.bytes)}); use Download to open.
          </div>
        )}
      </div>
    </div>
  );
}

export function InspectorView() {
  useTimeZone();
  const [liveTraces, setLiveTraces] = useState<Trace[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('timeline');
  const [replaying, setReplaying] = useState(false);
  const [replayResult, setReplayResult] = useState<any>(null);
  const [filter, setFilter] = useState('');
  const [gateOnly, setGateOnly] = useState(false);
  const [responseMode, setResponseMode] = useState<ResponseMode>('raw');
  const [copyOpen, setCopyOpen] = useState(false);
  const { showToast } = useToast();
  const local = useLocalControl();

  const copyText = (text: string, label: string) => {
    void navigator.clipboard?.writeText(text).catch(() => {});
    showToast(`${label} copied`, 'success');
  };

  const { data, isLoading, error, refetch } = usePageQuery('inspector', () => api.getInspectorTraces());
  const captureEnabled = data?.enabled === true;
  const loading = isLoading && !data;

  const traces = useMemo(() => {
    const base: Trace[] = data?.traces ?? [];
    const seen = new Set(base.map((trace) => trace.id));
    return [...liveTraces.filter((trace) => !seen.has(trace.id)), ...base];
  }, [data, liveTraces]);

  useEffect(() => {
    const first = data?.traces?.[0]?.id ?? null;
    if (first) setSelectedId((prev) => prev ?? first);
  }, [data]);

  useEffect(() => {
    const close = subscribeEvents({
      onEvent: (event) => {
        if (event.type !== 'request' || !event.trace) return;
        setLiveTraces((prev) => {
          if (prev.some((t) => t.id === event.trace.id)) return prev;
          return [event.trace as Trace, ...prev].slice(0, 200);
        });
      },
    });
    return close;
  }, []);

  const selected = useMemo(() => traces.find((t) => t.id === selectedId) ?? null, [traces, selectedId]);

  const visible = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const pool = gateOnly ? traces.filter((t) => t.reason === GATE_REASON) : traces;
    if (!q) return pool;
    return pool.filter(
      (t) =>
        t.client.toLowerCase().includes(q) ||
        t.model.toLowerCase().includes(q) ||
        t.upstream.toLowerCase().includes(q) ||
        (t.path ?? '').toLowerCase().includes(q) ||
        (t.reason ?? '').includes(q) ||
        String(t.status).includes(q),
    );
  }, [traces, filter, gateOnly]);
  const gateCount = useMemo(() => traces.filter((t) => t.reason === GATE_REASON).length, [traces]);

  const handleReplay = async (id: string) => {
    try {
      setReplaying(true);
      setReplayResult(null);
      const res = await api.replayInspectorTrace(id);
      setReplayResult(res);
      showToast(
        res?.ok ? 'Replay sent to provider' : `Replay returned ${res?.status ?? 'error'}`,
        res?.ok ? 'success' : 'error',
      );
    } catch (err: any) {
      showToast(err.message || 'Replay failed', 'error');
    } finally {
      setReplaying(false);
    }
  };

  const saveMediaAs = (traceId: string, media: TraceMedia) => {
    const a = document.createElement('a');
    a.href = `/api/inspector/media/${traceId}/${media.name}`;
    a.download = `${traceId}-${media.name}`;
    a.click();
  };

  if (error && !data) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Request Inspector"
          description="Full HTTP transactions: timing, headers, bodies, media captures."
        />
        <QueryError error={error} onRetry={() => void refetch()} label="Could not load inspection traces" />
      </div>
    );
  }
  if (loading && traces.length === 0) {
    return <LoadingBlock label="Loading request inspector" />;
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Request Inspector"
        description="Full HTTP transactions: timing, headers, bodies, media captures."
        actions={
          <>
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter by token, model, status…"
              className="w-64 font-mono-data"
            />
            <button
              type="button"
              className="btn-secondary text-xs"
              onClick={() => {
                window.location.hash = sectionHref('settings', 'inspector');
              }}
            >
              Manage
            </button>
          </>
        }
      />
      {!captureEnabled && (
        <p className="text-xs text-[var(--muted)]">
          Inspector capture is off. Turn it on in Settings, or run{' '}
          <span className="font-mono-data">ocproxy config set storage.inspector.enabled true</span>. Existing traces
          stay until you clear them.
        </p>
      )}
      {visible.length === 0 ? (
        <EmptyState
          title={
            filter || gateOnly
              ? 'No traces match your filter'
              : captureEnabled
                ? 'No inspection traces captured'
                : 'Inspector capture is off'
          }
          description={
            captureEnabled
              ? 'Proxy request transactions appear here as they flow through the data plane.'
              : 'New requests are not recorded until capture is enabled. Usage and service logs stay on.'
          }
        />
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[380px_1fr] gap-5">
          {/* Trace list */}
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg overflow-hidden flex flex-col h-[640px]">
            <div className="p-3 bg-[var(--surface-2)] border-b border-[var(--rule)] flex items-center justify-between gap-3">
              <span className="text-xs font-semibold tabular-nums text-[var(--muted)]">
                Captured traces ({visible.length})
              </span>
              {gateCount > 0 && (
                <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)] whitespace-nowrap">
                  <Toggle checked={gateOnly} onChange={setGateOnly} label={`Gate rejected (${gateCount})`} />
                  Gate rejected ({gateCount})
                </div>
              )}
            </div>
            <div className="overflow-y-auto divide-y divide-[var(--rule)] flex-1">
              {visible.map((t) => {
                const active = t.id === selectedId;
                return (
                  <button
                    type="button"
                    key={t.id}
                    onClick={() => setSelectedId(t.id)}
                    title={`${t.method ?? 'POST'} ${t.path ?? ''}`}
                    className={`w-full text-left px-4 py-3 text-xs transition-colors ${
                      active
                        ? 'bg-[var(--surface-2)] border-l-2 border-[var(--accent)]'
                        : 'hover:bg-[var(--surface-2)]/50'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-[var(--ink)] truncate">{t.client}</span>
                      <span className="flex items-center gap-1">
                        {t.reason === GATE_REASON && <GateBadge />}
                        <StatusChip tone={statusTone(t.status)}>{t.status}</StatusChip>
                      </span>
                    </div>
                    <div className="text-[11px] text-[var(--muted)] truncate mt-0.5">
                      {t.model} → {t.upstream}
                      {t.streaming ? ' · stream' : ''}
                    </div>
                    <div className="flex justify-between text-[10px] text-[var(--muted)] pt-1 tabular-nums">
                      <span>{fmtMs(t.latency_ms)}</span>
                      <span>{formatTime(t.timestamp)}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Detail panel */}
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg flex flex-col h-[640px] overflow-hidden">
            {selected ? (
              <>
                <div className="p-4 border-b border-[var(--rule)] space-y-2">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 text-[11px] text-[var(--muted)]">
                        <StatusChip tone={statusTone(selected.status)}>
                          {selected.status} {selected.status_text ?? ''}
                        </StatusChip>
                        <span className="font-mono-data">
                          {selected.method ?? 'POST'} {selected.path ?? '/openai/v1/chat/completions'}
                        </span>
                      </div>
                      <h2 className="text-base font-semibold mt-1 truncate">{selected.model}</h2>
                      <div className="text-[11px] text-[var(--muted)]">
                        {selected.client} → {selected.upstream}
                        {selected.egress ? ` · egress ${selected.egress}` : ''}
                        {selected.protocol ? ` · ${selected.protocol}` : ''}
                        {selected.tools
                          ? ` · tools ${selected.tools.total} (${selected.tools.client} from client)`
                          : ''}
                      </div>
                      {selected.reason === GATE_REASON && (
                        <p className="text-[11px] text-[var(--danger)] mt-1">
                          The free gate refused this request's tool roster ({selected.tools?.client ?? '?'} client tools
                          merged). Not a rate limit; retrying the same body gets the same answer. For chat-only clients
                          set tools mode to template on the Policies page.
                        </p>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleReplay(selected.id)}
                      disabled={replaying || !local}
                      title={local ? undefined : LOCAL_ONLY_REASON}
                      className="btn-primary text-xs shrink-0"
                    >
                      {replaying ? 'Replaying…' : 'Replay'}
                    </button>
                  </div>
                  <div className="flex gap-1 bg-[var(--surface-2)] rounded-md p-0.5 border border-[var(--rule)] w-fit">
                    {(['timeline', 'request', 'response', 'media'] as Tab[]).map((key) => {
                      const count = key === 'media' ? (selected.media?.length ?? 0) : undefined;
                      return (
                        <button
                          type="button"
                          key={key}
                          onClick={() => setTab(key)}
                          className={`px-3 py-1 text-[11px] font-medium rounded-[4px] capitalize transition-colors ${
                            tab === key
                              ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {key}
                          {count !== undefined && count > 0 ? ` (${count})` : ''}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex-1 overflow-y-auto p-4 space-y-4">
                  {tab === 'timeline' && (
                    <div className="space-y-4">
                      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm tabular-nums">
                        <div>
                          <div className="text-[10px] text-[var(--muted)]">Request received</div>
                          <div>{formatTime(selected.timestamp)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--muted)]">First byte (TTFB)</div>
                          <div>{fmtMs(selected.ttfb_ms)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--muted)]">Total</div>
                          <div>{fmtMs(selected.latency_ms)}</div>
                        </div>
                      </div>
                      {/* Waterfall: proxy → upstream → client */}
                      <div className="space-y-2">
                        {(() => {
                          const total = Math.max(selected.latency_ms, 1);
                          const ttfb = Math.min(selected.ttfb_ms ?? 0, total);
                          const render = Math.max(total - ttfb, 0);
                          const pct = (v: number) => `${Math.max((v / total) * 100, 2)}%`;
                          return (
                            <div className="space-y-1.5 text-[10px] text-[var(--muted)] tabular-nums">
                              <div className="flex items-center gap-2">
                                <span className="w-24 shrink-0">auth+route</span>
                                <div className="flex-1 h-4 bg-[var(--surface-2)] rounded overflow-hidden flex">
                                  <div style={{ width: pct(ttfb) }} className="bg-[var(--accent)]/40" />
                                </div>
                                <span className="w-16 text-right">{fmtMs(ttfb)}</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <span className="w-24 shrink-0">upstream stream</span>
                                <div className="flex-1 h-4 bg-[var(--surface-2)] rounded overflow-hidden flex">
                                  <div style={{ width: pct(ttfb) }} className="bg-transparent" />
                                  <div style={{ width: pct(render) }} className="bg-[var(--live)]/40" />
                                </div>
                                <span className="w-16 text-right">{fmtMs(render)}</span>
                              </div>
                            </div>
                          );
                        })()}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                        <div>
                          <div className="text-[10px] text-[var(--muted)]">Request body</div>
                          <div className="tabular-nums">{fmtBytes(selected.bytes ?? 0)}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-[var(--muted)]">Response type</div>
                          <div className="truncate font-mono-data">{selected.response_content_type ?? '—'}</div>
                        </div>
                      </div>
                      {replayResult && (
                        <div
                          className={`p-3 border rounded-md ${replayResult.ok ? 'bg-[var(--live)]/10 border-[var(--live)]' : 'bg-[var(--danger)]/10 border-[var(--danger)]'}`}
                        >
                          <div className="flex items-center justify-between">
                            <div
                              className={`text-xs font-semibold ${replayResult.ok ? 'text-[var(--live)]' : 'text-[var(--danger)]'}`}
                            >
                              Replay → HTTP {replayResult.status ?? '—'} in {replayResult.ms ?? '—'} ms
                            </div>
                            <span className="text-[10px] font-mono-data text-[var(--muted)] truncate max-w-40">
                              {replayResult.url}
                            </span>
                          </div>
                          <pre className="text-[11px] font-mono-data mt-1 whitespace-pre-wrap break-all max-h-64 overflow-y-auto">
                            {typeof replayResult.reply === 'string'
                              ? replayResult.reply
                              : JSON.stringify(replayResult.reply, null, 2)}
                          </pre>
                        </div>
                      )}
                    </div>
                  )}

                  {tab === 'request' && (
                    <div className="space-y-4">
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                            Headers (client → ocproxy)
                          </h3>
                          <button
                            type="button"
                            className={ICON_BTN}
                            title="Copy request headers"
                            aria-label="Copy request headers"
                            onClick={() => copyText(headersText(selected.request_headers), 'Request headers')}
                          >
                            <IconCopy />
                          </button>
                        </div>
                        <HeadersTable headers={selected.request_headers ?? {}} />
                      </section>
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                            Body
                          </h3>
                          <button
                            type="button"
                            className={ICON_BTN}
                            title="Copy request JSON"
                            aria-label="Copy request JSON"
                            onClick={() => copyText(prettyJson(selected.request_body), 'Request JSON')}
                          >
                            <IconCopy />
                          </button>
                        </div>
                        <pre className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md text-[11px] font-mono-data whitespace-pre-wrap break-all max-h-72 overflow-y-auto">
                          {selected.request_body ?? '—'}
                        </pre>
                      </section>
                    </div>
                  )}

                  {tab === 'response' && (
                    <div className="space-y-4">
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                            Headers (upstream → ocproxy)
                          </h3>
                          <button
                            type="button"
                            className={ICON_BTN}
                            title="Copy response headers"
                            aria-label="Copy response headers"
                            onClick={() => copyText(headersText(selected.response_headers), 'Response headers')}
                          >
                            <IconCopy />
                          </button>
                        </div>
                        <HeadersTable headers={selected.response_headers ?? {}} />
                      </section>
                      <section className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-[11px] uppercase tracking-wider text-[var(--muted)] font-semibold">
                            Body
                            {selected.response_content_type ? ` (${selected.response_content_type.split(';')[0]})` : ''}
                          </h3>
                          <div className="relative">
                            <button
                              type="button"
                              className="btn-secondary text-[11px] py-1 px-2"
                              onClick={() => setCopyOpen((open) => !open)}
                            >
                              Copy
                            </button>
                            {copyOpen && (
                              <div className="absolute right-0 mt-1 z-10 bg-[var(--surface)] border border-[var(--rule)] rounded-md shadow-[var(--shadow-dialog)] min-w-36">
                                {parseStream(selected.response_body)?.reply ? (
                                  <button
                                    type="button"
                                    className="block w-full text-left px-3 py-1.5 text-[11px] hover:bg-[var(--surface-2)]"
                                    onClick={() => {
                                      const reply = parseStream(selected.response_body)?.reply ?? '';
                                      copyText(reply, 'Markdown reply');
                                      setCopyOpen(false);
                                    }}
                                  >
                                    Markdown
                                  </button>
                                ) : null}
                                <button
                                  type="button"
                                  className="block w-full text-left px-3 py-1.5 text-[11px] hover:bg-[var(--surface-2)]"
                                  onClick={() => {
                                    const parsed = parseStream(selected.response_body);
                                    copyText(
                                      parsed
                                        ? JSON.stringify(parsed.events, null, 2)
                                        : prettyJson(selected.response_body),
                                      'Response JSON',
                                    );
                                    setCopyOpen(false);
                                  }}
                                >
                                  JSON
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                        <div className="flex gap-1 bg-[var(--surface-2)] rounded-md p-0.5 border border-[var(--rule)] w-fit">
                          {(['raw', 'parsed', 'reply'] as ResponseMode[]).map((mode) => (
                            <button
                              type="button"
                              key={mode}
                              onClick={() => setResponseMode(mode)}
                              className={`px-3 py-1 text-[11px] font-medium rounded-[4px] capitalize ${
                                responseMode === mode
                                  ? 'bg-[var(--surface)] text-[var(--ink)] shadow-xs'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              {mode === 'parsed' ? 'Parsed stream' : mode === 'reply' ? 'Model reply' : 'Raw'}
                            </button>
                          ))}
                        </div>
                        <pre className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md text-[11px] font-mono-data whitespace-pre-wrap break-all max-h-96 overflow-y-auto">
                          {responseMode === 'raw'
                            ? selected.response_body || '—'
                            : responseMode === 'parsed'
                              ? JSON.stringify(parseStream(selected.response_body)?.events ?? [], null, 2)
                              : parseStream(selected.response_body)?.reply || 'No model reply could be extracted.'}
                        </pre>
                      </section>
                    </div>
                  )}

                  {tab === 'media' && (
                    <div className="space-y-3">
                      {(selected.media?.length ?? 0) === 0 ? (
                        <div className="text-xs text-[var(--muted)] italic">
                          No media captures on this trace. Image/video/audio payloads on either side are captured
                          automatically (up to 10 MB per blob).
                        </div>
                      ) : (
                        selected.media?.map((m) => (
                          <MediaBlock key={m.name} traceId={selected.id} media={m} onDownload={saveMediaAs} />
                        ))
                      )}
                    </div>
                  )}
                </div>
              </>
            ) : (
              <div className="flex-1 grid place-items-center text-xs text-[var(--muted)]">
                Select a trace to inspect.
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
