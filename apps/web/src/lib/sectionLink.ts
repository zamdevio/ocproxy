/**
 * Deep links to a named section on a dashboard view.
 *
 * The router lives in the hash (`#/settings`), so a section travels as a query
 * parameter on the hash route: `#/settings?section=inspector`. Existing query
 * parameters stay in place and the section is appended with `&section=`.
 */

function parseRoute(hash: string): { path: string; params: URLSearchParams } {
  const raw = hash.replace(/^#\/?/, '');
  const queryIndex = raw.indexOf('?');
  const beforeQuery = queryIndex === -1 ? raw : raw.slice(0, queryIndex);
  const path = (beforeQuery.split('#')[0] ?? '').split('/')[0] ?? '';
  const query = queryIndex === -1 ? '' : raw.slice(queryIndex + 1);
  return { path, params: new URLSearchParams(query) };
}

/** Add or replace `section` on a hash route, keeping existing query params. */
export function withSection(href: string, section: string): string {
  const normalized = href.startsWith('#') ? href : `#${href}`;
  const { path, params } = parseRoute(normalized);
  params.delete('section');
  params.set('section', section);
  return `#/${path}?${params.toString()}`;
}

export function sectionHref(view: string, section: string): string {
  return withSection(`#/${view}`, section);
}

export function currentSection(hash = window.location.hash): string | null {
  const { params } = parseRoute(hash);
  const section = params.get('section');
  if (section && section.length > 0) return section;
  // Legacy `#/settings#retention` links keep working while old bookmarks exist.
  const legacy = hash.replace(/^#\/?/, '').split('#')[1]?.split('?')[0] ?? '';
  return legacy || null;
}

/** Navigate to a section on an already-open view without dropping other params. */
export function navigateToSection(section: string, view?: string): void {
  const href = view ? sectionHref(view, section) : withSection(window.location.hash || '#/overview', section);
  if (window.location.hash === href) return;
  window.location.hash = href;
}
