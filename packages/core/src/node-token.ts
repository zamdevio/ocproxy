/**
 * Enrollment bundle for primary←worker node session tokens.
 * Worker mints via `nodes rotate` (show once + QR). Primary intakes via `nodes enroll`.
 */

/** Wire kind in enrollment JSON — stable for parse compatibility. */
export const NODE_TOKEN_KIND = 'ocproxy-node-link' as const;

/** Default lifetime for node session tokens (30 days). */
export const NODE_TOKEN_DEFAULT_TTL_MS = 30 * 24 * 3_600_000;

export type NodeTokenEnrollment = {
  v: 1;
  kind: typeof NODE_TOKEN_KIND;
  /** Worker base URL the primary should call (…:7410). */
  url: string;
  /** Plaintext client token (proxy scope on the worker). Show once. */
  token: string;
  /** Stable public host id from the worker fingerprint (dedupe on primary). */
  host_id?: string;
  /** Token expiry ISO or `never`. */
  expires_at?: string;
  /** Optional display label only. */
  label?: string;
};

export function encodeNodeTokenEnrollment(enrollment: NodeTokenEnrollment): string {
  const body: NodeTokenEnrollment = {
    v: 1,
    kind: NODE_TOKEN_KIND,
    url: enrollment.url,
    token: enrollment.token,
  };
  if (enrollment.host_id) body.host_id = enrollment.host_id;
  if (enrollment.expires_at) body.expires_at = enrollment.expires_at;
  if (enrollment.label) body.label = enrollment.label;
  return JSON.stringify(body);
}

export function parseNodeTokenEnrollment(raw: string): NodeTokenEnrollment | null {
  const text = raw.trim();
  if (!text) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.kind !== NODE_TOKEN_KIND) return null;
  if (obj.v !== 1) return null;
  if (typeof obj.url !== 'string' || !obj.url.trim()) return null;
  if (typeof obj.token !== 'string' || !obj.token.trim()) return null;

  const out: NodeTokenEnrollment = {
    v: 1,
    kind: NODE_TOKEN_KIND,
    url: obj.url.trim(),
    token: obj.token.trim(),
  };
  if (typeof obj.host_id === 'string' && obj.host_id.trim()) out.host_id = obj.host_id.trim();
  if (typeof obj.expires_at === 'string' && obj.expires_at.trim()) out.expires_at = obj.expires_at.trim();
  if (typeof obj.label === 'string' && obj.label.trim()) out.label = obj.label.trim();
  return out;
}

/** Derive a primary node name from enrollment URL when the caller omits --name. */
export function nodeNameFromEnrollmentUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return host || 'worker';
  } catch {
    return 'worker';
  }
}

/** Stable public host id from fingerprint fields (no secrets). */
export function hostIdFromFingerprint(fp: {
  os: string;
  arch: string;
  hostname: string;
  user: string;
}): string {
  const raw = `${fp.os}\0${fp.arch}\0${fp.hostname}\0${fp.user}`;
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  const slug = `${fp.hostname}-${fp.user}-${fp.os}-${fp.arch}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `h_${slug}_${hex}`;
}
