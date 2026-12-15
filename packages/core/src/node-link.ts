/**
 * Enrollment bundle for primary←worker node linking.
 * Worker mints a dedicated client token and shows this once (CLI QR / dashboard).
 * Primary pastes or scans it into Nodes add/refresh.
 */

export const NODE_LINK_KIND = 'ocproxy-node-link' as const;

export type NodeLinkEnrollment = {
  v: 1;
  kind: typeof NODE_LINK_KIND;
  /** Suggested node name on the primary. */
  name: string;
  /** Worker base URL the primary should call (…:7410). */
  url: string;
  /** Plaintext client token (proxy scope on the worker). Show once. */
  token: string;
  label?: string;
};

export function encodeNodeLinkEnrollment(enrollment: NodeLinkEnrollment): string {
  const body: NodeLinkEnrollment = {
    v: 1,
    kind: NODE_LINK_KIND,
    name: enrollment.name,
    url: enrollment.url,
    token: enrollment.token,
  };
  if (enrollment.label) body.label = enrollment.label;
  return JSON.stringify(body);
}

export function parseNodeLinkEnrollment(raw: string): NodeLinkEnrollment | null {
  const text = raw.trim();
  if (!text) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // Allow a single-line paste that is only the token — not an enrollment.
    return null;
  }

  if (!parsed || typeof parsed !== 'object') return null;
  const obj = parsed as Record<string, unknown>;
  if (obj.kind !== NODE_LINK_KIND) return null;
  if (obj.v !== 1) return null;
  if (typeof obj.name !== 'string' || !obj.name.trim()) return null;
  if (typeof obj.url !== 'string' || !obj.url.trim()) return null;
  if (typeof obj.token !== 'string' || !obj.token.trim()) return null;

  const out: NodeLinkEnrollment = {
    v: 1,
    kind: NODE_LINK_KIND,
    name: obj.name.trim(),
    url: obj.url.trim(),
    token: obj.token.trim(),
  };
  if (typeof obj.label === 'string' && obj.label.trim()) out.label = obj.label.trim();
  return out;
}
