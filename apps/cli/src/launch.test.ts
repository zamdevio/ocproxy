import { expect, test } from 'bun:test';
import { launchArgs, runsFromScript } from './launch';

test('script launches keep the entry path', () => {
  expect(runsFromScript('/opt/ocproxy/dist/cli.js')).toBe(true);
  expect(launchArgs('/opt/ocproxy/dist/cli.js', ['__serve'])).toEqual(['/opt/ocproxy/dist/cli.js', '__serve']);
});

test('compiled binaries launch without the bunfs path', () => {
  expect(runsFromScript('/$bunfs/root/ocproxy-linux-x64')).toBe(false);
  expect(launchArgs('/$bunfs/root/ocproxy-linux-x64', ['__serve', '--port', '7410'])).toEqual([
    '__serve',
    '--port',
    '7410',
  ]);
});
