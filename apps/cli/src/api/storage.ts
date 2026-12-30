import { loadConfig } from '@ocproxy/core';
import { storageStatus, sweepStorageOrphans } from '../control/storage';
import type { CliContext } from '../types';
import { isLocalControl } from './local';
import { control, json } from './util';

/** `/api/storage` — disk byte counts and orphan media sweep. */
export async function handleStorageApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  if (url.pathname !== '/api/storage' && url.pathname !== '/api/storage/sweep') return null;
  if (url.pathname === '/api/storage' && req.method === 'GET') {
    return control(() =>
      json(200, {
        ...storageStatus(ctx),
        inspector_enabled: loadConfig(ctx.configFile, ctx.runtime).storage?.inspector?.enabled === true,
      }),
    );
  }
  if (url.pathname === '/api/storage/sweep' && req.method === 'POST') {
    if (!isLocalControl(req)) return json(403, { error: 'storage sweep is local-only' });
    return control(() => json(200, { removed: sweepStorageOrphans(ctx) }));
  }
  return json(405, { error: 'method not allowed' });
}
