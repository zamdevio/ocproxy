import { UPSTREAM_TYPES, type UpstreamFlags, presetSummaries } from '@ocproxy/core';
import { ControlError } from '../control';
import { parseFormat, probeUpstreamFormat } from '../control/translation';
import type { CliContext } from '../types';
import {
  type UpstreamInfo,
  addUpstream,
  clearDefaultUpstream,
  getUpstream,
  listUpstreams,
  removeUpstream,
  setDefaultUpstream,
  setUpstreamEnabled,
  testUpstream,
  updateUpstream,
  upstreamType,
} from '../upstream/control';
import { control, json, nullableNumber, readBody } from './util';

/** Write-only secrets: a non-empty string replaces, null clears, blank keeps. */
function secret(value: unknown): string | null | undefined {
  if (value === null) return null;
  return typeof value === 'string' && value !== '' ? value : undefined;
}

function flagsFrom(raw: Record<string, unknown>): UpstreamFlags {
  const flags: UpstreamFlags = {};
  if (raw.id !== undefined) flags.id = String(raw.id);
  if (typeof raw.type === 'string') flags.type = upstreamType(raw.type);
  if (raw.base_url !== undefined)
    flags.baseUrl = typeof raw.base_url === 'string' && raw.base_url ? raw.base_url : null;
  flags.apiKey = secret(raw.api_key);
  flags.session = secret(raw.session);
  if (typeof raw.requires_session === 'boolean') flags.requiresSession = raw.requires_session;
  flags.contextWindow = nullableNumber(raw.context_window);
  flags.requestsPerMinute = nullableNumber(raw.rpm);
  flags.concurrency = nullableNumber(raw.concurrency);
  if (typeof raw.default_model === 'string' || raw.default_model === null) {
    flags.defaultModel = raw.default_model === null ? null : String(raw.default_model);
  }
  if (typeof raw.catalog_url === 'string' || raw.catalog_url === null) {
    flags.catalogUrl = raw.catalog_url === null ? null : String(raw.catalog_url);
  }
  if (raw.formats === null) flags.formats = null;
  else if (Array.isArray(raw.formats)) {
    flags.formats = raw.formats.map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      const probe = ['untested', 'passed', 'failed'].includes(String(row.probe))
        ? (row.probe as 'untested' | 'passed' | 'failed')
        : 'untested';
      const format: {
        type: ReturnType<typeof parseFormat>;
        probe: 'untested' | 'passed' | 'failed';
        base_url?: string | null;
      } = { type: parseFormat(String(row.type)), probe };
      if ('base_url' in row) {
        format.base_url = row.base_url === null || row.base_url === '' ? null : String(row.base_url);
      }
      return format;
    });
  }
  if (raw.headers === null) flags.headers = null;
  else if (raw.headers && typeof raw.headers === 'object' && !Array.isArray(raw.headers)) {
    flags.headers = Object.fromEntries(Object.entries(raw.headers).map(([name, value]) => [name, String(value)]));
  }
  return flags;
}

function hasChanges(flags: UpstreamFlags): boolean {
  return Object.values(flags).some((value) => value !== undefined);
}

/** The pre-slice-3 policy response shape, kept for `/api/policies/upstreams/:name`. */
function policyShape(info: UpstreamInfo) {
  return {
    name: info.name,
    id: info.id,
    type: info.type,
    base_url: info.base_url,
    rpm: info.rpm,
    concurrency: info.concurrency,
    enabled: info.enabled,
    builtin: info.builtin,
  };
}

/** Older list consumers read `cfg.type`, `cfg.base_url`, `cfg.enabled`, and the policy fields. */
function withCfg(info: UpstreamInfo) {
  return {
    ...info,
    cfg: {
      type: info.type,
      base_url: info.base_url ?? undefined,
      enabled: info.enabled,
      context_window: info.context_window ?? undefined,
      rate_limit: info.rpm ? { requests_per_minute: info.rpm } : undefined,
      formats: info.formats,
      default_model: info.default_model ?? undefined,
      concurrency: info.concurrency ?? undefined,
      headers: info.headers,
    },
  };
}

/** Applies a patch body: field changes through the accessor, then `enabled`. */
function patch(ctx: CliContext, name: string, raw: Record<string, unknown>): UpstreamInfo {
  const flags = flagsFrom(raw);
  const enabled = typeof raw.enabled === 'boolean' ? raw.enabled : undefined;
  if (!hasChanges(flags) && enabled === undefined) throw new ControlError('nothing to update');
  getUpstream(ctx, name);
  if (hasChanges(flags)) updateUpstream(ctx, name, flags, 'dashboard');
  if (enabled !== undefined && enabled !== getUpstream(ctx, name).enabled) {
    setUpstreamEnabled(ctx, name, enabled, 'dashboard');
  }
  return getUpstream(ctx, name);
}

/** Map `/api/providers*` onto the handler paths, which still use the stored key. */
function providerApiPath(path: string): string {
  if (path === '/api/providers' || path.startsWith('/api/providers/')) {
    return `/api/upstreams${path.slice('/api/providers'.length)}`;
  }
  if (path.startsWith('/api/policies/providers/')) {
    return `/api/policies/upstreams/${path.slice('/api/policies/providers/'.length)}`;
  }
  return path;
}

/**
 * `/api/providers*` and `/api/policies/providers/:name`: the dashboard side of
 * `ocproxy provider` / `policy provider`, through `upstream/control.ts`.
 * Older `/api/upstreams*` paths still work. Returns null for paths it does not own.
 */
export async function handleUpstreamsApi(ctx: CliContext, req: Request, url: URL): Promise<Response | null> {
  const path = providerApiPath(url.pathname);

  const policy = path.match(/^\/api\/policies\/upstreams\/([^/]+)$/);
  if (policy) {
    if (req.method !== 'PATCH') return json(405, { error: 'method not allowed' });
    const name = decodeURIComponent(policy[1] as string);
    const raw = await readBody(req);
    const limits = { rpm: raw.rpm, concurrency: raw.concurrency, enabled: raw.enabled };
    return control(() => json(200, { ok: true, upstream: policyShape(patch(ctx, name, limits)) }));
  }

  if (path === '/api/upstreams') {
    if (req.method === 'GET')
      return json(200, {
        types: UPSTREAM_TYPES,
        presets: presetSummaries(),
        upstreams: listUpstreams(ctx).map(withCfg),
      });
    if (req.method === 'POST') {
      const raw = await readBody(req);
      return control(() => {
        if (typeof raw.type !== 'string' || !raw.type) throw new ControlError('name and type are required');
        const info = addUpstream(ctx, String(raw.name ?? ''), flagsFrom(raw), 'dashboard');
        return json(200, { ok: true, upstream: info });
      });
    }
    return json(405, { error: 'method not allowed' });
  }

  const item = path.match(/^\/api\/upstreams\/([^/]+)(?:\/(default|test|probe))?$/);
  if (!item) return null;
  const name = decodeURIComponent(item[1] as string);
  const action = item[2];

  if (action === 'default') {
    if (req.method === 'POST') {
      return control(() => json(200, { ok: true, previous: setDefaultUpstream(ctx, name, 'dashboard') }));
    }
    if (req.method === 'DELETE') {
      return control(() => {
        if (!getUpstream(ctx, name).default) throw new ControlError(`'${name}' is not the default provider`);
        return json(200, { ok: true, previous: clearDefaultUpstream(ctx, 'dashboard') });
      });
    }
    return json(405, { error: 'method not allowed' });
  }
  if (action === 'test') {
    if (req.method !== 'POST') return json(405, { error: 'method not allowed' });
    return control(async () => json(200, await testUpstream(ctx, name)));
  }
  if (action === 'probe') {
    if (req.method !== 'POST') return json(405, { error: 'method not allowed' });
    const raw = await readBody(req);
    return control(async () =>
      json(
        200,
        await probeUpstreamFormat(
          ctx,
          name,
          String(raw.format ?? ''),
          raw.model === undefined ? undefined : String(raw.model),
        ),
      ),
    );
  }

  if (req.method === 'GET') return control(() => json(200, getUpstream(ctx, name)));
  if (req.method === 'PATCH') {
    const raw = await readBody(req);
    return control(() => json(200, { ok: true, upstream: patch(ctx, name, raw) }));
  }
  if (req.method === 'DELETE') {
    return control(() => {
      removeUpstream(ctx, name, 'dashboard');
      return json(200, { ok: true });
    });
  }
  return json(405, { error: 'method not allowed' });
}
