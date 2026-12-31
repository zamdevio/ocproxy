import React, { useEffect, useState } from 'react';
import { api } from '../api';
import { type Column, DataTable } from '../components/DataTable';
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

  const usageColumns: Array<Column<{ name: string; stats: any }>> = [
    {
      key: 'name',
      header: 'Name',
      cellClass: 'font-semibold text-[var(--ink)]',
      render: ({ name }) => name,
    },
    {
      key: 'requests',
      header: 'Requests',
      align: 'right',
      cellClass: 'tabular-nums',
      render: ({ stats }) => stats.requests.toLocaleString(),
    },
    {
      key: 'errors',
      header: 'Errors',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--danger)]',
      render: ({ stats }) => stats.errors.toLocaleString(),
    },
    {
      key: 'latency',
      header: 'Avg latency',
      align: 'right',
      cellClass: 'tabular-nums',
      render: ({ stats }) => `${stats.requests ? Math.round(stats.ms / stats.requests) : 0}ms`,
    },
    {
      key: 'bytes',
      header: 'Bytes In / Out',
      align: 'right',
      cellClass: 'tabular-nums text-[var(--muted)]',
      render: ({ stats }) =>
        `${(stats.bytesIn / 1024 / 1024).toFixed(1)} MB / ${(stats.bytesOut / 1024 / 1024).toFixed(1)} MB`,
    },
  ];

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
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable columns={usageColumns} rows={rankedClients} rowKey={({ name }) => name} />
        </div>
      </div>

      {/* By provider table */}
      <div className="space-y-3">
        <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by provider</h2>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable columns={usageColumns} rows={rankedUpstreams} rowKey={({ name }) => name} />
        </div>
      </div>
    </div>
  );
}
