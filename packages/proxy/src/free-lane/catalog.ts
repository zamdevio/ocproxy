/**
 * Free-lane catalog filtering: the built-in opencode-free upstream must expose
 * only genuinely free models, never the paid ones that need a subscription
 * (ported from the legacy impostor's `freeModels`).
 */

export interface CatalogModel {
  id?: string;
  type?: string;
  cost?: { text?: { input?: { price?: number } } };
}

export function freeCatalogEntries(data: CatalogModel[]): CatalogModel[] {
  const usable = data.filter((m) => m && typeof m.id === 'string');
  const classified = usable.filter(
    (m) => m.cost?.text?.input?.price === 0 && m.type !== 'embedding' && m.type !== 'decision',
  );
  // If the catalog carries no cost info at all we cannot classify: keep all
  // rather than hiding every model.
  const hasCost = usable.some((m) => m.cost !== undefined);
  return hasCost ? classified : usable;
}
