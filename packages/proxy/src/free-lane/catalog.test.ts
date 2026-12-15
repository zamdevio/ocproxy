import { expect, test } from 'bun:test';
import { freeCatalogEntries } from './catalog';

const model = (id: string, price?: number, type = 'chat') => ({
  id,
  type,
  ...(price === undefined ? {} : { cost: { text: { input: { price } } } }),
});

test('only cost-0 chat models survive for the free lane', () => {
  const out = freeCatalogEntries([
    model('big-pickle', 0),
    model('gpt-5', 1),
    model('free-embed', 0, 'embedding'),
    model('free-decision', 0, 'decision'),
    model('cheap-but-paid', 0.5),
  ]);
  expect(out.map((m) => m.id)).toEqual(['big-pickle']);
});

test('a catalog without cost info keeps only free-lane names', () => {
  const out = freeCatalogEntries([model('a'), model('big-pickle'), model('mimo-v2.6-flash-free'), model('gpt-5')]);
  expect(out.map((m) => m.id)).toEqual(['big-pickle', 'mimo-v2.6-flash-free']);
});

test('entries without an id are dropped', () => {
  const out = freeCatalogEntries([{ type: 'chat' }, model('ok', 0)]);
  expect(out.map((m) => m.id)).toEqual(['ok']);
});
