import { expect, test } from 'bun:test';
import { type NodeStateMap, type PoolNode, markFailure, markSuccess, selectNode } from './node-router';

function node(name: string, overrides: Partial<PoolNode> = {}): PoolNode {
  return { name, url: `http://${name}`, enabled: true, softCap: 10, usedToday: 0, cooldownUntil: 0, ...overrides };
}

test('prefers the least-used ready node', () => {
  const states: NodeStateMap = new Map();
  const picked = selectNode([node('a', { usedToday: 4 }), node('b', { usedToday: 1 })], states, null, 1000);
  expect(picked?.name).toBe('b');
});

test('honours a sticky conversation while it is ready', () => {
  const states: NodeStateMap = new Map();
  const picked = selectNode([node('a'), node('b')], states, 'a', 1000);
  expect(picked?.name).toBe('a');
});

test('skips a cooling node and falls back to the next', () => {
  const states: NodeStateMap = new Map();
  const a = node('a');
  markFailure(states, a, 1000, { cooldownMs: 60_000 });
  const picked = selectNode([a, node('b')], states, 'a', 2000);
  expect(picked?.name).toBe('b');
});

test('prefers under-cap nodes, but still serves when all are capped', () => {
  const states: NodeStateMap = new Map();
  const capped = [node('a', { usedToday: 10 }), node('b', { usedToday: 12 })];
  expect(selectNode(capped, states, null, 1000)?.name).toBe('a');
});

test('ignores disabled nodes', () => {
  const states: NodeStateMap = new Map();
  expect(selectNode([node('a', { enabled: false }), node('b')], states, null, 1000)?.name).toBe('b');
});

test('markSuccess resets cooldown and counts usage', () => {
  const states: NodeStateMap = new Map();
  const a = node('a');
  markFailure(states, a, 1000, { cooldownMs: 1000 });
  markSuccess(states, a, 1500);
  expect(a.usedToday).toBe(1);
  expect(states.get('a')?.cooldownUntil).toBe(0);
});
