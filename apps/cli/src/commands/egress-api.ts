import { addEgress, listEgress, probeEgress, removeEgress, replaceEgress, resetEgress } from '../egress-control';
import type { CliContext } from '../types';
import { control, json, readBody } from './api-util';

const view = (egress: string[]) => ({ ok: true, egress, mode: egress.length ? 'allowlist' : 'direct' });

/**
 * `/api/egress*`: the dashboard side of `ocproxy egress`, through
 * `egress-control.ts`. Returns null for paths it does not own.
 */
export async function handleEgressApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path !== '/api/egress' && path !== '/api/egress/probe') return null;

  if (path === '/api/egress/probe' && req.method === 'POST') {
    const raw = await readBody(req);
    return control(async () =>
      json(200, { ...view(listEgress(ctx)), probes: await probeEgress(ctx, String(raw.url ?? '')) }),
    );
  }
  if (req.method === 'GET')
    return json(200, { egress: listEgress(ctx), mode: listEgress(ctx).length ? 'allowlist' : 'direct' });
  if (req.method === 'POST') {
    const raw = await readBody(req);
    return control(() => {
      if (raw.reset) return json(200, view(resetEgress(ctx, 'dashboard')));
      if (raw.replace && typeof raw.replace === 'object') {
        const { from, to } = raw.replace as Record<string, unknown>;
        return json(200, view(replaceEgress(ctx, from, to, 'dashboard')));
      }
      return json(200, view(addEgress(ctx, raw.url, 'dashboard')));
    });
  }
  if (req.method === 'DELETE')
    return control(() => json(200, view(removeEgress(ctx, url.searchParams.get('url'), 'dashboard'))));
  return json(405, { error: 'method not allowed' });
}
