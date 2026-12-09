import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { pruneDayFiles, rotateIfNeeded } from './logs';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

function tempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-logs-'));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('log rotation', () => {
  test('rotates an oversized file and shifts older copies', () => {
    const dir = tempDir();
    const file = path.join(dir, 'audit.jsonl');
    fs.writeFileSync(`${file}.1`, 'old-1');
    fs.writeFileSync(file, 'x'.repeat(100));
    expect(rotateIfNeeded(runtime, file, { maxBytes: 50, keep: 3 })).toBe(true);
    expect(fs.readFileSync(`${file}.1`, 'utf8')).toBe('x'.repeat(100));
    expect(fs.readFileSync(`${file}.2`, 'utf8')).toBe('old-1');
    expect(fs.existsSync(file)).toBe(false);
  });

  test('a small file is left alone', () => {
    const dir = tempDir();
    const file = path.join(dir, 'audit.jsonl');
    fs.writeFileSync(file, 'small');
    expect(rotateIfNeeded(runtime, file, { maxBytes: 50 })).toBe(false);
    expect(fs.readFileSync(file, 'utf8')).toBe('small');
  });

  test('the oldest copy beyond keep is dropped', () => {
    const dir = tempDir();
    const file = path.join(dir, 'audit.jsonl');
    fs.writeFileSync(file, 'x'.repeat(100));
    fs.writeFileSync(`${file}.1`, 'one');
    fs.writeFileSync(`${file}.2`, 'two');
    rotateIfNeeded(runtime, file, { maxBytes: 50, keep: 2 });
    expect(fs.existsSync(`${file}.2`)).toBe(true);
    expect(fs.existsSync(`${file}.3`)).toBe(false);
    expect(fs.readFileSync(`${file}.2`, 'utf8')).toBe('one');
  });
});

describe('day-file retention', () => {
  test('keeps the newest N day files and deletes the rest', () => {
    const dir = tempDir();
    for (const day of ['2026-01-01', '2026-01-02', '2026-01-03', '2026-01-04']) {
      fs.writeFileSync(path.join(dir, `${day}.jsonl`), '{}');
    }
    fs.writeFileSync(path.join(dir, 'notes.txt'), 'keep me');
    const removed = pruneDayFiles(runtime, dir, 'jsonl', 2);
    expect(removed).toEqual(['2026-01-01', '2026-01-02']);
    expect(fs.readdirSync(dir).sort()).toEqual(['2026-01-03.jsonl', '2026-01-04.jsonl', 'notes.txt']);
  });

  test('a missing dir is a no-op', () => {
    expect(pruneDayFiles(runtime, path.join(tempDir(), 'nope'), 'jsonl', 2)).toEqual([]);
  });
});
