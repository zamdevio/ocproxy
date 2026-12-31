import type { AdapterContext } from './types';

export function baseUrl(ctx: AdapterContext, fallback?: string): string | null {
  // A format-specific base URL (set when a provider serves each wire on a
  // different endpoint) wins over the provider-wide base URL.
  const base = formatBaseUrl(ctx) ?? ctx.cfg.base_url ?? fallback;
  return base ? base.replace(/\/+$/, '') : null;
}

/** Per-wire override from `formats[].base_url`, matched on the context protocol. */
function formatBaseUrl(ctx: AdapterContext): string | null {
  const formats = ctx.cfg.formats;
  if (!formats || !ctx.protocol) return null;
  const entry = formats.find((f) => f.type === ctx.protocol);
  return entry?.base_url ?? null;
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
  else if (version) {
    // A versioned base already owns the prefix; drop a different client version
    // such as `/v1beta` on a `/v1` compatible root.
    const other = pathPart.match(/^\/v\d+(?:beta)?(?=\/|$|\?)/);
    if (other) pathPart = pathPart.slice(other[0].length) || '/';
  }
  return pathPart;
}

export function genericUrl(ctx: AdapterContext, fallback?: string): URL {
  const root = baseUrl(ctx, fallback);
  if (!root) throw new Error('upstream has no base URL');
  return joinUrl(root, genericPath(ctx));
}

export function modelsAt(ctx: AdapterContext, root?: string): string | null {
  if (ctx.cfg.catalog_url) return ctx.cfg.catalog_url;
  const base = root ?? baseUrl(ctx);
  return base ? `${base}/models` : null;
}
