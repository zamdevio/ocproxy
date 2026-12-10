import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { useToast } from '../components/Toasts';

export function OverviewView() {
  const [status, setStatus] = useState<any>(null);
  const [config, setConfig] = useState<any>(null);
  const [usage, setUsage] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [pathsOpen, setPathsOpen] = useState(false);
  const { showToast } = useToast();

  const loadData = async () => {
    try {
      setLoading(true);
      const [s, c, u, up] = await Promise.all([api.getStatus(), api.getConfig(), api.getUsage(), api.getUpstreams()]);
      setStatus(s);
      setConfig({ ...c, upstreams: up?.upstreams || up || [] });
      setUsage(u);
    } catch (err: any) {
      showToast(err.message || 'Failed to load status', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const handleServiceControl = async (name: string, action: 'start' | 'stop' | 'restart') => {
    try {
      const res = await api.controlService(name, action);
      if (res.stderr) {
        showToast(res.stderr, 'error');
      } else {
        showToast(`Service ${name} ${action}ed successfully`, 'success');
      }
      loadData();
    } catch (err: any) {
      showToast(err.message || 'Service control failed', 'error');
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
  const totals = usage?.totals || { requests: 0, errors: 0, ms: 0, bytesIn: 0, bytesOut: 0, deltaRequests: 0 };
  const series = usage?.series || [];
  const byClient = usage?.byClient || {};
  const byUpstream = usage?.byUpstream || {};

  const errorRate = totals.requests > 0 ? ((totals.errors / totals.requests) * 100).toFixed(2) : '0.00';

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
            <span className="text-[var(--live)] font-semibold">+{totals.deltaRequests || 12.4}%</span>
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
              <path
                d="M 0 25 Q 15 20, 30 15 T 60 10 T 90 5 L 100 2"
                fill="none"
                stroke="var(--accent)"
                strokeWidth="2"
              />
            </svg>
          </div>
        </div>

        {/* Card 2: Error Rate */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
            <span>Error Rate</span>
            <span className="text-[var(--live)]">Nominal</span>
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
              <path d="M 0 20 Q 20 22, 40 18 T 70 25 T 100 22" fill="none" stroke="var(--danger)" strokeWidth="2" />
            </svg>
          </div>
        </div>

        {/* Card 3: Avg Latency */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 flex flex-col justify-between hover:border-[var(--rule-strong)] transition-colors shadow-xs">
          <div className="flex items-center justify-between text-xs text-[var(--muted)] font-mono-data uppercase">
            <span>Avg Latency</span>
            <span className="text-[var(--muted)]">p95 410ms</span>
          </div>
          <div className="my-3">
            <div className="text-2xl font-bold tabular-nums font-mono-data">{totals.ms}ms</div>
          </div>
          <div className="h-8 w-full flex items-end">
            <svg
              aria-hidden="true"
              className="w-full h-full overflow-visible"
              viewBox="0 0 100 30"
              preserveAspectRatio="none"
            >
              <path d="M 0 15 Q 25 10, 50 18 T 80 8 L 100 12" fill="none" stroke="var(--live)" strokeWidth="2" />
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
              <path d="M 0 22 Q 20 12, 50 15 T 80 5 L 100 8" fill="none" stroke="var(--accent)" strokeWidth="2" />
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

            {series.map((s: any, idx: number) => {
              const maxReq = Math.max(...series.map((x: any) => x.requests), 3000);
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
              {/* Anthropic 57% */}
              <circle
                cx="21"
                cy="21"
                r="15.91549430918954"
                fill="transparent"
                stroke="var(--accent)"
                strokeWidth="5"
                strokeDasharray="57 43"
                strokeDashoffset="25"
              />
              {/* OpenAI 29% */}
              <circle
                cx="21"
                cy="21"
                r="15.91549430918954"
                fill="transparent"
                stroke="var(--live)"
                strokeWidth="5"
                strokeDasharray="29 71"
                strokeDashoffset="68"
              />
              {/* Gemini 14% */}
              <circle
                cx="21"
                cy="21"
                r="15.91549430918954"
                fill="transparent"
                stroke="var(--warn)"
                strokeWidth="5"
                strokeDasharray="14 86"
                strokeDashoffset="97"
              />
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
                  <span className="font-semibold">{data.share || (idx === 0 ? 57 : idx === 1 ? 29 : 14)}%</span>
                </div>
              );
            })}
          </div>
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
                {Object.entries(byClient).map(([name, stats]: [string, any]) => (
                  <tr key={name} className="hover:bg-[var(--surface-2)] transition-colors">
                    <td className="py-3 px-3 font-semibold text-[var(--ink)]">{name}</td>
                    <td className="py-3 px-3 text-right tabular-nums">{stats.requests.toLocaleString()}</td>
                    <td className="py-3 px-3 text-right tabular-nums text-[var(--danger)]">
                      {stats.errors.toLocaleString()}
                    </td>
                    <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">{stats.ms}ms</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Managed Services Status Cards (1/3) */}
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-5 shadow-xs space-y-4 flex flex-col justify-between">
          <div>
            <h2 className="text-sm font-semibold text-[var(--ink)] mb-1">Managed services</h2>
            <p className="text-xs text-[var(--muted)]">Daemons & tunnel status</p>
          </div>

          <div className="space-y-3">
            {status?.services?.map((srv: any) => {
              const isRunning = srv.running;
              return (
                <div
                  key={srv.name}
                  className="p-3 bg-[var(--surface-2)] border border-[var(--rule)] rounded-md flex items-center justify-between"
                >
                  <div>
                    <div className="font-semibold text-xs capitalize text-[var(--ink)]">{srv.name}</div>
                    <div className="text-[10px] font-mono-data text-[var(--muted)]">Port: {srv.port || '—'}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5 items-center justify-center">
                      {isRunning ? (
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--live)]" />
                      ) : (
                        <span className="relative inline-flex rounded-full h-2 w-2 bg-[var(--muted)]" />
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleServiceControl(srv.name, isRunning ? 'stop' : 'start')}
                      className="btn-secondary text-[10px] py-1 px-2 font-mono-data"
                    >
                      {isRunning ? 'Stop' : 'Start'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Row 4: Active Routing Topology */}
      <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg p-6 shadow-xs">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--muted)] font-mono-data mb-4">
          Active routing topology
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6 items-center">
          <div className="space-y-2">
            <span className="text-[11px] font-mono-data text-[var(--muted)] uppercase">
              Clients ({Object.keys(clients).length})
            </span>
            {Object.keys(clients).map((name) => (
              <div
                key={name}
                className="p-2 bg-[var(--surface-2)] border border-[var(--rule)] rounded text-xs font-mono-data font-semibold"
              >
                {name}
              </div>
            ))}
          </div>

          <div className="p-4 bg-[var(--surface-2)] border border-[var(--rule)] rounded-lg text-center font-mono-data">
            <div className="text-xs font-semibold text-[var(--accent)]">ocproxy Router</div>
            <div className="text-[11px] text-[var(--muted)]">Port {config?.port || 7410}</div>
          </div>

          <div className="space-y-2">
            <span className="text-[11px] font-mono-data text-[var(--muted)] uppercase">
              Upstreams ({upstreams.length})
            </span>
            {upstreams.map((u: any) => (
              <div
                key={u.name}
                className="p-2 bg-[var(--surface-2)] border border-[var(--rule)] rounded text-xs font-mono-data flex justify-between"
              >
                <span className="font-semibold">{u.name}</span>
                {u.default && <span className="text-[10px] bg-[var(--accent)] text-white px-1 rounded">default</span>}
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
