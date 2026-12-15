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

function freeName(id: string): boolean {
  return id === 'big-pickle' || id.endsWith('-free');
}

function chatLike(model: CatalogModel): boolean {
  return model.type !== 'embedding' && model.type !== 'decision';
}

export function isFreeLaneId(id: string): boolean {
  return freeName(id);
}

export function freeCatalogEntries(data: CatalogModel[]): CatalogModel[] {
  const usable = data.filter((m) => m && typeof m.id === 'string' && chatLike(m));
  const hasCost = usable.some((m) => m.cost !== undefined);
  if (!hasCost) return usable.filter((m) => freeName(m.id as string));
  return usable.filter((m) => m.cost?.text?.input?.price === 0 || freeName(m.id as string));
}
