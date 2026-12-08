import { type UsageTotals, parseSince, readUsage } from '@ocproxy/core';
import { print } from '../output';
import { header, table } from '../style';
import type { CliContext } from '../types';

function mib(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)}M`;
}

function rows(label: string, map: Record<string, UsageTotals>): string[][] {
  return Object.entries(map).map(([name, totals]) => [
    name,
    String(totals.requests),
    String(totals.errors),
    `${Math.round(totals.ms / Math.max(1, totals.requests))}ms`,
    mib(totals.bytesIn),
    mib(totals.bytesOut),
  ]);
}

export async function usageCommand(ctx: CliContext): Promise<void> {
  const sinceMs = parseSince(typeof ctx.flags.since === 'string' ? ctx.flags.since : undefined);
  const summary = readUsage(ctx.runtime, ctx.paths, sinceMs);
  if (ctx.opts.json) {
    print(summary, ctx.opts);
    return;
  }
  print(header('ocproxy usage', `last ${Math.round(sinceMs / 86_400_000)}d`), ctx.opts);
  print(
    `  requests ${summary.totals.requests}  errors ${summary.totals.errors}  in ${mib(summary.totals.bytesIn)}  out ${mib(summary.totals.bytesOut)}`,
    ctx.opts,
  );
  const headerRow = ['name', 'reqs', 'errs', 'avg', 'in', 'out'];
  if (Object.keys(summary.byClient).length) {
    print('\nclients', ctx.opts);
    print(table(headerRow, rows('client', summary.byClient)), ctx.opts);
  }
  if (Object.keys(summary.byUpstream).length) {
    print('\nupstreams', ctx.opts);
    print(table(headerRow, rows('upstream', summary.byUpstream)), ctx.opts);
  }
  if (summary.totals.requests === 0) print('  no recorded traffic yet', ctx.opts);
}
