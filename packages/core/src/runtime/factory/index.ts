import { createBunRuntimeAdapters } from '../bun';
import type { RuntimeAdapters, RuntimeKind } from '../contracts';
import { createNodeRuntimeAdapters } from '../node';

export function createRuntimeAdaptersForKind(kind: RuntimeKind): RuntimeAdapters {
  return kind === 'bun' ? createBunRuntimeAdapters() : createNodeRuntimeAdapters();
}
