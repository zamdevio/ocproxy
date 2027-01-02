import { loadConfig } from '@ocproxy/core';
import {
  clearStorage,
  storageRetention,
  storageStatus,
  sweepStorageOrphans,
  sweepStorageOrphansPreview,
} from '../control/storage';
import type { CliContext } from '../types';
import { requireCapability } from './access';
import { control, json } from './util';

/** `/api/storage` — disk byte counts and orphan media sweep. */
export async function handleStorageApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  if (
    url.pathname !== '/api/storage' &&
    url.pathname !== '/api/storage/sweep' &&
    url.pathname !== '/api/storage/clear'
  ) {
    return null;
  }
  if (url.pathname === '/api/storage' && req.method === 'GET') {
    const cfg = loadConfig(ctx.configFile, ctx.runtime);
    const denied = requireCapability(req, cfg, 'view');
    if (denied) return denied;
    const traceCap = cfg.storage?.inspector?.trace_cap;
    return control(() =>
      json(200, {
        ...storageStatus(ctx),
        inspector_enabled: cfg.storage?.inspector?.enabled === true,
        inspector_trace_cap: traceCap === null ? null : (traceCap ?? 200),
        retention: storageRetention(ctx),
        orphan_media: sweepStorageOrphansPreview(ctx),
      }),
    );
  }
  if (url.pathname === '/api/storage/sweep' && req.method === 'POST') {
    const denied = requireCapability(req, loadConfig(ctx.configFile, ctx.runtime), 'manage-data');
    if (denied) return denied;
    return control(() => json(200, { removed: sweepStorageOrphans(ctx) }));
  }
  if (url.pathname === '/api/storage/clear' && req.method === 'POST') {
    const denied = requireCapability(req, loadConfig(ctx.configFile, ctx.runtime), 'manage-data');
    if (denied) return denied;
    return control(async () => {
      const body = (await req.json()) as { store?: unknown; older_than?: unknown; all?: unknown };
      return json(200, clearStorage(ctx, { store: body.store, olderThan: body.older_than, all: body.all === true }));
    });
  }
  return json(405, { error: 'method not allowed' });
}
