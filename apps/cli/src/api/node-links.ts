import { loadConfig } from '@ocproxy/core';
import { listNodeTokenClients, mintNodeToken, revokeNodeTokenClient, updateNodeTokenClient } from '../nodes/rotate';
import type { CliContext } from '../types';
import { advertisedWorkerUrl } from './hooks';
import { json, readBody } from './util';

/** `/api/node-links*` handlers, sharing node-token control with `nodes rotate`. */
export async function handleNodeLinksApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;
  if (path === '/api/node-links' && req.method === 'GET') {
    return json(200, { links: listNodeTokenClients(ctx) });
  }

  const configuredPort = () => {
    try {
      return loadConfig(ctx.configFile, ctx.runtime).port;
    } catch {
      return 7410;
    }
  };
  const modelList = (value: unknown): string[] | undefined =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : undefined;
  const nodeLinkBody = async (req: Request) => {
    const body = await readBody(req);
    return {
      name: typeof body.name === 'string' ? body.name.trim() || undefined : undefined,
      url: advertisedWorkerUrl(ctx, req, typeof body.url === 'string' ? body.url : undefined, configuredPort()),
      upstreams: Array.isArray(body.upstreams)
        ? body.upstreams.filter((u): u is string => typeof u === 'string')
        : undefined,
      allowed_models: modelList(body.allowed_models),
      denied_models: modelList(body.denied_models),
      label: typeof body.label === 'string' ? body.label : undefined,
      expires: typeof body.expires === 'string' ? body.expires : undefined,
    };
  };

  if (path === '/api/node-links' && req.method === 'POST') {
    const input = await nodeLinkBody(req);
    try {
      const result = mintNodeToken(ctx, { ...input, actor: 'dashboard' });
      return json(200, {
        name: result.name,
        token: result.token,
        enrollment: result.enrollment,
        url: result.payload.url,
        prefix: result.prefix,
        issued_at: result.issued_at,
        expires_at: result.expires_at,
        host_id: result.host_id,
      });
    } catch (e) {
      const message = String((e as Error).message);
      return json(message.includes('already exists') ? 409 : 400, { error: message });
    }
  }

  const rotateMatch = path.match(/^\/api\/node-links\/([^/]+)\/rotate$/);
  if (rotateMatch && req.method === 'POST') {
    const from = decodeURIComponent(rotateMatch[1] as string);
    const input = await nodeLinkBody(req);
    try {
      const result = mintNodeToken(ctx, { ...input, from, actor: 'dashboard' });
      return json(200, {
        name: result.name,
        token: result.token,
        enrollment: result.enrollment,
        url: result.payload.url,
        prefix: result.prefix,
        issued_at: result.issued_at,
        expires_at: result.expires_at,
        host_id: result.host_id,
        from,
      });
    } catch (e) {
      const message = String((e as Error).message);
      return json(message.includes('not found') ? 404 : 400, { error: message });
    }
  }

  const itemMatch = path.match(/^\/api\/node-links\/([^/]+)$/);
  if (itemMatch && req.method === 'PATCH') {
    const name = decodeURIComponent(itemMatch[1] as string);
    const input = await nodeLinkBody(req);
    try {
      const link = updateNodeTokenClient(ctx, name, {
        upstreams: input.upstreams,
        allowed_models: input.allowed_models,
        denied_models: input.denied_models,
        expires: input.expires,
        actor: 'dashboard',
      });
      return json(200, { ok: true, link });
    } catch (e) {
      const message = String((e as Error).message);
      return json(message.includes('not found') ? 404 : 400, { error: message });
    }
  }
  if (itemMatch && req.method === 'DELETE') {
    const name = decodeURIComponent(itemMatch[1] as string);
    try {
      return json(200, revokeNodeTokenClient(ctx, name));
    } catch (e) {
      return json(400, { error: String((e as Error).message) });
    }
  }

  return null;
}
