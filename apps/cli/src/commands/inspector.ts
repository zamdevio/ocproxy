import { readTraces } from '@ocproxy/proxy';
import { fail, ok, print } from '../output';
import { kv } from '../style';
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
    if (recent.length === 0) {
      fail('no inspector traces yet; route a completion through the proxy first', ctx.opts);
      return;
    }
    if (ctx.opts.json) {
      print(recent, ctx.opts);
      return;
    }
    for (const t of recent) {
      const status = t.status === 200 ? String(t.status) : `${t.status}`;
      print(
        kv([
          ['id', t.id],
          ['when', t.timestamp],
          ['client', t.client],
          ['model', `${t.model} → ${t.upstream}`],
          ['status', `${status} in ${t.latency_ms}ms`],
        ]),
      );
      print('');
    }
    return;
  }

  if (sub === 'show') {
    const id = args[1];
    if (!id) fail('usage: ocproxy inspector show <id>', ctx.opts);
    const trace = traces.find((t) => t.id === id);
    if (!trace) fail(`no trace ${id}`, ctx.opts);
    print(trace, ctx.opts);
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
    ok('inspector traces and media captures cleared');
    return;
  }

  fail(`inspector ${sub}: unknown subcommand`, ctx.opts);
}
