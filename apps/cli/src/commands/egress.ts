import { createConfigStore } from '@ocproxy/core';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';

const PROBE_URL = 'https://opencode.ai/zen/v1/models';

export async function egressCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const current = () =>
    (store.read().egress ?? 'direct')
      .split(',')
      .map((value) => value.trim())
      .filter(Boolean);
  const save = (list: string[]) =>
    store.update((draft) => {
      draft.egress = list.length ? list.join(',') : 'direct';
    });

  if (sub === 'list') {
    const list = current();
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
    const list = current();
    if (list.includes(url)) fail(`already present: ${url}`, ctx.opts);
    save([...list, url]);
    show(
      'egress add',
      [
        ['target', url],
        ['count', String(current().length)],
      ],
      ctx.opts,
      { target: url, egress: current() },
    );
    return;
  }

  if (sub === 'remove' || sub === 'rm') {
    const url = args[1];
    if (!url) fail('usage: ocproxy egress remove URL', ctx.opts);
    save(current().filter((value) => value !== url));
    show(
      'egress remove',
      [
        ['target', url],
        ['remaining', String(current().length)],
      ],
      ctx.opts,
      { target: url, remaining: current().length },
    );
    return;
  }

  if (sub === 'reset') {
    save(['direct']);
    show(
      'egress reset',
      [
        ['egress', 'direct'],
        ['cooldown', 'cleared'],
      ],
      ctx.opts,
      { egress: ['direct'], cooldown: 'cleared' },
    );
    return;
  }

  if (sub === 'probe') {
    const targets = args[1] ? [args[1]] : current();
    const probed: Array<{
      name: string;
      reachable: boolean;
      status: number | null;
      latency_ms: number;
      error?: string;
    }> = [];
    for (const target of targets) {
      const started = ctx.runtime.system.now();
      try {
        const res =
          target !== 'direct' && ctx.runtime.network.fetchViaProxy
            ? await ctx.runtime.network.fetchViaProxy(PROBE_URL, { signal: AbortSignal.timeout(10000) }, target)
            : await ctx.runtime.network.fetch(PROBE_URL, { signal: AbortSignal.timeout(10000) });
        probed.push({
          name: target,
          reachable: res.ok,
          status: res.status,
          latency_ms: ctx.runtime.system.now() - started,
        });
      } catch (e) {
        probed.push({
          name: target,
          reachable: false,
          status: null,
          latency_ms: ctx.runtime.system.now() - started,
          error: String((e as Error).message),
        });
      }
    }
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
