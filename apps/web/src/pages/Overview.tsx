import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { ConfirmDialog } from '../components/Dialog';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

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
  const [status, setStatus] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [nodes, setNodes] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [pathsOpen, setPathsOpen] = useState(false);
  const [pendingService, setPendingService] = useState<string | null>(null);
  const [pendingGateway, setPendingGateway] = useState(false);
  const [confirmStop, setConfirmStop] = useState<{ name: string; action: 'stop' | 'restart' } | null>(null);
  const { showToast } = useToast();

  const loadData = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const [s, c, u, up, n] = await Promise.all([
        api.getStatus(),
        api.getConfig(),
        api.getUsage(),
        api.getUpstreams(),
        api.getNodes().catch(() => ({ nodes: [] })),
      ]);
      setStatus(s);
      setConfig({ ...c, upstreams: up?.upstreams || up || [] });
      setUsage(u);
      setNodes(Array.isArray(n?.nodes) ? n.nodes : []);
    } catch (err: any) {
      showToast(err.message || 'Failed to load status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadData(false);
  }, []);

  usePageRefresh(() => loadData(true), 'overview');

  const requestServiceControl = (name: string, action: 'start' | 'stop' | 'restart') => {
    if (action === 'stop' || (name === 'proxy' && action === 'restart')) {
      setConfirmStop({ name, action });
      return;
    }
    void handleServiceControl(name, action);
  };

  const handleServiceControl = async (name: string, action: 'start' | 'stop' | 'restart') => {
    if (pendingService) return;
    setPendingService(name);
    try {
      const res =
        name === 'cloudflared'
          ? await api.controlTunnel(action === 'restart' ? 'rotate' : action)
          : await api.controlService(name, action);
      if (res.stderr) {
        showToast(res.stderr, 'error');
      } else {
        showToast(`Service ${name} ${action}ed successfully`, 'success');
      }
      void loadData(true);
    } catch (err: any) {
      showToast(err.message || 'Service control failed', 'error');
    } finally {
      setPendingService(null);
    }
  };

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
  const upstreams = config?.upstreams || [];
  const reloadError = config?._reload_error;
  const totals = usage?.totals || { requests: 0, errors: 0, ms: 0, bytesIn: 0, bytesOut: 0 };
  const series = usage?.series || [];
  const byClient = usage?.byClient || {};
  const byUpstream = usage?.byUpstream || {};
  const avgLatency = totals.requests > 0 ? Math.round(totals.ms / totals.requests) : 0;
  const upstreamShares = Object.entries(byUpstream).map(([name, data]: [string, any]) => ({
    name,
    requests: Number(data.requests) || 0,
  }));
  const upstreamTotal = upstreamShares.reduce((sum, item) => sum + item.requests, 0);

  const errorRate = totals.requests > 0 ? ((totals.errors / totals.requests) * 100).toFixed(2) : '0.00';

  const proxy = status?.services?.find((srv: { name?: string }) => srv.name === 'proxy');
  const gateway = status?.services?.find((srv: { name?: string }) => srv.name === 'gateway');
  const gatewayMeta = status?.gateway;
  const gatewayEnabled = gatewayMeta?.enabled ?? gateway?.enabled ?? config?.gateway?.enabled !== false;
  const gatewayPort = gatewayMeta?.port || gateway?.port || proxy?.port || config?.port || 7410;
  const gatewayHost = gatewayMeta?.host || config?.host || '127.0.0.1';
  const gatewayUrl = gatewayMeta?.url || `http://${gatewayHost}:${gatewayPort}/gateway`;
  const now = Date.now();
  const nodeCounts = {
    total: nodes.length,
    ready: nodes.filter(
      (node: any) =>
        node.enabled !== false &&
        !(typeof node.cooldownUntil === 'number' && node.cooldownUntil > now) &&
        (Number(node.usedToday) || 0) < Math.max(1, Number(node.softCap) || 150),
    ).length,
    cooling: nodes.filter((node: any) => typeof node.cooldownUntil === 'number' && node.cooldownUntil > now).length,
    capped: nodes.filter(
      (node: any) =>
        node.enabled !== false && (Number(node.usedToday) || 0) >= Math.max(1, Number(node.softCap) || 150),
    ).length,
    disabled: nodes.filter((node: any) => node.enabled === false).length,
  };

  const handleGatewayToggle = async (enabled: boolean) => {
    if (pendingGateway) return;
    setPendingGateway(true);
    try {
      await api.setGateway({ enabled });
      showToast(enabled ? 'Gateway attached' : 'Gateway detached', 'success');
      await loadData(true);
    } catch (err: any) {
      showToast(err.message || 'Gateway toggle failed', 'error');
    } finally {
      setPendingGateway(false);
    }
  };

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
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-4 pb-6 border-b border-[var(--rule)]">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-semibold tracking-tight text-[var(--ink)]">Overview & Telemetry</h1>
            <span className="text-xs font-mono-data px-2.5 py-0.5 rounded bg-[var(--surface-2)] border border-[var(--rule)] text-[var(--muted)]">
              v{status?.version}
            </span>
          </div>
          <p className="text-xs text-[var(--muted)] mt-1">
            Real-time telemetry, traffic analytics, and active upstream dispatch nodes.
          </p>
        </div>
        <button type="button" onClick={() => setPathsOpen(!pathsOpen)} className="btn-secondary text-xs">
          {pathsOpen ? 'Hide Paths' : 'Show Runtime Paths'}
        </button>
      </div>

      {pathsOpen && status?.paths && (
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 font-mono-data text-xs space-y-2">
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
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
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
            <div className="text-2xl font-bold tabular-nums font-mono-data">{totals.requests.toLocaleString()}</div>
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
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
            <span>Error Rate</span>
            <span className="text-[var(--muted)]">{totals.errors ? `${totals.errors} errors` : 'none'}</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold tabular-nums font-mono-data text-[var(--danger)]">{errorRate}%</div>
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

        {/* Card 3: Avg Latency */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
            <span>Avg Latency</span>
            <span className="text-[var(--muted)]">average</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold tabular-nums font-mono-data">{avgLatency}ms</div>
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
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
            <span>Bandwidth</span>
            <span className="text-[var(--muted)]">In + Out</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold tabular-nums font-mono-data">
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
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Bar Chart: Traffic Over Time */}
        <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)]">Traffic over time</h2>
              <p className="text-xs text-[var(--muted)]">Daily request volume and error distribution (last 7 days)</p>
            </div>
            <span className="text-xs font-mono-data text-[var(--muted)] bg-[var(--surface-2)] px-2 py-1 rounded">
              UTC
            </span>
          </div>

          {/* Hand-rolled SVG Bar Chart */}
          <div className="h-48 w-full flex items-end gap-3 pt-6 pb-2 px-2 relative">
            {/* Background grid lines */}
            <div className="absolute inset-0 flex flex-col justify-between pointer-events-none opacity-20">
              <div className="border-b border-[var(--rule)] w-full" />
              <div className="border-b border-[var(--rule)] w-full" />
              <div className="border-b border-[var(--rule)] w-full" />
            </div>

            {series.length === 0 && (
              <p className="text-xs text-[var(--muted)] font-mono-data self-center">
                No traffic recorded in the last 7 days.
              </p>
            )}
            {series.map((s: any, idx: number) => {
              const maxReq = Math.max(...series.map((x: any) => x.requests), 1);
              const heightPct = Math.max(12, Math.round((s.requests / maxReq) * 100));
              const errHeightPct = Math.round((s.errors / maxReq) * 100 * 3);
              return (
                // biome-ignore lint/suspicious/noArrayIndexKey: positional key is intentional here
                <div key={idx} className="flex-1 flex flex-col items-center gap-2 h-full justify-end group relative">
                  {/* Tooltip on hover */}
                  <div className="absolute -top-10 bg-[var(--ink)] text-[var(--bg)] text-[10px] font-mono-data px-2 py-1 rounded opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none whitespace-nowrap z-20 shadow-md">
                    {s.day}: {s.requests} reqs ({s.errors} err)
                  </div>
                  <div className="w-full max-w-[36px] bg-[var(--surface-2)] rounded-t-[4px] flex flex-col justify-end overflow-hidden transition-all group-hover:bg-[var(--rule-strong)]">
                    <div
                      className="w-full bg-[var(--danger)]"
                      style={{ height: `${errHeightPct}%` }}
                      title={`${s.errors} errors`}
                    />
                    <div className="w-full bg-[var(--accent)]" style={{ height: `${heightPct}%` }} />
                  </div>
                  <span className="text-[11px] font-mono-data text-[var(--muted)]">{s.day}</span>
                </div>
              );
            })}
          </div>
          <div className="flex items-center justify-end gap-4 text-xs text-[var(--muted)] pt-3 border-t border-[var(--rule)]">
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

        {/* Donut Chart: Upstream Share */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between shadow-xs">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)]">Upstream share</h2>
            <p className="text-xs text-[var(--muted)]">Request distribution by provider</p>
          </div>

          <div className="flex items-center justify-center py-4">
            <svg aria-hidden="true" className="w-36 h-36" viewBox="0 0 42 42">
              <circle cx="21" cy="21" r="15.91549430918954" fill="transparent" stroke="var(--rule)" strokeWidth="5" />
              {upstreamShares.map((item, idx) => {
                const colors = ['var(--accent)', 'var(--live)', 'var(--warn)'];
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
                    stroke={colors[idx % colors.length]}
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
                100%
              </text>
            </svg>
          </div>

          <div className="space-y-2 pt-2 border-t border-[var(--rule)] text-xs font-mono-data">
            {Object.entries(byUpstream).map(([name, data]: [string, any], idx) => {
              const colors = ['var(--accent)', 'var(--live)', 'var(--warn)'];
              return (
                <div key={name} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span
                      className="w-2.5 h-2.5 rounded-full"
                      style={{ backgroundColor: colors[idx % colors.length] }}
                    />
                    <span className="capitalize">{name}</span>
                  </div>
                  <span className="font-semibold">
                    {upstreamTotal ? Math.round(((Number(data.requests) || 0) / upstreamTotal) * 100) : 0}%
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Gateway panel — in-process pool at /gateway on the main service */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 shadow-xs">
        <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Node gateway</h2>
            <p className="text-xs text-[var(--muted)] max-w-xl">
              Attach or detach the <span className="font-mono-data text-[var(--ink)]">/gateway</span> node pool for
              quota routing. Nodes inventory stays available either way; off only detaches the pool path.
            </p>
          </div>
          <span
            className={`text-[10px] font-mono-data px-2 py-0.5 rounded self-start ${
              gatewayEnabled ? 'text-[var(--live)] bg-[var(--live)]/10' : 'text-[var(--muted)] bg-[var(--surface-2)]'
            }`}
          >
            {gatewayEnabled ? (proxy?.running ? 'On' : 'On (service down)') : 'Off'}
          </span>
        </div>

        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md">
            <div className="text-[10px] font-mono-data uppercase text-[var(--muted)]">Pool URL</div>
            <div className="text-xs font-mono-data text-[var(--ink)] mt-1 break-all">{gatewayUrl}</div>
          </div>
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md">
            <div className="text-[10px] font-mono-data uppercase text-[var(--muted)]">Nodes ready</div>
            <div className="text-lg font-mono-data font-semibold tabular-nums mt-1">
              {nodeCounts.ready}
              <span className="text-[var(--muted)] text-xs font-normal"> / {nodeCounts.total}</span>
            </div>
          </div>
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md">
            <div className="text-[10px] font-mono-data uppercase text-[var(--muted)]">Cooling / capped</div>
            <div className="text-lg font-mono-data font-semibold tabular-nums mt-1">
              {nodeCounts.cooling}
              <span className="text-[var(--muted)] text-xs font-normal"> / {nodeCounts.capped}</span>
            </div>
          </div>
          <div className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md">
            <div className="text-[10px] font-mono-data uppercase text-[var(--muted)]">Disabled</div>
            <div className="text-lg font-mono-data font-semibold tabular-nums mt-1">{nodeCounts.disabled}</div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {gatewayEnabled ? (
            <button
              type="button"
              disabled={pendingGateway}
              onClick={() => void handleGatewayToggle(false)}
              className="btn-secondary text-[11px] py-1 px-2 font-mono-data disabled:opacity-50"
            >
              {pendingGateway ? 'Waiting…' : 'Turn off'}
            </button>
          ) : (
            <button
              type="button"
              disabled={pendingGateway}
              onClick={() => void handleGatewayToggle(true)}
              className="btn-secondary text-[11px] py-1 px-2 font-mono-data disabled:opacity-50"
            >
              {pendingGateway ? 'Waiting…' : 'Turn on'}
            </button>
          )}
          <span className="text-[11px] text-[var(--muted)] self-center font-mono-data">
            {gatewayEnabled ? 'attached · quota routing' : 'detached · /gateway → 404'}
          </span>
        </div>
      </div>

      {/* Row 3: By Client Table & Managed Services */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* By Client Table (2/3) */}
        <div className="lg:col-span-2 bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 shadow-xs flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Traffic by client</h2>
            <p className="text-xs text-[var(--muted)] mb-4">Active developer tokens and request volume</p>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-[var(--rule)] font-mono-data text-[var(--muted)] text-[11px] uppercase">
                  <th className="py-2.5 px-3 font-semibold">Client</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Requests</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Errors</th>
                  <th className="py-2.5 px-3 font-semibold text-right">Latency</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--rule)] font-mono-data">
                {Object.keys(byClient).length === 0 && (
                  <tr>
                    <td className="py-4 px-3 text-[var(--muted)]" colSpan={4}>
                      No client traffic in the last 7 days.
                    </td>
                  </tr>
                )}
                {Object.entries(byClient).map(([name, stats]: [string, any]) => (
                  <tr key={name} className="hover:bg-[var(--surface-2)] transition-colors">
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">{name}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{stats.requests.toLocaleString()}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[var(--danger)]">
                      {stats.errors.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                      {stats.requests ? Math.round(stats.ms / stats.requests) : 0}ms
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 shadow-xs space-y-4 flex flex-col">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Managed services</h2>
              <p className="text-xs text-[var(--muted)]">Proxy, gateway, and tunnel process status</p>
            </div>
            <span className="text-[10px] font-mono-data text-[var(--muted)]">
              {(status?.services ?? []).filter((srv: { running?: boolean }) => srv.running).length} running
            </span>
          </div>

          <div className="space-y-3">
            {status?.services?.map((srv: any) => {
              const isGateway = srv.name === 'gateway';
              const isCloudflared = srv.name === 'cloudflared';
              const isRunning = srv.running;
              const gatewayOn = isGateway ? (srv.enabled ?? gatewayEnabled) : false;
              const tunnelUrl =
                (typeof srv.url === 'string' && srv.url) ||
                (typeof status?.tunnel?.url === 'string' && status.tunnel.url) ||
                null;
              const detail =
                srv.name === 'proxy'
                  ? 'Dashboard and data plane'
                  : isGateway
                    ? 'Quota routing at /gateway'
                    : 'Public tunnel';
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
                    <span
                      className={`text-[10px] font-mono-data px-2 py-0.5 rounded ${
                        (isGateway ? gatewayOn : isRunning)
                          ? 'text-[var(--live)] bg-[var(--live)]/10'
                          : 'text-[var(--muted)] bg-[var(--surface)]'
                      }`}
                    >
                      {isGateway ? (gatewayOn ? 'On' : 'Off') : isRunning ? 'Running' : 'Stopped'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono-data text-[var(--muted)]">
                    {isCloudflared ? (
                      <span className="break-all text-left">{tunnelUrl || 'No tunnel URL yet'}</span>
                    ) : (
                      <span>{isGateway ? '/gateway' : `Port ${srv.port || '—'}`}</span>
                    )}
                    <span>{isGateway ? 'pool attach' : isCloudflared ? '' : `PID ${srv.pid || '—'}`}</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {isGateway ? (
                      <button
                        type="button"
                        disabled={pendingGateway}
                        onClick={() => void handleGatewayToggle(!gatewayOn)}
                        className="btn-secondary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                      >
                        {pendingGateway ? 'Waiting…' : gatewayOn ? 'Turn off' : 'Turn on'}
                      </button>
                    ) : (
                      <>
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
                            disabled={pendingService !== null}
                            onClick={() => requestServiceControl(srv.name, 'stop')}
                            className="btn-secondary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                          >
                            {pendingService === srv.name ? 'Waiting…' : 'Stop'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={pendingService !== null}
                            onClick={() => requestServiceControl(srv.name, 'start')}
                            className="btn-secondary text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                          >
                            {pendingService === srv.name ? 'Waiting…' : 'Start'}
                          </button>
                        )}
                        {isRunning ? (
                          <button
                            type="button"
                            disabled={pendingService !== null}
                            onClick={() => requestServiceControl(srv.name, 'restart')}
                            className="btn-ghost text-[10px] py-1 px-2 font-mono-data disabled:opacity-50"
                          >
                            Restart
                          </button>
                        ) : null}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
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
          confirmStop?.name === 'proxy'
            ? 'Stopping or restarting the proxy also takes this dashboard offline until `ocproxy service start` brings it back.'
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
          title={`Clients (${clientRank.total})`}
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
          title={`Upstreams (${upstreamRank.total})`}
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
          title={`Clients (${clientRank.total})`}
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
          title={`Upstreams (${upstreamRank.total})`}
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
                <span className="text-[10px] bg-[var(--accent)] text-white px-1 rounded">{item.badge}</span>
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
