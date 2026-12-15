import { readTraces } from '@ocproxy/proxy';
import { fail, print, show, showTable } from '../output';
import type { CliContext } from '../types';

/**
 * `ocproxy inspector` — read the request traces the data plane records
 * natively: list recent completions, show one in detail (prompt included).
 */
export async function inspectorCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const traces = readTraces(ctx.runtime, 200).reverse();

  if (sub === 'list') {
    const limit = Number(args[1] ?? 20) || 20;
    const recent = traces.slice(0, limit);
    showTable(
      'inspector',
      ['id', 'time', 'status', 'latency', 'upstream'],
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
        ['upstream', trace.upstream],
        ['client', trace.client],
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

  if (sub === 'clear') {
    const file = ctx.runtime.path.join(ctx.paths.data, 'inspector.jsonl');
    try {
      if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.writeText(file, '');
    } catch {}
    // Media captures belong to traces; wipe them too or disk grows forever.
    const mediaRoot = ctx.runtime.path.join(ctx.paths.data, 'inspector-media');
    try {
      if (ctx.runtime.fs.statKind(mediaRoot) === 'directory') {
        for (const entry of ctx.runtime.fs.listDir(mediaRoot)) {
          ctx.runtime.fs.deleteFile(ctx.runtime.path.join(mediaRoot, entry.name));
        }
      }
    } catch {}
    show(
      'inspector clear',
      [
        ['removed', String(traces.length)],
        ['media', 'cleared'],
      ],
      ctx.opts,
      { removed: traces.length },
    );
    return;
  }

  fail(`inspector ${sub}: unknown subcommand`, ctx.opts);
}
