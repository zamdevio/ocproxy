import { type Config, createConfigStore, loadConfig, redactConfig } from '@ocproxy/core';
import { type TraceRecord, readMedia, readTraces } from '@ocproxy/proxy';
import { importConfig } from '../config/import';
import { getFailover, setFailover } from '../control/failover';
import { clearLogs } from '../control/logs';
import { clearTraces, replayTrace } from '../inspector/replay';
import type { CliContext } from '../types';
import { requireCapability } from './access';
import { isLocalControl } from './local';
import { control, json, readBody } from './util';

/**
 * `/api/service`, `/api/failover`, `/api/inspector*`, `/api/logs`, and
 * `/api/export|import`. Shared with the CLI service/inspector/log/config
 * commands where a control function exists; file-backed data operations live
 * here so the API dispatcher does not carry them inline.
 */

export interface DataApiHooks {
  reloadError?: string | null;
  lastGood?: Config | null;
  runService(action: string): Promise<unknown>;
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
    if (body.action !== 'stop' && body.action !== 'restart' && body.action !== 'rebind') {
      return json(400, { error: 'action must be stop, restart, or rebind' });
    }
    return json(200, await hooks.runService(body.action));
  }

  const media = path.match(/^\/api\/inspector\/media\/([A-Za-z0-9._-]+)\/([A-Za-z0-9._-]+)$/);
  if (media && req.method === 'GET') {
    const traceId = media[1] as string;
    const fileName = media[2] as string;
    const trace: TraceRecord | undefined = readTraces(ctx.runtime, 400, ctx.paths).find((t) => t.id === traceId);
    const capture = readMedia(ctx.runtime, traceId, fileName, ctx.paths);
    if (!trace || !capture) return json(404, { error: 'media capture not found' });
    const mime = trace.media?.find((m) => m.name === fileName)?.mime ?? 'application/octet-stream';
    const inline = /^(image\/(png|jpeg|gif|webp)|audio\/[a-z0-9.+-]+|video\/(mp4|webm|ogg))$/i.test(mime);
    return new Response(new Uint8Array(capture.bytes), {
      headers: {
        'content-type': mime,
        'content-length': String(capture.bytes.length),
        'content-security-policy': "sandbox; default-src 'none'",
        'x-content-type-options': 'nosniff',
        ...(inline ? {} : { 'content-disposition': `attachment; filename="${fileName}"` }),
      },
    });
  }

  if (path === '/api/inspector/replay' && req.method === 'POST') {
    if (!isLocalControl(req))
      return json(403, { error: 'inspector replay uses provider credentials and is local-only' });
    const body = await readBody(req);
    return control(async () => json(200, await replayTrace(ctx, String(body.id ?? ''))));
  }

  if (path === '/api/inspector') {
    const cfg = loadConfig(ctx.configFile, ctx.runtime);
    if (req.method === 'GET') {
      const denied = requireCapability(req, cfg, 'view');
      if (denied) return denied;
      const limitParam = url.searchParams.get('limit');
      const limit = limitParam ? Number(limitParam) || 200 : undefined;
      const enabled = cfg.storage?.inspector?.enabled === true;
      return json(200, { traces: readTraces(ctx.runtime, limit, ctx.paths).reverse(), enabled });
    }
    if (req.method === 'DELETE' || (req.method === 'POST' && (await readBody(req)).action === 'clear')) {
      const denied = requireCapability(req, cfg, 'manage-data');
      if (denied) return denied;
      return control(() => json(200, { ok: true, removed: clearTraces(ctx), media: 'cleared' }));
    }
    return json(405, { error: 'method not allowed' });
  }

  if (path === '/api/failover') {
    if (req.method === 'GET') return json(200, getFailover(ctx));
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
    return control(() => {
      const plan = importConfig(ctx, body.config, { merge: body.replace !== true, dryRun: body.dry_run === true });
      return json(200, {
        ok: true,
        dry_run: body.dry_run === true,
        merged: plan.merged,
        changed: plan.changed,
        kept: plan.kept,
        unknown: plan.unknown,
      });
    });
  }

  if (path === '/api/config') {
    if (req.method !== 'GET') return json(405, { error: 'method not allowed' });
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
