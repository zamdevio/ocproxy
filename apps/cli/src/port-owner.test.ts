import { expect, test } from 'bun:test';
import { looksLikeOcproxy, parseLsofPids, parseNetstatPids, parseSsPids } from './port-owner';

test('recognizes ocproxy command lines', () => {
  expect(looksLikeOcproxy('bun /home/amf/Tools/ocproxy/apps/cli/src/index.ts __serve --port 7410')).toBe(true);
  expect(looksLikeOcproxy('ocproxy service start')).toBe(true);
  expect(looksLikeOcproxy('/usr/sbin/nginx')).toBe(false);
});

test('parses listener pids', () => {
  expect(parseSsPids('LISTEN 0 512 127.0.0.1:7410 0.0.0.0:* users:(("bun",pid=4242,fd=4))')).toEqual([4242]);
  expect(parseLsofPids('p99\nc bun\np100\n')).toEqual([99, 100]);
  expect(parseNetstatPids('  TCP    127.0.0.1:7410    0.0.0.0:0    LISTENING    5150\n', 7410)).toEqual([5150]);
  expect(parseNetstatPids('  TCP    127.0.0.1:7411    0.0.0.0:0    LISTENING    5150\n', 7410)).toEqual([]);
});
