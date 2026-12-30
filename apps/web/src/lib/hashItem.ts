const VIEW_ALIASES: Record<string, string> = {
  clients: 'tokens',
  upstreams: 'providers',
};

function parseHash(hash: string): { view: string; params: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '');
  const qIndex = raw.indexOf('?');
  const path = (qIndex === -1 ? raw : raw.slice(0, qIndex)).split('/')[0] ?? '';
  const query = qIndex === -1 ? '' : raw.slice(qIndex + 1);
  return { view: VIEW_ALIASES[path] ?? path, params: new URLSearchParams(query) };
}

function canonicalView(view: string): string {
  return VIEW_ALIASES[view] ?? view;
}

/** Named item from `#/tokens?item=` or `#/providers?item=`, including old aliases. */
export function hashItem(hash: string, view: string): string | null {
  const parsed = parseHash(hash);
  if (parsed.view !== canonicalView(view)) return null;
  const item = parsed.params.get('item');
  return item && item.length > 0 ? item : null;
}

/** Drop `item` and keep the route plus any other query keys. */
export function clearHashItem(hash: string, view: string): string {
  const parsed = parseHash(hash);
  if (parsed.view !== canonicalView(view)) return hash.startsWith('#') ? hash : `#${hash}`;
  parsed.params.delete('item');
  const query = parsed.params.toString();
  return query ? `#/${parsed.view}?${query}` : `#/${parsed.view}`;
}

export function itemHref(view: 'tokens' | 'providers', name: string): string {
  return `#/${view}?item=${encodeURIComponent(name)}`;
}

/** Longest matching token or provider name that owns a dotted config key. */
export function configOwner(key: string, names: string[]): { kind: 'token' | 'provider'; name: string } | null {
  const kind = key.startsWith('clients.') ? 'token' : key.startsWith('upstreams.') ? 'provider' : null;
  if (!kind) return null;
  const rest = key.slice(kind === 'token' ? 'clients.'.length : 'upstreams.'.length);
  const match = [...names]
    .filter((name) => rest === name || rest.startsWith(`${name}.`))
    .sort((a, b) => b.length - a.length)[0];
  return match ? { kind, name: match } : null;
}

export function configNames(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.map((item) => String((item as { name?: unknown })?.name ?? '')).filter(Boolean);
  }
  if (value && typeof value === 'object') return Object.keys(value);
  return [];
}

export function isManagedConfigKey(key: string): boolean {
  return key.startsWith('clients.') || key.startsWith('upstreams.') || key === 'clients' || key === 'upstreams';
}
