import { createConfigStore } from '@ocproxy/core';
import { type TraceRecord, getUpstreamAdapter, readTraces } from '@ocproxy/proxy';
import { ControlError } from '../control';
import type { CliContext } from '../types';

/** Replay a captured trace to its recorded upstream with the upstream's own auth. */
export async function replayTrace(
  ctx: CliContext,
  id: string,
): Promise<{ ok: boolean; id: string; status: number; ms: number; url: string; reply: string }> {
  const trace: TraceRecord | undefined = readTraces(ctx.runtime, 400).find((t) => t.id === id);
  if (!trace) throw new ControlError(`no trace ${id}`);
  if (!trace.request_body) throw new ControlError('trace has no captured request body');
  const config = createConfigStore(ctx.configFile, ctx.runtime).read();
  const cfg = config.upstreams[trace.upstream];
  if (!cfg) throw new ControlError(`upstream '${trace.upstream}' no longer configured`);
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(trace.request_body) as Record<string, unknown>;
  } catch {
    throw new ControlError('captured body is truncated or not valid JSON');
  }
  const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
  const adapterCtx = {
    cfg,
    config,
    protocol: 'openai',
    incomingPath: trace.path ?? '/chat/completions',
    now: ctx.runtime.system.now(),
  };
  let target: URL;
  try {
    target = adapter.buildUrl(adapterCtx);
  } catch (e) {
    throw new ControlError(String((e as Error).message));
  }
  const headers = new Headers({ 'content-type': 'application/json', accept: 'application/json' });
  adapter.applyAuth(adapterCtx, headers);
  for (const [key, value] of Object.entries(cfg.headers ?? {})) headers.set(key, value);
  if (!headers.has('user-agent')) headers.set('user-agent', 'ocproxy/1.0');
  const startedAt = ctx.runtime.system.now();
  try {
    const res = await ctx.runtime.network.fetch(target, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    return {
      ok: true,
      id: trace.id,
      status: res.status,
      ms: ctx.runtime.system.now() - startedAt,
      url: String(target),
      reply: text.slice(0, 4000),
    };
  } catch (e) {
    return {
      ok: false,
      id: trace.id,
      status: 0,
      ms: ctx.runtime.system.now() - startedAt,
      url: String(target),
      reply: String((e as Error).message),
    };
  }
}

/** Clear captured traces and their media blobs. Returns the number of traces removed. */
export function clearTraces(ctx: CliContext): number {
  const file = ctx.runtime.path.join(ctx.paths.data, 'inspector.jsonl');
  const count = readTraces(ctx.runtime, 400).length;
  try {
    if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.writeText(file, '');
  } catch {}
  const mediaRoot = ctx.runtime.path.join(ctx.paths.data, 'inspector-media');
  try {
    if (ctx.runtime.fs.statKind(mediaRoot) === 'directory') {
      for (const entry of ctx.runtime.fs.listDir(mediaRoot)) {
        ctx.runtime.fs.deleteFile(ctx.runtime.path.join(mediaRoot, entry.name));
      }
    }
  } catch {}
  return count;
}
