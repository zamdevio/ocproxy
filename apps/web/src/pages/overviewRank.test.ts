import { expect, test } from 'bun:test';
import { rankUsage } from './overviewRank';

test('usage lists put the highest request count first', () => {
  const ranked = rankUsage({
    quiet: { requests: 1 },
    cursor: { requests: 40 },
    test: { requests: 9 },
  });
  expect(ranked.map((row) => row.name)).toEqual(['cursor', 'test', 'quiet']);
});
