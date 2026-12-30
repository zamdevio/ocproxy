import { expect, test } from 'bun:test';
import { diffRows, flattenConfig } from './diff';

test('flattenConfig walks dotted paths and serializes non-leaf values', () => {
  const flat = flattenConfig({ a: 1, nested: { b: 'x' }, list: [1, 2] });
  expect(flat.get('a')).toBe('1');
  expect(flat.get('nested.b')).toBe('x');
  expect(flat.get('list')).toBe('[1,2]');
});

test('diffRows marks changed, added, and removed leaves', () => {
  const rows = diffRows({ keep: 'k', gone: 'old', swap: 1 }, { keep: 'k', swap: 2, fresh: true });
  const del = rows.filter((row) => row.kind === 'del').map((row) => row.text);
  const add = rows.filter((row) => row.kind === 'add').map((row) => row.text);
  expect(del).toContain('gone = old');
  expect(del).toContain('swap = 1');
  expect(add).toContain('swap = 2');
  expect(add).toContain('fresh = true');
  expect(rows.some((row) => row.kind === 'same' && row.text === 'keep = k')).toBe(true);
});

test('diffRows groups hunks with a context line and a gap marker', () => {
  const current = { k1: 1, k2: 2, k3: 3, k4: 4, k5: 5, change: 'a' };
  const incoming = { k1: 1, k2: 2, k3: 3, k4: 4, k5: 5, change: 'b' };
  const rows = diffRows(current, incoming);
  const kinds = rows.map((row) => row.kind);
  expect(kinds[0]).toBe('gap');
  const gap = rows[0];
  expect(gap.kind === 'gap' && /4 unchanged/.test(gap.text)).toBe(true);
  expect(rows[1]).toEqual({ kind: 'same', text: 'k5 = 5' });
  expect(rows[2].kind).toBe('del');
  expect(rows[3].kind).toBe('add');
});

test('diffRows nests leaves under dotted keys', () => {
  const rows = diffRows({ x: { y: 1 } }, { x: { y: 2 } });
  expect(rows.map((row) => row.text)).toEqual(['x.y = 1', 'x.y = 2']);
});

test('diffRows masks secret values for display but still detects the change', () => {
  const rows = diffRows(
    { ui: { token_hash: 'abc' } },
    { ui: { token_hash: 'def' } },
    {
      mask: (key) => key.includes('token_hash'),
    },
  );
  expect(rows.map((row) => row.text)).toEqual(['ui.token_hash = ***', 'ui.token_hash = ***']);
  expect(rows.map((row) => row.kind)).toEqual(['del', 'add']);
});

test('diffRows shows no rows for identical configs', () => {
  const same = { a: 1, b: { c: [1, 2] } };
  expect(diffRows(same, same)).toEqual([{ kind: 'gap', text: '··· 2 unchanged key(s) ···' }]);
});
