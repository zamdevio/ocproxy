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

const CLI_SRC = import.meta.dir;
const GLOBAL_FLAGS = new Set(['json', 'verbose', 'quiet', 'help', 'config', 'h', 'j', 'v', 'q']);
const FLAG_SOURCE_FILES = [
  ...fsSync
    .readdirSync(path.join(CLI_SRC, 'commands'))
    .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
    .map((name) => path.join('commands', name)),
  'server.ts',
  path.join('service', 'services.ts'),
  path.join('control', 'session.ts'),
];

function flagReads(source: string): Set<string> {
  const used = new Set<string>();
  const aliases = ['ctx.flags'];
  for (const match of source.matchAll(/\b(?:const|let)\s+([A-Za-z_][A-Za-z0-9_]*)\s*=\s*ctx\.flags\s*;/g)) {
    if (match[1]) aliases.push(match[1]);
  }
  for (const alias of aliases) {
    const escaped = alias.replace('.', '\\.');
    for (const match of source.matchAll(new RegExp(`${escaped}\\[['"]([^'"]+)['"]\\]`, 'g'))) used.add(match[1] ?? '');
    for (const match of source.matchAll(new RegExp(`${escaped}\\.([A-Za-z][A-Za-z0-9_]*)`, 'g')))
      used.add(match[1] ?? '');
  }
  for (const match of source.matchAll(/limitFlag\(\s*(?:ctx,\s*)?['"]([^'"]+)['"]/g)) used.add(match[1] ?? '');
  for (const match of source.matchAll(
    /\[\s*((?:['"][^'"]+['"]\s*,\s*)+['"][^'"]+['"])\s*\]\.(?:some|filter|map)\([^)]*flags\[/g,
  )) {
    for (const flag of match[1]?.matchAll(/['"]([^'"]+)['"]/g) ?? []) used.add(flag[1] ?? '');
  }
  for (const match of source.matchAll(/SET_FLAGS[\s\S]*?=\s*\[([\s\S]*?)\];/g)) {
    for (const flag of match[1]?.matchAll(/\[['"]([^'"]+)['"]/g) ?? []) used.add(flag[1] ?? '');
  }
  return used;
}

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
  for (const file of FLAG_SOURCE_FILES) {
    const source = fsSync.readFileSync(path.join(CLI_SRC, file), 'utf8');
    for (const flag of flagReads(source)) {
      if (!flag || GLOBAL_FLAGS.has(flag) || flag.length < 2) continue;
      const long = `--${flag}`;
      if (!allHelp.includes(long)) missing.push(`${file.replace(/\.ts$/, '')}: ${long}`);
    }
  }
  expect(missing).toEqual([]);
});

test('provider add and set list --default-model', () => {
  for (const command of ['provider add', 'provider set'] as const) {
    const target = resolveCommand(root, command.split(' '));
    const rendered = normalizeHelp(renderHelp(root, target ?? undefined));
    expect(rendered).toContain('--default-model');
  }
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
