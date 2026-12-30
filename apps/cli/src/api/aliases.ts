/** Older dashboard API paths, kept for one release after each rename. */
const LEGACY_PREFIXES: ReadonlyArray<readonly [string, string]> = [
  ['/api/policies/clients', '/api/policies/tokens'],
  ['/api/clients', '/api/tokens'],
  ['/api/policies/upstreams', '/api/policies/providers'],
  ['/api/upstreams', '/api/providers'],
];

/** Maps a legacy path onto its current name; other paths pass through unchanged. */
export function canonicalApiUrl(url: URL): URL {
  for (const [legacy, current] of LEGACY_PREFIXES) {
    if (url.pathname === legacy || url.pathname.startsWith(`${legacy}/`)) {
      const next = new URL(url);
      next.pathname = current + url.pathname.slice(legacy.length);
      return next;
    }
  }
  return url;
}
