import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { LoadingBlock } from '../components/LoadingBlock';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';

export function UsageView() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const { showToast } = useToast();

  const loadUsage = async (soft = false) => {
    try {
      if (!soft) setLoading(true);
      const res = await api.getUsage();
      setData(res);
    } catch (err: any) {
      showToast(err.message || 'Failed to load usage statistics', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadUsage(false);
  }, []);

  usePageRefresh(() => loadUsage(true), 'usage');

  if (loading && !data) {
    return <LoadingBlock label="Loading usage analytics" />;
  }

  const totals = data?.totals || { requests: 0, errors: 0, ms: 0, bytesIn: 0, bytesOut: 0 };
  const byClient = data?.byClient || {};
  const byUpstream = data?.byUpstream || {};

  return (
    <div className="space-y-10">
      <div className="pb-6 border-b border-[var(--rule)]">
        <h1 className="text-xl font-semibold tracking-tight">Usage & Quotas</h1>
        <p className="text-xs text-[var(--muted)] mt-0.5">
          7-day rolling window traffic analytics broken down by client and upstream provider.
        </p>
      </div>

      {/* Totals Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y md:divide-y-0 divide-[var(--rule)] border border-[var(--rule)] rounded-md bg-[var(--surface)] font-mono-data">
        <div className="p-4">
          <div className="text-[12px] text-[var(--muted)] mb-1">Total requests</div>
          <div className="text-[28px] font-semibold tabular-nums text-[var(--ink)] leading-none">
            {totals.requests.toLocaleString()}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[12px] text-[var(--muted)] mb-1">Errors</div>
          <div className="text-[28px] font-semibold tabular-nums text-[var(--danger)] leading-none">
            {totals.errors.toLocaleString()}
          </div>
        </div>
        <div className="p-4">
          <div className="text-[12px] text-[var(--muted)] mb-1">Avg latency</div>
          <div className="text-[28px] font-semibold tabular-nums text-[var(--ink)] leading-none">
            {totals.requests ? Math.round(totals.ms / totals.requests) : 0}ms
          </div>
        </div>
        <div className="p-4">
          <div className="text-[12px] text-[var(--muted)] mb-1">Bytes in</div>
          <div className="text-[28px] font-semibold tabular-nums text-[var(--ink)] leading-none">
            {(totals.bytesIn / 1024 / 1024).toFixed(1)} <span className="text-xs text-[var(--muted)]">MB</span>
          </div>
        </div>
        <div className="p-4 col-span-2 md:col-span-1">
          <div className="text-[12px] text-[var(--muted)] mb-1">Bytes out</div>
          <div className="text-[28px] font-semibold tabular-nums text-[var(--ink)] leading-none">
            {(totals.bytesOut / 1024 / 1024).toFixed(1)} <span className="text-xs text-[var(--muted)]">MB</span>
          </div>
        </div>
      </div>

      {/* By Client Table */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by client</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">Client name</th>
                <th className="py-3 px-3 font-semibold text-right">Requests</th>
                <th className="py-3 px-3 font-semibold text-right">Errors</th>
                <th className="py-3 px-3 font-semibold text-right">Avg latency</th>
                <th className="py-3 px-3 font-semibold text-right">Bytes In / Out</th>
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
                  <td className="py-3 px-3 text-right tabular-nums">
                    {stats.requests ? Math.round(stats.ms / stats.requests) : 0}ms
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                    {(stats.bytesIn / 1024 / 1024).toFixed(1)} MB / {(stats.bytesOut / 1024 / 1024).toFixed(1)} MB
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* By Upstream Table */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by upstream</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule-strong)] font-mono-data text-[var(--muted)] text-[11px] tracking-[.04em] uppercase">
                <th className="py-3 px-3 font-semibold">Upstream name</th>
                <th className="py-3 px-3 font-semibold text-right">Requests</th>
                <th className="py-3 px-3 font-semibold text-right">Errors</th>
                <th className="py-3 px-3 font-semibold text-right">Avg latency</th>
                <th className="py-3 px-3 font-semibold text-right">Bytes In / Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {Object.entries(byUpstream).map(([name, stats]: [string, any]) => (
                <tr key={name} className="hover:bg-[var(--surface-2)] transition-colors">
                  <td className="py-3 px-3 font-semibold text-[var(--ink)]">{name}</td>
                  <td className="py-3 px-3 text-right tabular-nums">{stats.requests.toLocaleString()}</td>
                  <td className="py-3 px-3 text-right tabular-nums text-[var(--danger)]">
                    {stats.errors.toLocaleString()}
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums">
                    {stats.requests ? Math.round(stats.ms / stats.requests) : 0}ms
                  </td>
                  <td className="py-3 px-3 text-right tabular-nums text-[var(--muted)]">
                    {(stats.bytesIn / 1024 / 1024).toFixed(1)} MB / {(stats.bytesOut / 1024 / 1024).toFixed(1)} MB
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
