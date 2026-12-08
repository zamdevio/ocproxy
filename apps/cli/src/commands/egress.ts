import { createConfigStore } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { table } from '../style';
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
    if (ctx.opts.json) {
      print({ egress: list }, ctx.opts);
    } else {
      print(
        table(
          ['#', 'egress'],
          list.map((url, index) => [String(index), url]),
        ),
        ctx.opts,
      );
    }
    return;
  }

  if (sub === 'add') {
    const url = args[1];
    if (!url) fail('usage: ocproxy egress add URL', ctx.opts);
    const list = current();
    if (list.includes(url)) fail(`already present: ${url}`, ctx.opts);
    save([...list, url]);
    ok(`added egress ${url}`, ctx.opts);
    return;
  }

  if (sub === 'rm') {
    const url = args[1];
    if (!url) fail('usage: ocproxy egress rm URL', ctx.opts);
    save(current().filter((value) => value !== url));
    ok(`removed egress ${url}`, ctx.opts);
    return;
  }

  if (sub === 'reset') {
    save(['direct']);
    ok('egress reset to direct', ctx.opts);
    return;
  }

  if (sub === 'probe') {
    const targets = args[1] ? [args[1]] : current();
    for (const target of targets) {
      const started = ctx.runtime.system.now();
      try {
        const res =
          target !== 'direct' && ctx.runtime.network.fetchViaProxy
            ? await ctx.runtime.network.fetchViaProxy(PROBE_URL, { signal: AbortSignal.timeout(10000) }, target)
            : await ctx.runtime.network.fetch(PROBE_URL, { signal: AbortSignal.timeout(10000) });
        ok(`${target}: HTTP ${res.status} in ${ctx.runtime.system.now() - started}ms`, ctx.opts);
      } catch (e) {
        fail(`${target}: ${String((e as Error).message)}`, ctx.opts);
      }
    }
    return;
  }

  fail(`egress ${sub}: unknown subcommand`, ctx.opts);
}
