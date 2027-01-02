import { describe, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const ROOT = path.join(import.meta.dir, '../../..');

function read(rel: string): string {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

describe('install docs and scripts', () => {
  test('no public doc or release note pipes an installer into a shell', () => {
    const files = [
      'README.md',
      'docs/install.md',
      'docs/quick-start.md',
      'apps/docs/index.md',
      'apps/docs/public/llms.txt',
      'apps/docs/public/llms-full.txt',
      'scripts/release/notes.mjs',
      'scripts/install.sh',
    ];
    const hits: string[] = [];
    for (const rel of files) {
      const source = read(rel);
      for (const match of source.matchAll(/(curl[^\n|]*\|\s*(?:ba)?sh|irm[^\n|]*\|\s*iex)/gi)) {
        hits.push(`${rel}: ${match[0].trim()}`);
      }
      for (const match of source.matchAll(/raw\.githubusercontent\.com\/zamdevio\/ocproxy\/main\/scripts\/install/g)) {
        hits.push(`${rel}: ${match[0]}`);
      }
    }
    expect(hits).toEqual([]);
  });

  test('release notes use one emoji per generated commit section and README uses the live logo path', () => {
    const notes = read('scripts/release/notes.mjs');
    for (const section of [
      "['Changes', '✨'",
      "['Fixes', '🐛'",
      "['Performance', '⚡'",
      "['Documentation', '📝'",
      "['Tests', '🧪'",
      "['Maintenance', '🔧'",
      "['Other', '📦'",
    ]) {
      expect(notes).toContain(section);
    }
    expect(notes).toContain('## ${emoji} ${title}');
    expect(notes).toContain('## 📥 Install');
    expect(notes).not.toContain('### ${title}');
    const readme = read('README.md');
    expect(readme).toContain('src="https://theocproxy.pages.dev/opencode.svg"');
    expect(readme).not.toContain('src="https://theocproxy.pages.dev/ocproxy.svg"');
    expect(fs.existsSync(path.join(ROOT, 'apps/docs/public/opencode.svg'))).toBe(true);
  });

  test('install scripts document headless options and release attachment', () => {
    const sh = read('scripts/install.sh');
    const ps1 = read('scripts/install.ps1');
    expect(sh).toContain('--version');
    expect(sh).toContain('--dry-run');
    expect(sh).toContain('Downloads:');
    expect(sh).toContain('Writes:');
    expect(sh).toContain('PATH:');
    expect(ps1).toContain('$Version');
    expect(ps1).toContain('$WhatIf');
    expect(ps1).toContain('Downloads:');
    expect(ps1).toContain('Writes:');
    expect(ps1).toContain('PATH:');
    const release = read('.github/workflows/release.yml');
    expect(release).toContain('dist/install.sh');
    expect(release).toContain('dist/install.ps1');
    expect(release).toContain('install.sh install.ps1 > SHA256SUMS');
    expect(read('docs/install.md')).toContain('--version');
    expect(read('docs/install.md')).toContain('--dry-run');
    expect(read('docs/install.md')).toContain('-Version');
    expect(read('docs/install.md')).toContain('-WhatIf');
  });

  test.skipIf(process.platform === 'win32')('bash installer dry-run resolves a version without writing', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-installer-test-'));
    const bin = path.join(dir, 'bin');
    const web = path.join(dir, 'web');
    const result = spawnSync(
      'bash',
      ['scripts/install.sh', '--dry-run', '--version', '9.9.9', '--bin-dir', bin, '--web-dir', web],
      { cwd: ROOT, encoding: 'utf8', env: { ...process.env, NO_COLOR: '1' } },
    );
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Dry run');
    expect(result.stdout).toContain('releases/download/v9.9.9/ocproxy-');
    expect(result.stdout).toContain(path.join(bin, 'ocproxy'));
    expect(fs.existsSync(bin)).toBe(false);
    expect(fs.existsSync(web)).toBe(false);
    fs.rmSync(dir, { recursive: true, force: true });
  });
});
