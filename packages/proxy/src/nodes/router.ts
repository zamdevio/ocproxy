export interface PoolNode {
  name: string;
  url: string;
  token?: string;
  label?: string;
  enabled: boolean;
  softCap: number;
  usedToday: number;
  cooldownUntil: number;
}

export interface PoolState {
  cooldownUntil: number;
  lastUsed: number;
  inflight: number;
  failures: number;
}

export interface RouterOptions {
  softCapDefault?: number;
  cooldownMs?: number;
}

export type NodeStateMap = Map<string, PoolState>;

export function stateFor(states: NodeStateMap, name: string): PoolState {
  let state = states.get(name);
  if (!state) {
    state = { cooldownUntil: 0, lastUsed: 0, inflight: 0, failures: 0 };
    states.set(name, state);
  }
  return state;
}

/**
 * Pick a node: sticky conversation first, then the least-used ready node,
 * then any ready node, then the least-used node overall.
 */
export function selectNode(
  nodes: PoolNode[],
  states: NodeStateMap,
  stickyName: string | null,
  now: number,
  options: RouterOptions = {},
): PoolNode | null {
  const cooldownMs = options.cooldownMs ?? 60_000;
  const candidates = nodes.filter((node) => node.enabled);
  if (candidates.length === 0) return null;

  const ready = (node: PoolNode) => {
    const state = stateFor(states, node.name);
    return Math.max(node.cooldownUntil, state.cooldownUntil) <= now;
  };

  if (stickyName) {
    const sticky = candidates.find((node) => node.name === stickyName);
    if (sticky && ready(sticky)) return sticky;
  }

  const cap = (node: PoolNode) => node.softCap || options.softCapDefault || 150;
  const byLoad = (a: PoolNode, b: PoolNode) =>
    a.usedToday - b.usedToday ||
    stateFor(states, a.name).lastUsed - stateFor(states, b.name).lastUsed ||
    a.name.localeCompare(b.name);

  const readyNodes = candidates.filter(ready);
  const underCap = readyNodes.filter((node) => node.usedToday < cap(node));
  if (underCap.length > 0) return [...underCap].sort(byLoad)[0] ?? null;
  if (readyNodes.length > 0) return [...readyNodes].sort(byLoad)[0] ?? null;
  // Everything is cooling: still prefer the least-used node over failing.
  void cooldownMs;
  return [...candidates].sort(byLoad)[0] ?? null;
}

export function markSuccess(states: NodeStateMap, node: PoolNode, now: number): void {
  const state = stateFor(states, node.name);
  state.lastUsed = now;
  state.failures = 0;
  state.cooldownUntil = 0;
  node.usedToday++;
}

export function markFailure(states: NodeStateMap, node: PoolNode, now: number, options: RouterOptions = {}): void {
  const state = stateFor(states, node.name);
  state.failures++;
  state.lastUsed = now;
  state.cooldownUntil = now + (options.cooldownMs ?? 60_000) * Math.min(4, state.failures);
}
