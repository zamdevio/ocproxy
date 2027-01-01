import { type Config, type FormatType, createConfigStore } from '@ocproxy/core';
import {
  type TraceRecord,
  clearInspectorRows,
  decodeRequest,
  encodeRequest,
  getUpstreamAdapter,
  normalizeChatRequest,
  readTraces,
  routeProtocol,
  routeUpstreamPath,
  selectFormat,
  translateResponse,
} from '@ocproxy/proxy';
import { ControlError } from '../control';
import type { CliContext } from '../types';

const FORMAT_TYPES: FormatType[] = ['openai', 'anthropic', 'gemini'];

function readContextTraces(ctx: CliContext, limit = 400): TraceRecord[] {
  return readTraces(ctx.runtime, limit, ctx.paths);
}

function asFormat(value: string | undefined): FormatType | null {
  return FORMAT_TYPES.includes(value as FormatType) ? (value as FormatType) : null;
}

function egressList(config: Config): string[] {
  return (config.egress ?? 'direct')
    .split(',')
    .map((value) => value.trim())
    .filter(Boolean);
}

function convertedPath(targetFormat: FormatType, model: string, stream: boolean): string {
  if (targetFormat === 'openai') return '/v1/chat/completions';
  if (targetFormat === 'anthropic') return '/v1/messages';
  return `/v1beta/models/${encodeURIComponent(model)}:${stream ? 'streamGenerateContent?alt=sse' : 'generateContent'}`;
}

/** Replay a captured trace to its recorded upstream with the upstream's own auth. */
export async function replayTrace(
  ctx: CliContext,
  id: string,
): Promise<{ ok: boolean; id: string; status: number; ms: number; url: string; reply: string }> {
  const trace: TraceRecord | undefined = readContextTraces(ctx).find((t) => t.id === id);
  if (!trace) throw new ControlError(`no trace ${id}`);
  if (!trace.request_body) throw new ControlError('trace has no captured request body');
  const config = createConfigStore(ctx.configFile, ctx.runtime).read();
  const cfg = config.upstreams[trace.upstream];
  if (!cfg) throw new ControlError(`provider '${trace.upstream}' no longer configured`);
  const route = routeProtocol(trace.path) ?? routeUpstreamPath(trace.path, config);
  if (!route) throw new ControlError(`trace path '${trace.path}' is not a replayable provider route`);
  const protocol = asFormat(trace.protocol) ?? route.protocol;
  let payload: Record<string, unknown>;
  try {
    payload = JSON.parse(trace.request_body) as Record<string, unknown>;
  } catch {
    if (/over \d+ KB so not replayable/.test(trace.request_body)) {
      throw new ControlError('captured body was too large to store whole, so it cannot be replayed');
    }
    throw new ControlError('captured body is truncated or not valid JSON');
  }

  const normalizedPayload = normalizeChatRequest(protocol, payload);
  if (normalizedPayload.changes.length > 0) payload = normalizedPayload.body;

  const formatSelection = selectFormat(protocol, cfg);
  if (formatSelection.kind === 'none') throw new ControlError(formatSelection.reason);
  const targetFormat: FormatType = formatSelection.kind === 'native' ? protocol : formatSelection.to;
  const stream = trace.streaming === true;
  let usedPath = route.rest;
  let body = payload;
  if (formatSelection.kind === 'convert') {
    const model = payload.model === undefined ? trace.model : String(payload.model);
    const targetModel = model.includes(':') ? model.split(':').slice(1).join(':') : model;
    const converted = encodeRequest(
      targetFormat,
      decodeRequest(protocol, payload, { stream, url: `http://127.0.0.1${trace.path}`, model: targetModel }),
    );
    const rewritten = converted.body as Record<string, unknown>;
    if (targetFormat !== 'gemini' && targetModel) rewritten.model = targetModel;
    else Reflect.deleteProperty(rewritten, 'model');
    const normalizedTarget = normalizeChatRequest(targetFormat, rewritten);
    body = normalizedTarget.changes.length > 0 ? normalizedTarget.body : rewritten;
    usedPath = convertedPath(targetFormat, targetModel || trace.model, stream);
  }

  const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible', targetFormat, stream);
  const adapterCtx = {
    cfg,
    config,
    protocol: targetFormat,
    incomingPath: usedPath,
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
  const init: RequestInit = {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(60_000),
  };
  let lastError = 'replay failed';
  for (const egress of egressList(config)) {
    try {
      const res =
        egress !== 'direct' && ctx.runtime.network.fetchViaProxy
          ? await ctx.runtime.network.fetchViaProxy(target, init, egress)
          : await ctx.runtime.network.fetch(target, init);
      const text = await res.text();
      const reply =
        formatSelection.kind === 'convert'
          ? translateResponse(targetFormat, protocol, text, res.headers.get('content-type') ?? '', {
              stream: false,
              inputTokens: 0,
              includeUsage: true,
            }).body
          : text;
      return {
        ok: true,
        id: trace.id,
        status: res.status,
        ms: ctx.runtime.system.now() - startedAt,
        url: String(target),
        reply: reply.slice(0, 4000),
      };
    } catch (e) {
      lastError = String((e as Error).message);
    }
  }
  return {
    ok: false,
    id: trace.id,
    status: 0,
    ms: ctx.runtime.system.now() - startedAt,
    url: String(target),
    reply: lastError,
  };
}

/** Clear captured traces and their media blobs. Returns the number of traces removed. */
export function clearTraces(ctx: CliContext): number {
  const file = ctx.runtime.path.join(ctx.paths.data, 'inspector.jsonl');
  const count = readContextTraces(ctx).length;
  try {
    if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.writeText(file, '');
  } catch {}
  try {
    clearInspectorRows(ctx.runtime, ctx.paths);
  } catch {}
  const mediaRoot = ctx.runtime.path.join(ctx.paths.data, 'inspector-media');
  try {
    if (ctx.runtime.fs.statKind(mediaRoot) === 'directory') ctx.runtime.fs.removeDir(mediaRoot);
  } catch {}
  return count;
}
