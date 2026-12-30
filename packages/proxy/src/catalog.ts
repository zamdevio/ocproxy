import { freeCatalogEntries } from './free-lane/catalog';

/** Read model ids from OpenAI `{ data }`, Gemini `{ models }`, or a bare array. */
export function idsFromCatalogPayload(data: unknown, free = false): string[] {
  const root = data as { data?: unknown; models?: unknown };
  const list = Array.isArray(data)
    ? data
    : Array.isArray(root?.data)
      ? root.data
      : Array.isArray(root?.models)
        ? root.models
        : [];
  const entries = (list as Array<{ id?: string; name?: string; type?: string; cost?: unknown }>)
    .filter((model) => model && (typeof model.id === 'string' || typeof model.name === 'string'))
    .map((model) => ({
      ...model,
      id: model.id ?? model.name?.replace(/^models\//, ''),
    }));
  const chosen = free ? freeCatalogEntries(entries as Parameters<typeof freeCatalogEntries>[0]) : entries;
  return chosen.map((model) => model.id).filter((id): id is string => Boolean(id));
}
