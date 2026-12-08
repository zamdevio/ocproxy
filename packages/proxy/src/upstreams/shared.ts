import type { AdapterContext } from './types';

export function baseUrl(ctx: AdapterContext, fallback?: string): string | null {
  const base = ctx.cfg.base_url ?? fallback;
  return base ? base.replace(/\/+$/, '') : null;
}

export function joinUrl(root: string, pathPart: string): URL {
  return new URL(root + pathPart);
}

export function bearer(key: string | undefined): string {
  if (!key) return '';
  return key.startsWith('Bearer ') ? key : `Bearer ${key}`;
}

/** Strip the client protocol prefix and a duplicate /v1 when the base has one. */
export function genericPath(ctx: AdapterContext): string {
  let pathPart = ctx.incomingPath;
  const prefix = ({ openai: '/openai', anthropic: '/anthropic', google: '/google' } as Record<string, string>)[
    ctx.protocol
  ];
  if (prefix && pathPart.startsWith(`${prefix}/`)) pathPart = pathPart.slice(prefix.length);
  const root = baseUrl(ctx) ?? '';
  const version = root.match(/\/(v\d+(?:beta)?)$/)?.[1];
  if (version && pathPart.startsWith(`/${version}/`)) pathPart = pathPart.slice(version.length + 1);
  return pathPart;
}

export function genericUrl(ctx: AdapterContext, fallback?: string): URL {
  const root = baseUrl(ctx, fallback);
  if (!root) throw new Error('upstream has no base URL');
  return joinUrl(root, genericPath(ctx));
}

export function modelsAt(ctx: AdapterContext, root?: string): string | null {
  if (ctx.config.catalog_url) return ctx.config.catalog_url;
  const base = root ?? baseUrl(ctx);
  return base ? `${base}/models` : null;
}
