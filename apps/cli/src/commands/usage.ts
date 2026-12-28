import { type UsageTotals, parseSince, readUsage } from '@ocproxy/core';
import { print, show, showTable } from '../output';
import type { CliContext } from '../types';

function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)}M`;
}

function rows(label: string, map: Record<string, UsageTotals>): string[][] {
  return Object.entries(map).map(([name, totals]) => [
    name,
    String(totals.requests),
    String(totals.errors),
    String(totals.rejected ?? 0),
    `${Math.round(totals.ms / Math.max(1, totals.requests))}ms`,
    mib(totals.bytesIn),
    mib(totals.bytesOut),
  ]);
}

export async function usageCommand(ctx: CliContext): Promise<void> {
  const sinceMs = parseSince(typeof ctx.flags.since === 'string' ? ctx.flags.since : undefined);
  const summary = readUsage(ctx.runtime, ctx.paths, sinceMs);
  const window = `last ${Math.round(sinceMs / 86_400_000)}d`;
  if (ctx.opts.json) {
    print({ window, ...summary }, ctx.opts);
    return;
  }
  show(
    'usage',
    [
      ['window', window],
      ['requests', String(summary.totals.requests)],
      ['errors', String(summary.totals.errors)],
      ...(summary.totals.rejected > 0
        ? ([
            [
              'gate rejected',
              `${summary.totals.rejected} (free gate refused client tools; try ocproxy policy client NAME --tools-mode template)`,
            ],
          ] as Array<[string, string]>)
        : []),
      ['in', mib(summary.totals.bytesIn)],
      ['out', mib(summary.totals.bytesOut)],
    ],
    ctx.opts,
  );
  const headerRow = ['name', 'reqs', 'errs', 'gate', 'avg', 'in', 'out'];
  if (Object.keys(summary.byClient).length) {
    showTable('clients', headerRow, rows('client', summary.byClient), ctx.opts);
  }
  if (Object.keys(summary.byUpstream).length) {
    showTable('upstreams', headerRow, rows('upstream', summary.byUpstream), ctx.opts);
  }
  if (summary.totals.requests === 0) print('  no recorded traffic yet', ctx.opts);
}
