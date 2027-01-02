import { ControlError } from '../control';
import {
  DEFAULT_GRACE_HOURS,
  PLAYGROUND_TOKEN_NAME,
  type TokenPatch,
  type TokenView,
  addToken,
  getToken,
  listTokens,
  preparePlaygroundToken,
  readAudit,
  removeToken,
  renameToken,
  rotateClientToken,
  updateToken,
} from '../control/token';
import type { CliContext } from '../types';
import { control, json, nullableNumber, readBody } from './util';

function list(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.map(String);
  if (typeof value === 'string') return value.split(',');
  return undefined;
}

function patchFrom(raw: Record<string, unknown>): TokenPatch {
  const patch: TokenPatch = {};
  const upstreams = list(raw.upstreams);
  if (upstreams) patch.upstreams = upstreams;
  const expires = raw.expires ?? raw.expires_at;
  if (typeof expires === 'string') patch.expires = expires;
  if (typeof raw.protocol === 'string') patch.protocol = raw.protocol;
  if (raw.rpm !== undefined) patch.rpm = nullableNumber(raw.rpm);
  const allow = list(raw.allowed_models);
  if (allow) patch.allowed_models = allow;
  const deny = list(raw.denied_models);
  if (deny) patch.denied_models = deny;
  if (raw.max_body_bytes !== undefined) patch.max_body_bytes = nullableNumber(raw.max_body_bytes);
  if (raw.tools_mode !== undefined) patch.tools_mode = raw.tools_mode === '' ? null : (raw.tools_mode as string | null);
  return patch;
}

/** The pre-rename policy response shape, kept for `/api/policies/tokens/:name`. */
function policyShape(view: TokenView) {
  return {
    name: view.name,
    rpm: view.rpm,
    allowed_models: view.allowed_models,
    denied_models: view.denied_models,
    max_body_bytes: view.max_body_bytes,
    tools_mode: view.tools_mode,
    expires_at: view.expires_at,
    upstreams: view.upstreams,
  };
}

/**
 * `/api/tokens*`, `/api/policies/tokens/:name`, and `/api/audit`: the dashboard
 * side of `ocproxy token` / `policy token`, through `../control/token.ts`.
 * Returns null for paths it does not own.
 */
export async function handleTokensApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/audit' && req.method === 'GET') {
    const name = url.searchParams.get('name') || undefined;
    const lines = Number(url.searchParams.get('lines') ?? 50) || 50;
    return json(200, { audit: readAudit(ctx, name, Math.min(lines, 500)) });
  }

  const policy = path.match(/^\/api\/policies\/tokens\/([^/]+)$/);
  if (policy) {
    if (req.method !== 'PATCH') return json(405, { error: 'method not allowed' });
    const name = decodeURIComponent(policy[1] as string);
    const patch = patchFrom(await readBody(req));
    return control(() =>
      json(200, { ok: true, client: policyShape(updateToken(ctx, name, patch, 'dashboard').after) }),
    );
  }

  if (path === '/api/playground/token') {
    if (req.method !== 'POST') return json(405, { error: 'method not allowed' });
    return control(() => json(200, preparePlaygroundToken(ctx)));
  }

  if (path === '/api/tokens') {
    if (req.method === 'GET') {
      // Mesh worker tokens are managed on the Nodes page; the tokens table
      // pages over the rest and reports how many node tokens were left out.
      const every = listTokens(ctx);
      const nodeLinkCount = every.filter((view) => view.node_link).length;
      const all = every.filter((view) => !view.node_link);
      // Slice 0 of console-tables: optional limit/offset with a total so the
      // pager fetches batches instead of every token.
      const rawLimit = url.searchParams.get('limit');
      const rawOffset = url.searchParams.get('offset');
      const limit = rawLimit === null ? null : Math.min(500, Math.max(1, Number(rawLimit) || 25));
      const offset = rawOffset === null ? 0 : Math.max(0, Number(rawOffset) || 0);
      const tokens = limit === null ? all : all.slice(offset, offset + limit);
      return json(200, {
        tokens,
        total: all.length,
        node_link_total: nodeLinkCount,
        offset,
        limit: limit ?? all.length,
        clients: tokens.map((view) => ({ name: view.name, token_prefix: view.prefix })),
      });
    }
    if (req.method === 'POST') {
      const raw = await readBody(req);
      const patch = patchFrom(raw);
      return control(() => {
        const added = addToken(ctx, String(raw.name ?? ''), patch, 'dashboard');
        return json(200, {
          name: added.view.name,
          token: added.token,
          expires: added.view.expires_at,
          upstreams: added.view.upstreams,
          upstreams_defaulted: added.upstreams_defaulted,
          view: added.view,
        });
      });
    }
    return json(405, { error: 'method not allowed' });
  }

  const item = path.match(/^\/api\/tokens\/([^/]+)(?:\/(rotate|rename))?$/);
  if (!item) return null;
  const name = decodeURIComponent(item[1] as string);
  if (name === PLAYGROUND_TOKEN_NAME) return json(404, { error: `token '${name}' not found` });
  const action = item[2];

  if (action === 'rotate' && req.method === 'POST') {
    const raw = await readBody(req);
    const grace = Number(raw.grace_hours ?? DEFAULT_GRACE_HOURS);
    return control(() => json(200, rotateClientToken(ctx, name, grace, 'dashboard')));
  }
  if (action === 'rename' && req.method === 'POST') {
    const raw = await readBody(req);
    return control(() => json(200, { ok: true, token: renameToken(ctx, name, String(raw.to ?? ''), 'dashboard') }));
  }
  if (action) return json(405, { error: 'method not allowed' });

  if (req.method === 'GET') return control(() => json(200, getToken(ctx, name)));
  if (req.method === 'PATCH') {
    const patch = patchFrom(await readBody(req));
    return control(() => json(200, { ok: true, token: updateToken(ctx, name, patch, 'dashboard').after }));
  }
  if (req.method === 'DELETE') {
    return control(() => {
      try {
        return json(200, { ok: true, ...removeToken(ctx, name, 'dashboard') });
      } catch (e) {
        if (e instanceof ControlError && e.message.endsWith('not found')) return json(200, { ok: true, missing: true });
        throw e;
      }
    });
  }
  return json(405, { error: 'method not allowed' });
}
