/** Older hash routes, so saved links keep working. */
export const VIEW_ALIASES: Record<string, string> = {
  upstreams: 'providers',
};

export function canonicalView(view: string): string {
  return VIEW_ALIASES[view] ?? view;
}

/** Map a location hash (`#/tokens?item=x`) to its canonical view name. */
export function viewFromHashValue(hash: string): string {
  const raw = hash.replace(/^#\/?/, '');
  const path = (raw.split('?')[0] ?? '').split('/')[0] ?? '';
  return canonicalView(path || 'overview');
}

export function viewFromHash(): string {
  return viewFromHashValue(window.location.hash);
}
