import { controlOrFail } from '../control';
import { addEgress, listEgress, probeEgress, removeEgress, replaceEgress, resetEgress } from '../egress-control';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';

export async function egressCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';

  if (sub === 'list') {
    const list = listEgress(ctx);
    showTable(
      'egress',
      ['#', 'target', 'cooldown'],
      list.map((url, index) => [String(index), url, '-']),
      ctx.opts,
      { egress: list.map((target) => ({ target, cooldown: null })) },
      'no egress targets. add one with: ocproxy egress add URL',
    );
    return;
  }

  if (sub === 'add') {
    const url = args[1];
    if (!url) fail('usage: ocproxy egress add URL', ctx.opts);
    const list = await controlOrFail(ctx, () => addEgress(ctx, url, 'cli'));
    show(
      'egress add',
      [
        ['target', url],
        ['count', String(list.length)],
      ],
      ctx.opts,
      { target: url, egress: list },
    );
    return;
  }

  if (sub === 'set') {
    const from = typeof ctx.flags.from === 'string' ? ctx.flags.from : undefined;
    const to = typeof ctx.flags.to === 'string' ? ctx.flags.to : undefined;
    if (!from || !to) fail('usage: ocproxy egress set --from URL --to URL', ctx.opts);
    const list = await controlOrFail(ctx, () => replaceEgress(ctx, from, to, 'cli'));
    show(
      'egress set',
      [
        ['from', from],
        ['to', to],
        ['count', String(list.length)],
      ],
      ctx.opts,
      { from, to, egress: list },
    );
    return;
  }

  if (sub === 'remove' || sub === 'rm') {
    const url = args[1];
    if (!url) fail('usage: ocproxy egress remove URL', ctx.opts);
    const remaining = await controlOrFail(ctx, () => removeEgress(ctx, url, 'cli'));
    show(
      'egress remove',
      [
        ['target', url],
        ['remaining', String(remaining.length)],
      ],
      ctx.opts,
      { target: url, remaining: remaining.length },
    );
    return;
  }

  if (sub === 'reset') {
    const list = await controlOrFail(ctx, () => resetEgress(ctx, 'cli'));
    show(
      'egress reset',
      [
        ['egress', 'direct'],
        ['cooldown', 'cleared'],
      ],
      ctx.opts,
      { egress: list, cooldown: 'cleared' },
    );
    return;
  }

  if (sub === 'probe') {
    const probed = await probeEgress(ctx, args[1]);
    showTable(
      'egress probe',
      ['target', 'reachable', 'status', 'latency'],
      probed.map((row) => [
        row.name,
        row.reachable ? 'yes' : 'no',
        row.status === null ? (row.error ?? '-') : `HTTP ${row.status}`,
        `${row.latency_ms}ms`,
      ]),
      ctx.opts,
      { probes: probed },
    );
    if (probed.some((row) => !row.reachable)) fail('one or more egress targets failed', ctx.opts);
    return;
  }

  fail(`egress ${sub}: unknown subcommand`, ctx.opts);
}
