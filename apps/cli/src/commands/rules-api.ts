import { ControlError } from '../control';
import { type RulePatch, addRule, listRules, moveRule, removeRule, updateRule } from '../rules-control';
import type { CliContext } from '../types';
import { control, json, nullableNumber, readBody } from './api-util';

function text(value: unknown): string | null | undefined {
  if (value === undefined) return undefined;
  return typeof value === 'string' ? value : null;
}

/**
 * Accepts the flat shape (`token`, `model`, `rpm`, `max_output_tokens`) and the
 * config shape the pre-slice-4 dashboard sent (`match.client`, `limit.rpm`).
 */
function patchFrom(raw: Record<string, unknown>): RulePatch {
  const match = (raw.match ?? {}) as Record<string, unknown>;
  const limit = (raw.limit ?? {}) as Record<string, unknown>;
  const patch: RulePatch = {};
  if (typeof raw.id === 'string') patch.id = raw.id;
  if (raw.action !== undefined) patch.action = String(raw.action);
  const token = raw.token !== undefined ? raw.token : match.client;
  if (token !== undefined) patch.token = text(token);
  const model = raw.model !== undefined ? raw.model : match.model;
  if (model !== undefined) patch.model = text(model);
  const rpm = nullableNumber(raw.rpm !== undefined ? raw.rpm : limit.rpm);
  if (rpm !== undefined) patch.rpm = rpm;
  const max = nullableNumber(raw.max_output_tokens !== undefined ? raw.max_output_tokens : limit.max_output_tokens);
  if (max !== undefined) patch.max_output_tokens = max;
  return patch;
}

function removed(ctx: CliContext, id: string): Promise<Response> {
  return control(() => {
    try {
      return json(200, { ok: true, ...removeRule(ctx, id, 'dashboard') });
    } catch (e) {
      if (e instanceof ControlError && e.message.endsWith('not found')) return json(200, { ok: true, missing: true });
      throw e;
    }
  });
}

/**
 * `/api/rules*`, plus the older `POST /api/policies` and `DELETE /api/policies/:id`:
 * the dashboard side of `ocproxy policy rule`, through `rules-control.ts`.
 * Returns null for paths it does not own.
 */
export async function handleRulesApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/policies' && req.method === 'POST') {
    const patch = patchFrom(await readBody(req));
    return control(() => json(200, { ok: true, ...addRule(ctx, patch, 'dashboard') }));
  }
  const legacy = path.match(/^\/api\/policies\/([^/]+)$/);
  if (legacy && req.method === 'DELETE') return removed(ctx, decodeURIComponent(legacy[1] as string));

  if (path === '/api/rules') {
    if (req.method === 'GET') return json(200, { rules: listRules(ctx) });
    if (req.method === 'POST') {
      const patch = patchFrom(await readBody(req));
      return control(() => json(200, { ok: true, ...addRule(ctx, patch, 'dashboard') }));
    }
    return json(405, { error: 'method not allowed' });
  }

  const item = path.match(/^\/api\/rules\/([^/]+)(?:\/(move))?$/);
  if (!item) return null;
  const id = decodeURIComponent(item[1] as string);

  if (item[2] === 'move') {
    if (req.method !== 'POST') return json(405, { error: 'method not allowed' });
    const raw = await readBody(req);
    return control(() => json(200, { ok: true, id, ...moveRule(ctx, id, Number(raw.to), 'dashboard') }));
  }
  if (req.method === 'PATCH') {
    const patch = patchFrom(await readBody(req));
    return control(() => {
      const { before, after } = updateRule(ctx, id, patch, 'dashboard');
      return json(200, { ok: true, rule: after, before });
    });
  }
  if (req.method === 'DELETE') return removed(ctx, id);
  return json(405, { error: 'method not allowed' });
}
