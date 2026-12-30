function parseHash(hash: string): URLSearchParams {
  const raw = hash.replace(/^#\/?/, '');
  const qIndex = raw.indexOf('?');
  return new URLSearchParams(qIndex === -1 ? '' : raw.slice(qIndex + 1));
}

/** Models → Playground deep link. The playground token stays off the URL. */
export function playgroundHref(provider: string, model: string): string {
  const params = new URLSearchParams();
  params.set('playground', 'true');
  params.set('provider', provider);
  params.set('model', model);
  return `#/playground?${params.toString()}`;
}

export function playgroundSelection(hash: string): { provider: string | null; model: string | null } {
  const params = parseHash(hash);
  const provider = params.get('provider');
  const model = params.get('model');
  return {
    provider: provider && provider.length > 0 ? provider : null,
    model: model && model.length > 0 ? model : null,
  };
}
