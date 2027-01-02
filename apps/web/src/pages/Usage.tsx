import React from 'react';
import { api } from '../api';
import { type Column, DataTable } from '../components/DataTable';
import { LoadingBlock } from '../components/LoadingBlock';
import { PageHeader } from '../components/PageHeader';
import { ProviderIcon } from '../components/ProviderIcon';
import { QueryError } from '../components/QueryError';
import { sectionHref } from '../lib/sectionLink';
import { usePageQuery } from '../usePageQuery';
import { rankUsage } from './overviewRank';

export function UsageView() {
  const { data, isLoading, error, refetch } = usePageQuery('usage', () => api.getUsage());
  const loading = isLoading && !data;

  if (loading) {
    return <LoadingBlock label="Loading usage analytics" />;
  }
  if (error && !data) {
    return (
      <div className="space-y-4">
        <PageHeader title="Usage & Quotas" description="7-day rolling window traffic analytics." />
        <QueryError error={error} onRetry={() => void refetch()} label="Could not load usage analytics" />
      </div>
    );
  }

  const totals = data?.totals || { requests: 0, errors: 0, ms: 0, bytesIn: 0, bytesOut: 0 };
  const byClient = data?.byClient || {};
  const byUpstream = data?.byUpstream || {};
  const rankedClients = rankUsage(byClient);
  const rankedUpstreams = rankUsage(byUpstream);

  const usageColumnsTail: Array<Column<{ name: string; stats: any }>> = [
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
      header: 'Avg TTFB',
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

  const clientColumns: Array<Column<{ name: string; stats: any }>> = [
    {
      key: 'name',
      header: 'Token',
      cellClass: 'font-semibold text-[var(--ink)]',
      render: ({ name }) => name,
    },
    ...usageColumnsTail,
  ];

  const upstreamColumns: Array<Column<{ name: string; stats: any }>> = [
    {
      key: 'name',
      header: 'Provider',
      cellClass: 'font-semibold text-[var(--ink)]',
      render: ({ name }) => (
        <span className="inline-flex items-center gap-2 min-w-0">
          <ProviderIcon name={name} size="sm" />
          <span className="truncate">{name}</span>
        </span>
      ),
    },
    ...usageColumnsTail,
  ];

  return (
    <div className="space-y-8">
      <PageHeader
        title="Usage & Quotas"
        description="7-day rolling window traffic analytics broken down by token and provider."
        actions={
          <button
            type="button"
            className="btn-secondary text-xs"
            onClick={() => {
              window.location.hash = sectionHref('settings', 'usage');
            }}
          >
            Manage
          </button>
        }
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
          <div className="text-[12px] text-[var(--muted)] mb-1">Avg TTFB</div>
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
      <p className="text-[11px] text-[var(--muted)]">
        Avg TTFB is the average time to the first provider response; streamed completions are not averaged by full
        duration. Usage retention and clearing live in{' '}
        <button
          type="button"
          className="text-[var(--accent)] hover:underline"
          onClick={() => {
            window.location.hash = sectionHref('settings', 'usage');
          }}
        >
          Settings → Usage
        </button>
        .
      </p>

      {/* By Token Table */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by token</h2>
          <span className="text-[11px] text-[var(--muted)]">Ranked by request count</span>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable columns={clientColumns} rows={rankedClients} rowKey={({ name }) => name} />
        </div>
      </div>

      {/* By provider table */}
      <div className="space-y-3">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-sm font-semibold text-[var(--muted)]">Usage by provider</h2>
          <span className="text-[11px] text-[var(--muted)]">Ranked by request count</span>
        </div>
        <div className="bg-[var(--surface)] border border-[var(--rule)] rounded-lg shadow-xs overflow-hidden">
          <DataTable columns={upstreamColumns} rows={rankedUpstreams} rowKey={({ name }) => name} />
        </div>
      </div>
    </div>
  );
}
