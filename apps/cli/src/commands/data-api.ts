import { type Config, createConfigStore, redactConfig } from '@ocproxy/core';
import { type TraceRecord, readMedia, readTraces } from '@ocproxy/proxy';
import { importConfig } from '../config-import';
import { ControlError } from '../control';
import { getFailover, setFailover } from '../failover-control';
import { clearTraces, replayTrace } from '../inspector-replay';
import { type ServiceName, logFile } from '../services';
import type { CliContext } from '../types';
import { control, json, readBody } from './api-util';
import { isLocalControl } from './local-control';

/**
 * `/api/service`, `/api/failover`, `/api/inspector*`, `/api/logs`, and
 * `/api/export|import`. Shared with the CLI service/inspector/log/config
 * commands where a control function exists; file-backed data operations live
 * here so `ui-api.ts` does not carry them inline.
 */

const LOG_NAMES: ServiceName[] = ['proxy', 'cloudflared'];

export interface DataApiHooks {
  reloadError?: string | null;
  lastGood?: Config | null;
  runService(action: string): Promise<unknown>;
}

function readFailover(ctx: CliContext): { enabled: boolean; max_retries: number } {
  return getFailover(ctx);
}

function clearLogs(ctx: CliContext, name: unknown): string[] {
  const target = name === undefined || name === 'all' ? LOG_NAMES : [String(name) as ServiceName];
  for (const entry of target) {
    if (!LOG_NAMES.includes(entry)) throw new ControlError(`unknown log '${entry}'`);
  }
  for (const entry of target) {
    const file = logFile(ctx, entry);
    if (ctx.runtime.fs.statKind(file) === 'file') ctx.runtime.fs.deleteFile(file);
  }
  return target;
}

export async function handleDataApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: DataApiHooks,
): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/service' && req.method === 'POST') {
    const body = await readBody(req);
    if (body.name !== 'proxy') return json(400, { error: 'name must be proxy' });
    if (body.action !== 'start' && body.action !== 'stop' && body.action !== 'restart') {
      return json(400, { error: 'action must be start, stop, or restart' });
    }
    return json(200, await hooks.runService(body.action));
  }

  if (path === '/api/failover') {
    if (req.method === 'GET') return json(200, readFailover(ctx));
    if (req.method === 'POST') {
      const body = await readBody(req);
      return control(() =>
        json(200, {
          ok: true,
          failover: setFailover(ctx, {
            enabled: typeof body.enabled === 'boolean' ? body.enabled : undefined,
            max_retries: body.max_retries !== undefined ? Number(body.max_retries) : undefined,
          }),
        }),
      );
    }
    return json(405, { error: 'method not allowed' });
  }

  const media = path.match(/^\/api\/inspector\/media\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/);
  if (media && req.method === 'GET') {
    const traceId = media[1] as string;
    const fileName = media[2] as string;
    const trace: TraceRecord | undefined = readTraces(ctx.runtime, 400).find((t) => t.id === traceId);
    const capture = readMedia(ctx.runtime, traceId, fileName);
    if (!trace || !capture) return json(404, { error: 'media capture not found' });
    const mime = trace.media?.find((m) => m.name === fileName)?.mime ?? 'application/octet-stream';
    return new Response(new Uint8Array(capture.bytes), {
      headers: { 'content-type': mime, 'content-length': String(capture.bytes.length) },
    });
  }

  if (path === '/api/inspector/replay' && req.method === 'POST') {
    if (!isLocalControl(req))
      return json(403, { error: 'inspector replay uses upstream credentials and is local-only' });
    const body = await readBody(req);
    return control(async () => json(200, await replayTrace(ctx, String(body.id ?? ''))));
  }

  if (path === '/api/inspector') {
    if (req.method === 'GET') {
      const limit = Number(url.searchParams.get('limit') ?? 200) || 200;
      return json(200, { traces: readTraces(ctx.runtime, limit).reverse() });
    }
    if (req.method === 'DELETE' || (req.method === 'POST' && (await readBody(req)).action === 'clear')) {
      return control(() => json(200, { ok: true, removed: clearTraces(ctx), media: 'cleared' }));
    }
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/logs' && req.method === 'DELETE') {
    const name = url.searchParams.get('name') ?? undefined;
    return control(() => json(200, { ok: true, cleared: clearLogs(ctx, name) }));
  }

  if (path === '/api/export' && req.method === 'GET') {
    if (!isLocalControl(req)) return json(403, { error: 'config export is local-only' });
    try {
      return json(200, redactConfig(createConfigStore(ctx.configFile, ctx.runtime).read()));
    } catch (e) {
      return json(500, { error: String((e as Error).message) });
    }
  }

  if (path === '/api/import' && req.method === 'POST') {
    if (!isLocalControl(req)) return json(403, { error: 'config import is local-only' });
    const body = await readBody(req);
    if (!body.config || typeof body.config !== 'object') return json(400, { error: 'config required' });
    return control(() =>
      json(200, {
        ok: true,
        dry_run: body.dry_run === true,
        ...importConfig(ctx, body.config, { merge: body.replace !== true, dryRun: body.dry_run === true }),
      }),
    );
  }

  if (path === '/api/config' && req.method === 'GET') {
    if (!isLocalControl(req)) return json(403, { error: 'raw config is local-only' });
    try {
      const body = redactConfig(createConfigStore(ctx.configFile, ctx.runtime).read()) as Record<string, unknown>;
      if (hooks.reloadError) body._reload_error = hooks.reloadError;
      return json(200, body);
    } catch (e) {
      if (hooks.lastGood) {
        const body = redactConfig(hooks.lastGood) as Record<string, unknown>;
        body._reload_error = String((e as Error).message);
        return json(200, body);
      }
      return json(500, { error: String((e as Error).message) });
    }
  }

  return null;
}
