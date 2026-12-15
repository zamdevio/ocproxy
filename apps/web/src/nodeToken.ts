/** Mirror of packages/core node-token enrollment (keep in sync). */
export const NODE_TOKEN_KIND = 'ocproxy-node-link' as const;

export type NodeTokenEnrollment = {
  v: 1;
  kind: typeof NODE_TOKEN_KIND;
  url: string;
  token: string;
  label?: string;
};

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
  if (obj.kind !== NODE_TOKEN_KIND || obj.v !== 1) return null;
  if (typeof obj.url !== 'string' || !obj.url.trim()) return null;
  if (typeof obj.token !== 'string' || !obj.token.trim()) return null;
  const out: NodeTokenEnrollment = {
    v: 1,
    kind: NODE_TOKEN_KIND,
    url: obj.url.trim(),
    token: obj.token.trim(),
  };
  if (typeof obj.label === 'string' && obj.label.trim()) out.label = obj.label.trim();
  return out;
}

export function nodeNameFromEnrollmentUrl(url: string): string {
  try {
    const host = new URL(url).hostname.replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
    return host || 'worker';
  } catch {
    return 'worker';
  }
}
