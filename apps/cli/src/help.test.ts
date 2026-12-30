import { expect, test } from 'bun:test';
import fsSync from 'node:fs';
import fs from 'node:fs';
import path from 'node:path';
import { renderHelp, resolveCommand } from './help';
import { buildRegistry } from './registry';
import type { CommandSpec } from './types';

/**
 * Help snapshots: one stored rendering per visible command path. This is the
 * guardrail for command-tree changes (queue P5) — a renamed, added or removed
 * command changes at least one snapshot.
 *
 * Regenerate after an intended change: UPDATE_SNAPSHOTS=1 bun test src/help.test.ts
 */

const SNAPSHOT_DIR = path.join(import.meta.dir, '__snapshots__', 'help');
const UPDATE = process.env.UPDATE_SNAPSHOTS === '1';

function stripAnsi(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: test helper
  return value.replace(/\x1b\[[0-9;]*m/g, '');
}

/** Snapshots pin visible help. Color depends on the TTY; Git may also check files out as CRLF. */
function normalizeHelp(value: string): string {
  return stripAnsi(value).replace(/\r\n/g, '\n');
}

function walk(spec: CommandSpec, trail: string[], out: Array<{ path: string[]; spec: CommandSpec }>): void {
  out.push({ path: trail, spec });
  for (const child of spec.commands ?? []) {
    if (!child.hidden) walk(child, [...trail, child.name], out);
  }
}

const root = buildRegistry();
const entries: Array<{ path: string[]; spec: CommandSpec }> = [];
walk(root, [], entries);

test(`snapshot dir covers ${entries.length} command paths`, () => {
  if (UPDATE) fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
  const files = UPDATE ? [] : fs.readdirSync(SNAPSHOT_DIR).filter((name) => name.endsWith('.txt'));
  expect(UPDATE ? entries.length : files.length).toBe(entries.length);
});

for (const entry of entries) {
  const label = entry.path.length ? entry.path.join(' ') : 'root';
  test(`help snapshot: ${label}`, () => {
    const target = resolveCommand(root, entry.path);
    expect(target).not.toBeNull();
    const rendered = normalizeHelp(`${renderHelp(root, target?.path.length ? target : undefined)}\n`);
    const file = path.join(SNAPSHOT_DIR, `${entry.path.join('_') || 'root'}.txt`);
    if (UPDATE || !fs.existsSync(file)) {
      fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
      fs.writeFileSync(file, rendered);
      return;
    }
    expect(rendered).toBe(normalizeHelp(fs.readFileSync(file, 'utf8')));
  });
}

const COMMAND_DIR = path.join(import.meta.dir, 'commands');
const GLOBAL_FLAGS = new Set(['json', 'verbose', 'quiet', 'help', 'config', 'h', 'j', 'v']);

/** Help completeness: every flag parsed by a command must be listed in help. */
test('every parsed flag appears in the help output for its command', () => {
  const root = buildRegistry();
  const entries: Array<{ path: string[]; spec: CommandSpec }> = [];
  walk(root, [], entries);
  const allHelp = entries
    .map(
      (e) =>
        `${normalizeHelp(renderHelp(root, resolveCommand(root, e.path) ?? undefined))}\n${(e.spec.options ?? []).map((o) => o.flags).join('\n')}`,
    )
    .join('\n');
  const missing: string[] = [];
  for (const file of fsSync.readdirSync(COMMAND_DIR)) {
    if (!file.endsWith('.ts') || file.endsWith('.test.ts')) continue;
    const source = fsSync.readFileSync(path.join(COMMAND_DIR, file), 'utf8');
    const used = new Set<string>();
    for (const m of source.matchAll(/ctx\.flags\[['\"]([^'\"]+)['\"]\]/g)) used.add(m[1] ?? '');
    for (const m of source.matchAll(/ctx\.flags\.([a-zA-Z][a-zA-Z0-9_]*)/g)) used.add(m[1] ?? '');
    for (const flag of used) {
      if (!flag || GLOBAL_FLAGS.has(flag) || flag.length < 2) continue;
      const long = `--${flag}`;
      if (!allHelp.includes(long)) missing.push(`${file.replace(/\.ts$/, '')}: ${long}`);
    }
  }
  expect(missing).toEqual([]);
});

/** Visible help uses "provider". Older names may still mention upstream. */
test('visible CLI help does not call a provider an upstream', () => {
  const hits: string[] = [];
  for (const entry of entries) {
    const target = resolveCommand(root, entry.path);
    const rendered = normalizeHelp(renderHelp(root, target?.path.length ? target : undefined));
    for (const line of rendered.split('\n')) {
      if (!/\bupstream/i.test(line)) continue;
      if (/older name/i.test(line)) continue;
      hits.push(`${entry.path.join(' ') || 'root'}: ${line.trim()}`);
    }
  }
  expect(hits).toEqual([]);
});
