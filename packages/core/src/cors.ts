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
