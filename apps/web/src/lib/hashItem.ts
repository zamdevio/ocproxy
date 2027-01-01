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
  return (
    key.startsWith('clients.') ||
    key.startsWith('upstreams.') ||
    key === 'clients' ||
    key === 'upstreams' ||
    configPage(key) !== null
  );
}

const PAGE_PREFIXES: Array<{ prefix: string; view: string; label: string }> = [
  { prefix: 'cloudflared', view: 'tunnel', label: 'Tunnel' },
  { prefix: 'ui.', view: 'settings', label: 'Settings' },
  { prefix: 'storage.', view: 'settings', label: 'Settings' },
  { prefix: 'rules', view: 'policies', label: 'Policies' },
  { prefix: 'context', view: 'context', label: 'Context' },
  { prefix: 'failover', view: 'failover', label: 'Failover' },
  { prefix: 'defaults.upstream', view: 'providers', label: 'Providers' },
];

const PAGE_KEYS: Record<string, { view: string; label: string }> = {
  port: { view: 'settings', label: 'Settings' },
  host: { view: 'settings', label: 'Settings' },
  cors_origins: { view: 'settings', label: 'Settings' },
  tools_mode: { view: 'settings', label: 'Settings' },
  egress: { view: 'egress', label: 'Egress' },
  'ui.token': { view: 'pairing', label: 'Pairing' },
  'ui.token_hash': { view: 'pairing', label: 'Pairing' },
  'ui.token_prefix': { view: 'pairing', label: 'Pairing' },
  'ui.token_expires_at': { view: 'pairing', label: 'Pairing' },
};

/** Dedicated dashboard page that owns a config key, if one exists. */
/** Section anchor on the page that owns a config key, for `?section=` deep links. */
export function configSection(key: string): string | null {
  if (key.startsWith('storage.inspector')) return 'inspector';
  if (key === 'storage.retention.inspector') return 'inspector';
  if (key === 'storage.retention.usage') return 'usage';
  if (key.startsWith('storage.retention') || key.startsWith('storage.')) return 'retention';
  if (key.startsWith('ui.access')) return 'public-access';
  if (key.startsWith('ui.expose')) return 'general';
  if (key.startsWith('ui.token')) return 'dashboard-token';
  if (key.startsWith('free_lane.') || key === 'tools_mode') return 'free-lane';
  if (key.startsWith('cors_origins')) return 'cors';
  if (key === 'port' || key === 'host' || key === 'timezone' || key.startsWith('ui.session')) return 'network-session';
  return null;
}

export function configPage(key: string): { view: string; label: string } | null {
  if (PAGE_KEYS[key]) return PAGE_KEYS[key];
  const match = PAGE_PREFIXES.find((row) =>
    row.prefix.endsWith('.') ? key.startsWith(row.prefix) : key === row.prefix || key.startsWith(`${row.prefix}.`),
  );
  return match ? { view: match.view, label: match.label } : null;
}
