/**
 * SSRF / self-URL guards for every path that fetches an upstream URL.
 * Localhost stays allowed on purpose (self-hosted upstreams, tests); the
 * self-origin check catches loops and metadata endpoints are always refused.
 */

const METADATA_HOSTS = new Set([
  '169.254.169.254', // AWS/GCP/Azure/OpenStack metadata
  'metadata.google.internal',
  '100.100.100.200', // Alibaba metadata
  'fd00:ec2::254', // AWS IMDSv2 IPv6
]);

export type UpstreamUrlCheck = { ok: true } | { ok: false; kind: 'protocol' | 'metadata' | 'self'; message: string };

export function checkUpstreamUrl(raw: string | URL, selfOrigin?: string): UpstreamUrlCheck {
  let url: URL;
  try {
    url = raw instanceof URL ? raw : new URL(raw);
  } catch {
    return { ok: false, kind: 'protocol', message: 'upstream is not a valid URL' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    return { ok: false, kind: 'protocol', message: `unsupported upstream protocol '${url.protocol}'` };
  }
  const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (METADATA_HOSTS.has(host)) {
    return { ok: false, kind: 'metadata', message: 'upstream points at a cloud metadata endpoint' };
  }
  if (selfOrigin && url.origin === selfOrigin) {
    return { ok: false, kind: 'self', message: 'Loop detected: upstream is this proxy' };
  }
  return { ok: true };
}
