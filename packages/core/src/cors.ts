const ALLOW_HEADERS =
  'Authorization, Content-Type, X-API-Key, X-Goog-Api-Key, X-Requested-With, Accept, Origin, Anthropic-Version, Anthropic-Beta';
const EXPOSE_HEADERS = 'retry-after, Retry-After, x-ocproxy-reason';

/** Origins from config plus `OC_PROXY_CORS_ORIGINS`. Empty means any origin. */
export function collectCorsOrigins(
  cfg: { cors_origins?: unknown; cors?: { allowed_origins?: unknown } } | null | undefined,
  envValue?: string | null,
): string[] {
  const out: string[] = [];
  if (Array.isArray(cfg?.cors_origins)) {
    for (const item of cfg.cors_origins) if (typeof item === 'string') out.push(item);
  }
  const nested = cfg?.cors?.allowed_origins;
  if (Array.isArray(nested)) {
    for (const item of nested) if (typeof item === 'string') out.push(item);
  }
  if (envValue) {
    for (const part of String(envValue).split(',')) {
      const value = part.trim();
      if (value) out.push(value);
    }
  }
  return out;
}

/** CORS headers for the data plane, `/health`, and `/api/node-info`. */
export function dataPlaneCorsHeaders(req: Request, allowed: string[]): Record<string, string> {
  const origin = req.headers.get('origin');
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Max-Age': '86400',
    'Access-Control-Expose-Headers': EXPOSE_HEADERS,
  };
  let allowOrigin = '';
  if (allowed.length === 0) {
    allowOrigin = origin ?? '*';
  } else if (origin && allowed.some((item) => item === '*' || item === origin)) {
    allowOrigin = origin;
  } else if (allowed.includes('*')) {
    allowOrigin = '*';
  }
  if (allowOrigin) headers['Access-Control-Allow-Origin'] = allowOrigin;
  if (allowOrigin && allowOrigin !== '*') headers.Vary = 'Origin';
  return headers;
}

/** Normalize one CORS origin. `*` is accepted. Throws when the value is not an origin. */
export function normalizeCorsOrigin(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) throw new Error('origin is required');
  if (trimmed === '*') return '*';
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error(`origin must be a full http(s) origin: ${value}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`origin must use http or https: ${value}`);
  }
  if ((url.pathname && url.pathname !== '/') || url.search || url.hash) {
    throw new Error(`origin must not include a path, query, or hash: ${value}`);
  }
  return url.origin;
}
