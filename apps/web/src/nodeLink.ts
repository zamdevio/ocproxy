/** Mirror of packages/core node-link enrollment (keep in sync). */
export const NODE_LINK_KIND = 'ocproxy-node-link' as const;

export type NodeLinkEnrollment = {
  v: 1;
  kind: typeof NODE_LINK_KIND;
  name: string;
  url: string;
  token: string;
  label?: string;
};

export function parseNodeLinkEnrollment(raw: string): NodeLinkEnrollment | null {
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
  if (obj.kind !== NODE_LINK_KIND || obj.v !== 1) return null;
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
