import { describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ZipError, crc32, readZip, writeZip } from './zip';

describe('zip', () => {
  test('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
  });

  test('round-trips stored and deflated members', () => {
    const text = new TextEncoder().encode('x'.repeat(5000));
    const random = new Uint8Array(64).map((_, i) => (i * 97) % 256);
    const zip = writeZip([
      { name: 'config/config.json', data: text },
      { name: 'data/blob.bin', data: random },
      { name: 'empty.txt', data: new Uint8Array() },
    ]);
    const files = readZip(zip);
    expect([...files.keys()]).toEqual(['config/config.json', 'data/blob.bin', 'empty.txt']);
    expect(files.get('config/config.json')).toEqual(text);
    expect(files.get('data/blob.bin')).toEqual(random);
    expect(files.get('empty.txt')?.length).toBe(0);
  });

  test('detects corruption', () => {
    const zip = writeZip([{ name: 'a.txt', data: new TextEncoder().encode('hello hello hello') }]);
    zip[40] = (zip[40] as number) ^ 0xff;
    expect(() => readZip(zip)).toThrow(ZipError);
    expect(() => readZip(new Uint8Array(10))).toThrow('not a zip archive');
  });

  test('archives open with the system unzip when available', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-zip-'));
    try {
      const file = path.join(dir, 'a.zip');
      fs.writeFileSync(file, writeZip([{ name: 'dir/hello.txt', data: new TextEncoder().encode('hi '.repeat(100)) }]));
      let listing = '';
      try {
        listing = execFileSync('unzip', ['-t', file], { encoding: 'utf8' });
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
        throw e;
      }
      expect(listing).toContain('No errors detected');
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
