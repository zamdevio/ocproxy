import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { DEFAULT_RETENTION, parseRetention, pruneJsonlOlderThan, pruneUsageOlderThan, retentionMs } from './retention';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-retention-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('retention presets', () => {
  test('accepts the shared vocabulary and rejects anything else', () => {
    expect(parseRetention('never')).toBe('never');
    expect(parseRetention('7d')).toBe('7d');
    expect(parseRetention('14d')).toBe('14d');
    expect(parseRetention('30d')).toBe('30d');
    expect(parseRetention('90d')).toBe('90d');
    expect(parseRetention('6mo')).toBe('6mo');
    expect(() => parseRetention('2d')).toThrow(/retention/);
    expect(DEFAULT_RETENTION).toEqual({ usage: '30d', logs: '14d', audit: '30d', inspector: '7d' });
    expect(retentionMs('never')).toBeNull();
    expect(retentionMs('7d')).toBe(7 * 86_400_000);
    expect(retentionMs('6mo')).toBe(180 * 86_400_000);
  });
});

describe('usage day files', () => {
  test('drops day files older than the window and never keeps every file', () => {
    const dir = tempDir();
    const now = Date.parse('2026-12-30T12:00:00Z');
    for (const day of ['2026-11-01', '2026-12-01', '2026-12-29', '2026-12-30']) {
      fs.writeFileSync(path.join(dir, `${day}.jsonl`), '{}\n');
    }
    expect(pruneUsageOlderThan(runtime, dir, retentionMs('30d'), now).sort()).toEqual(['2026-11-01']);
    expect(fs.readdirSync(dir).sort()).toEqual(['2026-12-01.jsonl', '2026-12-29.jsonl', '2026-12-30.jsonl']);
    expect(pruneUsageOlderThan(runtime, dir, null, now)).toEqual([]);
    expect(fs.readdirSync(dir)).toHaveLength(3);
  });
});

describe('jsonl age prune', () => {
  test('rewrites a jsonl file without lines older than the window', () => {
    const dir = tempDir();
    const file = path.join(dir, 'audit.jsonl');
    const now = Date.parse('2026-12-30T12:00:00Z');
    fs.writeFileSync(
      file,
      `${[
        JSON.stringify({ ts: '2026-11-01T00:00:00.000Z', event: 'old' }),
        JSON.stringify({ ts: '2026-12-29T00:00:00.000Z', event: 'new' }),
        'not-json',
      ].join('\n')}\n`,
    );
    expect(pruneJsonlOlderThan(runtime, file, retentionMs('30d'), now)).toBe(1);
    const kept = fs.readFileSync(file, 'utf8');
    expect(kept).toContain('"event":"new"');
    expect(kept).not.toContain('"event":"old"');
    expect(kept).toContain('not-json');
    expect(pruneJsonlOlderThan(runtime, file, null, now)).toBe(0);
  });
});
