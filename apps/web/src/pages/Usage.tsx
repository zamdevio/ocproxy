import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { useToast } from '../components/Toasts';
import { usePageRefresh } from '../usePageRefresh';
import { rankUsage } from './overviewRank';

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
  const rankedClients = rankUsage(byClient);
  const rankedUpstreams = rankUsage(byUpstream);

  return (
    <div className="space-y-10">
      <PageHeader
        title="Usage & Quotas"
        description="7-day rolling window traffic analytics broken down by token and provider."
      />

      {/* Totals Strip */}
      <div className="grid grid-cols-2 md:grid-cols-5 divide-x divide-y md:divide-y-0 divide-[var(--rule)] border border-[var(--rule)] rounded-lg bg-[var(--surface)]">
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

      {/* By Token Table */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by token</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                <th className="py-3 px-3 font-semibold">Token</th>
                <th className="py-3 px-3 font-semibold text-right">Requests</th>
                <th className="py-3 px-3 font-semibold text-right">Errors</th>
                <th className="py-3 px-3 font-semibold text-right">Avg latency</th>
                <th className="py-3 px-3 font-semibold text-right">Bytes In / Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {rankedClients.map(({ name, stats }: { name: string; stats: any }) => (
                <tr key={name} className="hover:bg-[var(--hover-fill)] transition-colors">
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

      {/* By provider table */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by provider</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="border-b border-[var(--rule)] text-[11px] font-medium text-[var(--muted)]">
                <th className="py-3 px-3 font-semibold">Provider name</th>
                <th className="py-3 px-3 font-semibold text-right">Requests</th>
                <th className="py-3 px-3 font-semibold text-right">Errors</th>
                <th className="py-3 px-3 font-semibold text-right">Avg latency</th>
                <th className="py-3 px-3 font-semibold text-right">Bytes In / Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--rule)] font-mono-data">
              {rankedUpstreams.map(({ name, stats }: { name: string; stats: any }) => (
                <tr key={name} className="hover:bg-[var(--hover-fill)] transition-colors">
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
