import React, { useState } from 'react';
import { api } from '../api';
import { type Column, DataTable } from '../components/DataTable';
import { ConfirmDialog } from '../components/Dialog';
import { PageHeader } from '../components/PageHeader';
import { QueryError } from '../components/QueryError';
import { StatusChip } from '../components/StatusChip';
import { useToast } from '../components/Toasts';
import { padSeries } from '../lib/dayBucket';
import { activeTimeZone, useTimeZone } from '../lib/time';
import { LOCAL_ONLY_REASON, useLocalControl } from '../useLocalControl';
import { usePageQuery } from '../usePageQuery';
import { rankUsage } from './overviewRank';

function sparkPath(series: Array<{ requests?: number }>, key: 'requests' | 'errors' | 'ms' = 'requests'): string {
  if (!series.length) return 'M 0 28 L 100 28';
  const values = series.map((item) => Number((item as Record<string, number>)[key]) || 0);
  const max = Math.max(...values, 1);
  return values
    .map((value, index) => {
      const x = values.length === 1 ? 0 : (index / (values.length - 1)) * 100;
      const y = 28 - (value / max) * 24;
      return `${index === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
    })
    .join(' ');
}

export function OverviewView() {
  const [pathsOpen, setPathsOpen] = useState(false);
  const [pendingService, setPendingService] = useState<string | null>(null);
  const [confirmStop, setConfirmStop] = useState<{ name: string; action: 'stop' | 'restart' } | null>(null);
  const { showToast } = useToast();
  const local = useLocalControl();
  const timeZone = useTimeZone();

  const { data, isLoading, error, invalidate, refetch } = usePageQuery('overview', async () => {
    const [s, tokens, u, up] = await Promise.all([
      api.getStatus(),
      api.listTokens(),
      api.getUsage(),
      api.getUpstreams(),
    ]);
    return {
      status: s,
      config: {
        clients: Object.fromEntries((tokens.tokens ?? []).map((token) => [token.name, token])),
        upstreams: up?.upstreams || up || [],
        _reload_error: s.reload_error,
        port: s.port || 7410,
      },
      usage: u,
    };
  });

  const status = data?.status ?? null;
  const config = data?.config ?? null;
  const usage = data?.usage ?? null;
  const loading = isLoading && !data;

  const requestServiceControl = (name: string, action: 'start' | 'stop' | 'restart') => {
    if (action === 'stop' || (name === 'proxy' && action === 'restart')) {
      setConfirmStop({ name, action: action === 'restart' ? 'restart' : 'stop' });
      return;
    }
    void handleServiceControl(name, action);
  };

  /** Move the proxy back onto the configured host (drops legacy wide binds). */
  const handleRebind = async () => {
    if (pendingService) return;
    setPendingService('proxy');
    try {
      await api.controlService('proxy', 'rebind');
      showToast('Rebinding to the configured host — the service restarts in a moment', 'success');
      setTimeout(() => invalidate(), 2500);
    } catch (err: any) {
      showToast(err.message || 'Rebind failed', 'error');
    } finally {
      setPendingService(null);
    }
  };

  const handleServiceControl = async (name: string, action: 'start' | 'stop' | 'restart') => {
    if (pendingService) return;
    setPendingService(name);
    try {
      let res: any;
      if (name === 'cloudflared' && action === 'restart') {
        const tunnelMode = (status?.services ?? []).find((s: any) => s.name === 'cloudflared')?.mode;
        if (tunnelMode === 'named') {
          await api.controlTunnel('stop');
          res = await api.controlTunnel('start');
        } else {
          res = await api.controlTunnel('rotate');
        }
      } else if (name === 'cloudflared') {
        res = await api.controlTunnel(action);
      } else {
        res = await api.controlService(name, action === 'restart' ? 'restart' : 'stop');
      }
      if (res.stderr) {
        showToast(res.stderr, 'error');
      } else {
        const verb = action === 'stop' ? 'stopped' : action === 'start' ? 'started' : 'restarted';
        showToast(`Service ${name} ${verb}`, 'success');
      }
      invalidate();
    } catch (err: any) {
      showToast(err.message || 'Service control failed', 'error');
    } finally {
      setPendingService(null);
    }
  };

  if (error && !data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Overview" description="Live traffic, routing, and service health." />
        <QueryError error={error} onRetry={() => void refetch()} label="Could not load overview" />
      </div>
    );
  }

  if (loading && !status) {
    return (
      <div className="space-y-6 animate-pulse">
        <div className="h-8 bg-[var(--surface-2)] rounded w-1/3" />
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-28 bg-[var(--surface)] border border-[var(--rule)] rounded-lg" />
          ))}
        </div>
        <div className="h-64 bg-[var(--surface)] border border-[var(--rule)] rounded-lg" />
      </div>
    );
  }

  const clients = config?.clients || {};
  const upstreams: any[] = Array.isArray(config?.upstreams)
    ? (config.upstreams as any[])
    : ((config?.upstreams as any)?.upstreams ?? []);
  const reloadError = config?._reload_error;
  const totals = usage?.totals || { requests: 0, errors: 0, ms: 0, bytesIn: 0, bytesOut: 0 };
  // The server buckets in ui.timezone (or the host zone) and names it in
  // bucket_zone; pad and label with that same zone (BUG-058).
  const series = padSeries(usage?.series || [], usage?.bucket_zone || timeZone);
  const byClient = usage?.byClient || {};
  const byUpstream = usage?.byUpstream || {};
  const avgLatency = totals.requests > 0 ? Math.round(totals.ms / totals.requests) : 0;
  const rankedProviders = rankUsage(byUpstream);
  const rankedTokens = rankUsage(byClient);
  const upstreamShares = rankedProviders;
  const upstreamTotal = upstreamShares.reduce((sum, item) => sum + item.requests, 0);
  const shareColors = ['var(--accent)', 'var(--live)', 'var(--warn)', 'var(--danger)', '#7aa2ff', '#c084fc'];

  const errorRate = totals.requests > 0 ? ((totals.errors / totals.requests) * 100).toFixed(2) : '0.00';

  const overviewTokenColumns: Array<Column<{ name: string }>> = [
    {
      key: 'name',
      header: 'Token',
      cellClass: 'font-semibold text-[var(--ink)]',
      render: (row) => row.name,
    },
    {
      key: 'requests',
      header: 'Requests',
      align: 'right',
      cellClass: 'tabular-nums',
      render: (row) => {
        const stats = byClient[row.name] || { requests: 0, errors: 0, ms: 0 };
        return stats.requests.toLocaleString();
      },
    },
    {
      key: 'errors',
      header: 'Errors',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--danger)]',
      render: (row) => {
        const stats = byClient[row.name] || { requests: 0, errors: 0, ms: 0 };
        return stats.errors.toLocaleString();
      },
    },
    {
      key: 'latency',
      header: 'Avg TTFB',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      render: (row) => {
        const stats = byClient[row.name] || { requests: 0, errors: 0, ms: 0 };
        return `${stats.requests ? Math.round(stats.ms / stats.requests) : 0}ms`;
      },
    },
  ];

  return (
    <div className="space-y-8">
      {reloadError && (
        <div className="p-4 bg-[var(--danger)]/15 border border-[var(--danger)] text-[var(--danger)] rounded-lg text-xs flex items-center justify-between">
          <div>
            <strong className="font-semibold">Config Reload Error: </strong>
            <span>{reloadError}</span>
          </div>
          <span className="font-mono-data">Proxy running on last good state</span>
        </div>
      )}

      {/* Header & Runtime status */}
      <PageHeader
        title="Overview & Telemetry"
        description="Real-time telemetry, traffic analytics, and active providers on this primary."
        meta={<StatusChip>v{status?.version}</StatusChip>}
        actions={
          <button type="button" onClick={() => setPathsOpen(!pathsOpen)} className="btn-secondary text-xs">
            {pathsOpen ? 'Hide Paths' : 'Show Runtime Paths'}
          </button>
        }
      />

      {pathsOpen && status?.paths && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 font-mono-data text-xs space-y-2">
          <div className="font-semibold text-[var(--muted)] uppercase tracking-wider text-[10px] mb-3">
            System Runtime Paths
          </div>
          {Object.entries(status.paths).map(([k, v]) => (
            <div key={k} className="flex justify-between py-1.5 border-b border-[var(--rule)] last:border-none">
              <span className="text-[var(--muted)]">{k}:</span>
              <span className="text-[var(--ink)]">{String(v)}</span>
            </div>
          ))}
        </div>
      )}

      {/* Row 1: 4 KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Requests */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Requests (7d)</span>
            {typeof usage?.totals?.deltaRequests === 'number' ? (
              <span className="text-[var(--live)] font-semibold">
                {usage.totals.deltaRequests > 0 ? '+' : ''}
                {usage.totals.deltaRequests}%
              </span>
            ) : (
              <span className="text-[var(--muted)]">vs prior day</span>
            )}
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold tabular-nums">{totals.requests.toLocaleString()}</div>
          </div>
          {/* Sparkline SVG */}
          <div className="h-8 w-full flex items-end">
            <svg
              aria-hidden="true"
              className="w-full h-full overflow-visible"
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
            >
              <path d={sparkPath(series)} fill="none" stroke="var(--accent)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Card 2: Error Rate */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Error Rate</span>
            <span className="text-[var(--muted)]">{totals.errors ? `${totals.errors} errors` : 'none'}</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold tabular-nums text-[var(--danger)]">{errorRate}%</div>
          </div>
          <div className="h-8 w-full flex items-end">
            <svg
              aria-hidden="true"
              className="w-full h-full overflow-visible"
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
            >
              <path d={sparkPath(series, 'errors')} fill="none" stroke="var(--danger)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Card 3: Avg TTFB (time to first provider response) */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Avg TTFB</span>
            <span className="text-[var(--muted)]">average</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold tabular-nums">{avgLatency}ms</div>
          </div>
          <div className="h-8 w-full flex items-end">
            <svg
              aria-hidden="true"
              className="w-full h-full overflow-visible"
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
            >
              <path d={sparkPath(series, 'ms')} fill="none" stroke="var(--live)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Card 4: Bytes Transferred */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)]">
            <span>Bandwidth</span>
            <span className="text-[var(--muted)]">In + Out</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold tabular-nums">
              {((totals.bytesIn + totals.bytesOut) / 1024 / 1024).toFixed(1)} MB
            </div>
          </div>
          <div className="h-8 w-full flex items-end">
            <svg
              aria-hidden="true"
              className="w-full h-full overflow-visible"
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
            >
              <path d={sparkPath(series)} fill="none" stroke="var(--accent)" strokeWidth="2" />
            </svg>
          </div>
        </div>
      </div>

      {/* Row 2: Charts (Bar chart left, Donut chart right) */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col shadow-xs h-[420px]">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Traffic over time</h2>
              <p className="text-xs text-[var(--muted)]">Daily requests and errors for the last 7 days</p>
            </div>
            <span className="text-xs font-mono-data text-[var(--muted)] bg-[var(--surface-2)] px-2 py-1 rounded">
              {usage?.bucket_zone || timeZone || activeTimeZone()}
            </span>
          </div>

          <TrafficChart series={series} />

          <div className="flex items-center justify-end gap-4 text-xs text-[var(--muted)] pt-3 mt-auto border-t border-[var(--rule)]">
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[var(--accent)]" />
              <span>Requests</span>
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-xs bg-[var(--danger)]" />
              <span>Errors</span>
            </div>
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 flex flex-col shadow-xs h-[420px]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Provider share</h2>
              <p className="text-xs text-[var(--muted)]">Request distribution by provider</p>
            </div>
            <a href="#/usage" className="text-[11px] text-[var(--accent)] hover:underline">
              Full list
            </a>
          </div>

          <div className="flex items-center justify-center py-3 shrink-0">
            <svg aria-hidden="true" className="w-32 h-32" viewBox="0 0 42 42">
              <circle cx="21" cy="21" r="15.91549430918954" fill="transparent" stroke="var(--rule)" strokeWidth="5" />
              {upstreamShares.map((item, idx) => {
                const pct = upstreamTotal ? (item.requests / upstreamTotal) * 100 : 0;
                const before = upstreamShares
                  .slice(0, idx)
                  .reduce((sum, part) => sum + (upstreamTotal ? (part.requests / upstreamTotal) * 100 : 0), 0);
                return (
                  <circle
                    key={item.name}
                    cx="21"
                    cy="21"
                    r="15.91549430918954"
                    fill="transparent"
                    stroke={shareColors[idx % shareColors.length]}
                    strokeWidth="5"
                    strokeDasharray={`${pct} ${100 - pct}`}
                    strokeDashoffset={25 - before}
                  />
                );
              })}
              <text
                x="21"
                y="21.5"
                textAnchor="middle"
                dominantBaseline="middle"
                className="text-[6px] font-bold font-mono-data fill-[var(--ink)]"
              >
                {upstreamTotal ? '100%' : '0%'}
              </text>
            </svg>
          </div>

          <div className="flex-1 min-h-0 overflow-y-auto space-y-2 pt-2 border-t border-[var(--rule)] text-xs font-mono-data">
            {rankedProviders.length === 0 ? (
              <p className="text-[var(--muted)] py-2">No provider traffic in the last 7 days.</p>
            ) : (
              rankedProviders.map((item, idx) => (
                <div key={item.name} className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: shareColors[idx % shareColors.length] }}
                      />
                      <span className="truncate">{item.name}</span>
                    </div>
                    <span className="font-semibold tabular-nums">
                      {item.requests.toLocaleString()} ·{' '}
                      {upstreamTotal ? Math.round((item.requests / upstreamTotal) * 100) : 0}%
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[var(--surface-2)] overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${upstreamTotal ? Math.max(4, Math.round((item.requests / upstreamTotal) * 100)) : 0}%`,
                        backgroundColor: shareColors[idx % shareColors.length],
                      }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Row 3: By Token Table & Managed Services */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 items-stretch">
        <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 shadow-xs flex flex-col min-h-[360px]">
          <div className="flex items-start justify-between gap-3 mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Traffic by token</h2>
              <p className="text-xs text-[var(--muted)]">API tokens and request volume</p>
            </div>
            <a href="#/usage" className="text-[11px] text-[var(--accent)] hover:underline">
              Full list
            </a>
          </div>

          <div className="flex-1 min-h-0">
            {rankedTokens.length === 0 ? (
              <p className="py-4 text-xs text-[var(--muted)]">No token traffic in the last 7 days.</p>
            ) : (
              <DataTable columns={overviewTokenColumns} rows={rankedTokens} rowKey={(row) => row.name} />
            )}
          </div>
        </div>

        <div className="flex flex-col gap-6 min-h-[360px]">
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 shadow-xs space-y-4 flex flex-col flex-1">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Managed services</h2>
                <p className="text-xs text-[var(--muted)]">Proxy and tunnel process status</p>
              </div>
              <span className="text-[10px] font-mono-data text-[var(--muted)]">
                {(status?.services ?? []).filter((srv: { running?: boolean }) => srv.running).length} running
              </span>
            </div>

            <div className="space-y-3">
              {status?.services?.map((srv: any) => {
                const isCloudflared = srv.name === 'cloudflared';
                const isRunning = srv.running;
                const tunnelUrl =
                  (typeof srv.url === 'string' && srv.url) ||
                  (typeof status?.tunnel?.url === 'string' && status.tunnel.url) ||
                  null;
                const detail = srv.name === 'proxy' ? 'Dashboard and data plane' : 'Public tunnel';
                return (
                  <div
                    key={srv.name}
                    className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md space-y-3"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-semibold text-xs capitalize text-[var(--ink)]">{srv.name}</div>
                        <div className="text-[11px] text-[var(--muted)]">{detail}</div>
                      </div>
                      <StatusChip tone={isRunning ? 'live' : 'muted'}>{isRunning ? 'Running' : 'Stopped'}</StatusChip>
                    </div>
                    <div className="flex items-center justify-between gap-2 text-[10px] font-mono-data text-[var(--muted)]">
                      {isCloudflared ? (
                        <span className="break-all text-left">
                          {tunnelUrl || 'No tunnel URL yet'}
                          {srv.mode ? ` (${srv.mode})` : ''}
                        </span>
                      ) : (
                        <span>{`${srv.host ? `${srv.host}:` : 'Port '}${srv.port || '—'}`}</span>
                      )}
                      <span>{isCloudflared ? '' : `PID ${srv.pid || '—'}`}</span>
                    </div>
                    {srv.rebind_suggested ? (
                      <div className="text-[11px] text-[var(--warn)] space-y-2">
                        <div>
                          Bound to {srv.host}, config says {srv.configured_host} — usually a leftover from an older
                          pairing run.
                        </div>
                        <button
                          type="button"
                          disabled={pendingService === 'proxy'}
                          onClick={() => void handleRebind()}
                          className="btn-primary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                        >
                          {pendingService === 'proxy' ? 'Rebinding…' : `Rebind to ${srv.configured_host}`}
                        </button>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                      {isCloudflared && tunnelUrl ? (
                        <button
                          type="button"
                          onClick={() => window.open(tunnelUrl, '_blank', 'noopener,noreferrer')}
                          className="btn-primary text-[10px] py-1 px-2 font-mono-data"
                        >
                          View live
                        </button>
                      ) : null}
                      {isRunning ? (
                        <button
                          type="button"
                          disabled={pendingService !== null || !local}
                          title={local ? undefined : LOCAL_ONLY_REASON}
                          onClick={() => requestServiceControl(srv.name, 'stop')}
                          className="btn-secondary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                        >
                          {pendingService === srv.name ? 'Waiting…' : 'Stop'}
                        </button>
                      ) : isCloudflared ? (
                        <button
                          type="button"
                          disabled={pendingService !== null || !local}
                          title={local ? undefined : LOCAL_ONLY_REASON}
                          onClick={() => requestServiceControl(srv.name, 'start')}
                          className="btn-secondary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                        >
                          {pendingService === srv.name ? 'Waiting…' : 'Start'}
                        </button>
                      ) : (
                        <span className="text-[10px] font-mono-data text-[var(--muted)]">
                          Start from the CLI: ocproxy service start
                        </span>
                      )}
                      {isRunning ? (
                        <button
                          type="button"
                          disabled={pendingService !== null || !local}
                          title={local ? undefined : LOCAL_ONLY_REASON}
                          onClick={() => requestServiceControl(srv.name, 'restart')}
                          className="btn-ghost text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                        >
                          Restart
                        </button>
                      ) : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-xl p-5 shadow-xs flex flex-col flex-1 min-h-0">
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Busiest errors</h2>
            <p className="text-xs text-[var(--muted)] mb-3">Tokens with the most errors in the last 7 days</p>
            <div className="space-y-2 overflow-y-auto flex-1 min-h-0 text-xs font-mono-data">
              {rankedTokens.filter((row) => (byClient[row.name]?.errors || 0) > 0).length === 0 ? (
                <p className="text-[var(--muted)]">No token errors in the last 7 days.</p>
              ) : (
                [...rankedTokens]
                  .sort((a, b) => (byClient[b.name]?.errors || 0) - (byClient[a.name]?.errors || 0))
                  .filter((row) => (byClient[row.name]?.errors || 0) > 0)
                  .slice(0, 6)
                  .map((row) => (
                    <div key={row.name} className="flex items-center justify-between gap-2">
                      <span className="truncate">{row.name}</span>
                      <span className="text-[var(--danger)] tabular-nums">{byClient[row.name]?.errors || 0}</span>
                    </div>
                  ))
              )}
            </div>
          </div>
        </div>
      </div>
      <ConfirmDialog
        isOpen={Boolean(confirmStop)}
        onClose={() => setConfirmStop(null)}
        onConfirm={() => {
          if (confirmStop) void handleServiceControl(confirmStop.name, confirmStop.action);
        }}
        title={confirmStop?.action === 'restart' ? 'Restart service' : 'Stop service'}
        message={
          confirmStop?.name === 'proxy' && confirmStop.action === 'restart'
            ? 'Restarting the proxy takes this dashboard offline for a moment, then it comes back.'
            : confirmStop?.name === 'proxy'
              ? 'Stopping the proxy takes this dashboard offline until `ocproxy service start` brings it back.'
              : confirmStop?.name === 'cloudflared' && window.location.hostname.endsWith('trycloudflare.com')
                ? 'This browser is using the Cloudflare tunnel. Stopping it disconnects this page until the tunnel is started again.'
                : `Stop ${confirmStop?.name ?? 'this service'}?`
        }
        confirmText={confirmStop?.action === 'restart' ? 'Restart' : 'Stop'}
        isDanger
      />

      {/* Row 4: Active Routing Topology — capped by traffic, with flow lines */}
      <TopologyPanel
        clients={clients}
        upstreams={upstreams}
        byClient={byClient}
        byUpstream={byUpstream}
        port={config?.port || 7410}
      />
    </div>
  );
}

function TrafficChart({ series }: { series: Array<{ day: string; requests: number; errors: number }> }) {
  const maxReq = Math.max(...series.map((item) => item.requests), 1);
  const width = 560;
  const height = 220;
  const pad = { top: 16, right: 8, bottom: 28, left: 36 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;
  const gap = 10;
  const barW = Math.max(12, (plotW - gap * (series.length - 1)) / Math.max(series.length, 1));
  const ticks = [0, 0.5, 1].map((part) => Math.round(maxReq * part));
  return (
    <svg viewBox={`0 0 ${width} ${height}`} className="w-full flex-1 min-h-0" role="img" aria-label="Traffic over time">
      {ticks.map((tick) => {
        const y = pad.top + plotH - (tick / maxReq) * plotH;
        return (
          <g key={tick}>
            <line x1={pad.left} x2={width - pad.right} y1={y} y2={y} stroke="var(--rule)" />
            <text x={pad.left - 6} y={y + 3} textAnchor="end" className="fill-[var(--muted)]" fontSize="10">
              {tick}
            </text>
          </g>
        );
      })}
      {series.map((item, index) => {
        const x = pad.left + index * (barW + gap);
        const reqH = (item.requests / maxReq) * plotH;
        const errH = (item.errors / maxReq) * plotH;
        const y = pad.top + plotH - reqH;
        return (
          <g key={item.day}>
            <rect x={x} y={pad.top} width={barW} height={plotH} rx="4" fill="var(--surface-2)" />
            <rect x={x} y={y} width={barW} height={Math.max(reqH, item.requests ? 2 : 0)} rx="4" fill="var(--accent)" />
            {item.errors > 0 ? (
              <rect
                x={x}
                y={pad.top + plotH - errH}
                width={barW}
                height={Math.max(errH, 2)}
                rx="3"
                fill="var(--danger)"
              />
            ) : null}
            <text x={x + barW / 2} y={height - 8} textAnchor="middle" className="fill-[var(--muted)]" fontSize="10">
              {item.day.slice(5)}
            </text>
            <title>
              {item.day}: {item.requests} requests, {item.errors} errors
            </title>
          </g>
        );
      })}
    </svg>
  );
}

const TOPOLOGY_CAP = 5;

function rankNames(names: string[], usageMap: Record<string, { requests?: number }>, cap: number) {
  const ranked = [...names]
    .map((name) => ({ name, requests: Number(usageMap[name]?.requests) || 0 }))
    .sort((a, b) => b.requests - a.requests || a.name.localeCompare(b.name));
  return { shown: ranked.slice(0, cap), hidden: Math.max(0, ranked.length - cap), total: ranked.length };
}

function TopologyPanel({
  clients,
  upstreams,
  byClient,
  byUpstream,
  port,
}: {
  clients: Record<string, unknown>;
  upstreams: any[];
  byClient: Record<string, { requests?: number }>;
  byUpstream: Record<string, { requests?: number }>;
  port: number;
}) {
  const clientRank = rankNames(Object.keys(clients), byClient, TOPOLOGY_CAP);
  const upstreamRank = rankNames(
    upstreams.map((u: any) => String(u.name)),
    byUpstream,
    TOPOLOGY_CAP,
  );
  const upstreamMeta = new Map(upstreams.map((u: any) => [String(u.name), u]));

  return (
    <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 shadow-xs">
      <div className="flex items-start justify-between gap-3 mb-4">
        <div>
          <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] font-mono-data">
            Active routing topology
          </h2>
          <p className="text-[11px] text-[var(--muted)] mt-1">Top {TOPOLOGY_CAP} by traffic · remaining collapsed</p>
        </div>
      </div>

      <div className="hidden md:grid grid-cols-[1fr_auto_1fr_auto_1fr] gap-0 items-stretch">
        <TopologyColumn
          title={`Tokens (${clientRank.total})`}
          items={clientRank.shown.map((item) => ({
            key: item.name,
            title: item.name,
            meta: item.requests ? `${item.requests.toLocaleString()} req` : 'idle',
          }))}
          hidden={clientRank.hidden}
          align="end"
        />
        <TopologyHubLines side="left" count={Math.max(clientRank.shown.length, 1)} />
        <div className="flex items-center justify-center px-2">
          <div className="w-full max-w-[11rem] p-4 bg-[var(--surface-2)] border border-[var(--accent)]/40 rounded-lg text-center font-mono-data shadow-xs">
            <div className="text-xs font-semibold text-[var(--accent)]">ocproxy Router</div>
            <div className="text-[11px] text-[var(--muted)] mt-1">Port {port}</div>
          </div>
        </div>
        <TopologyHubLines side="right" count={Math.max(upstreamRank.shown.length, 1)} />
        <TopologyColumn
          title={`Providers (${upstreamRank.total})`}
          items={upstreamRank.shown.map((item) => {
            const meta = upstreamMeta.get(item.name);
            return {
              key: item.name,
              title: item.name,
              meta: item.requests ? `${item.requests.toLocaleString()} req` : 'idle',
              badge: meta?.default ? 'default' : undefined,
            };
          })}
          hidden={upstreamRank.hidden}
          align="start"
        />
      </div>

      {/* Mobile: stacked without SVG lines */}
      <div className="md:hidden space-y-4">
        <TopologyColumn
          title={`Tokens (${clientRank.total})`}
          items={clientRank.shown.map((item) => ({
            key: item.name,
            title: item.name,
            meta: item.requests ? `${item.requests.toLocaleString()} req` : 'idle',
          }))}
          hidden={clientRank.hidden}
          align="start"
        />
        <div className="flex justify-center text-[10px] font-mono-data text-[var(--muted)]">↓</div>
        <div className="p-4 bg-[var(--surface-2)] border border-[var(--accent)]/40 rounded-lg text-center font-mono-data">
          <div className="text-xs font-semibold text-[var(--accent)]">ocproxy Router</div>
          <div className="text-[11px] text-[var(--muted)] mt-1">Port {port}</div>
        </div>
        <div className="flex justify-center text-[10px] font-mono-data text-[var(--muted)]">↓</div>
        <TopologyColumn
          title={`Providers (${upstreamRank.total})`}
          items={upstreamRank.shown.map((item) => {
            const meta = upstreamMeta.get(item.name);
            return {
              key: item.name,
              title: item.name,
              meta: item.requests ? `${item.requests.toLocaleString()} req` : 'idle',
              badge: meta?.default ? 'default' : undefined,
            };
          })}
          hidden={upstreamRank.hidden}
          align="start"
        />
      </div>
    </div>
  );
}

function TopologyColumn({
  title,
  items,
  hidden,
  align,
}: {
  title: string;
  items: Array<{ key: string; title: string; meta: string; badge?: string }>;
  hidden: number;
  align: 'start' | 'end';
}) {
  return (
    <div className={`space-y-2 flex flex-col ${align === 'end' ? 'items-end' : 'items-start'}`}>
      <span className="text-[11px] font-mono-data text-[var(--muted)] uppercase w-full">{title}</span>
      {items.length === 0 ? (
        <div className="w-full p-2 border border-dashed border-[var(--rule)] rounded text-[11px] text-[var(--muted)] font-mono-data">
          none
        </div>
      ) : (
        items.map((item) => (
          <div
            key={item.key}
            className="w-full p-2 bg-[var(--surface-2)] border border-[var(--rule)] rounded text-xs font-mono-data flex items-center justify-between gap-2"
          >
            <span className="font-semibold truncate">{item.title}</span>
            <span className="flex items-center gap-1.5 shrink-0">
              {item.badge ? (
                <span className="text-[10px] bg-[var(--accent)]/15 text-[var(--accent)] px-1 rounded">
                  {item.badge}
                </span>
              ) : null}
              <span className="text-[10px] text-[var(--muted)] tabular-nums">{item.meta}</span>
            </span>
          </div>
        ))
      )}
      {hidden > 0 ? (
        <div className="text-[10px] font-mono-data text-[var(--muted)]">+{hidden} more by traffic</div>
      ) : null}
    </div>
  );
}

function TopologyHubLines({ side, count }: { side: 'left' | 'right'; count: number }) {
  const h = Math.max(80, count * 44);
  const midY = h / 2;
  const xs = side === 'left' ? { from: 4, to: 36 } : { from: 36, to: 4 };
  return (
    <div className="flex items-center min-w-[2.5rem]">
      <svg aria-hidden="true" className="w-10 h-full" viewBox={`0 0 40 ${h}`} preserveAspectRatio="none">
        {Array.from({ length: count }, (_, i) => {
          const y = count === 1 ? midY : 22 + (i * (h - 44)) / Math.max(count - 1, 1);
          return (
            <path
              key={`${side}-y-${y.toFixed(2)}`}
              d={`M ${xs.from} ${y} C 20 ${y}, 20 ${midY}, ${xs.to} ${midY}`}
              fill="none"
              stroke="var(--rule-strong)"
              strokeWidth="1.25"
              strokeLinecap="round"
            />
          );
        })}
        <circle cx={side === 'left' ? 36 : 4} cy={midY} r="2.5" fill="var(--accent)" />
      </svg>
    </div>
  );
}
