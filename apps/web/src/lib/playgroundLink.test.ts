import { expect, test } from 'bun:test';
import { playgroundHref, playgroundSelection } from './playgroundLink';

test('try in playground carries provider and model on the hash', () => {
  expect(playgroundHref('opencode-go', 'beam-contributor')).toBe(
    '#/playground?playground=true&provider=opencode-go&model=beam-contributor',
  );
  expect(playgroundSelection('#/playground?playground=true&provider=opencode-go&model=beam-contributor')).toEqual({
    provider: 'opencode-go',
    model: 'beam-contributor',
  });
});
