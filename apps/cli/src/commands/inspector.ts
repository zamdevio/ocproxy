import { readTraces } from '@ocproxy/proxy';
import { controlOrFail } from '../control';
import { clearTraces, replayTrace } from '../inspector/replay';
import { fail, print, show, showTable } from '../output';
import type { CliContext } from '../types';

/**
 * `ocproxy inspector` — read the request traces the data plane records
 * natively: list recent completions, show one in detail (prompt included).
 */
export async function inspectorCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const traces = readTraces(ctx.runtime, 200, ctx.paths).reverse();

  if (sub === 'list') {
    const limit = Number(args[1] ?? 20) || 20;
    const recent = traces.slice(0, limit);
    showTable(
      'inspector',
      ['id', 'time', 'status', 'latency', 'provider'],
      recent.map((t) => [t.id, t.timestamp, String(t.status), `${t.latency_ms}ms`, t.upstream]),
      ctx.opts,
      {
        traces: recent.map((t) => ({
          id: t.id,
          time: t.timestamp,
          status: t.status,
          latency_ms: t.latency_ms,
          upstream: t.upstream,
          client: t.client,
          model: t.model,
        })),
      },
      'no inspector traces yet. route a completion through the proxy first',
    );
    return;
  }

  if (sub === 'show') {
    const id = args[1];
    if (!id) fail('usage: ocproxy inspector show <id>', ctx.opts);
    const trace = traces.find((t) => t.id === id);
    if (!trace) fail(`no trace ${id}`, ctx.opts);
    const preview = JSON.stringify(trace)
      .replace(/Bearer\s+\S+/gi, 'Bearer ***')
      .slice(0, 240);
    show(
      'inspector show',
      [
        ['id', trace.id],
        ['time', trace.timestamp],
        ['status', String(trace.status)],
        ['latency', `${trace.latency_ms}ms`],
        ['provider', trace.upstream],
        ['token', trace.client],
        ['model', trace.model],
        ['preview', preview],
      ],
      ctx.opts,
      {
        id: trace.id,
        time: trace.timestamp,
        status: trace.status,
        latency_ms: trace.latency_ms,
        upstream: trace.upstream,
        client: trace.client,
        model: trace.model,
        preview,
      },
    );
    return;
  }

  if (sub === 'replay') {
    const id = args[1];
    if (!id) fail('usage: ocproxy inspector replay <id>', ctx.opts);
    const res = await controlOrFail(ctx, () => replayTrace(ctx, id));
    show(
      'inspector replay',
      [
        ['id', res.id],
        ['status', String(res.status)],
        ['latency', `${res.ms}ms`],
        ['url', res.url],
        ['reply', res.reply.slice(0, 240)],
      ],
      ctx.opts,
      res,
    );
    return;
  }

  if (sub === 'clear') {
    const removed = clearTraces(ctx);
    show(
      'inspector clear',
      [
        ['removed', String(removed)],
        ['media', 'cleared'],
      ],
      ctx.opts,
      { removed },
    );
    return;
  }

  fail(`inspector ${sub}: unknown subcommand`, ctx.opts);
}
