import { expect, test } from 'bun:test';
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
    const rendered = `${renderHelp(root, target?.path.length ? target : undefined)}\n`;
    const file = path.join(SNAPSHOT_DIR, `${entry.path.join('_') || 'root'}.txt`);
    if (UPDATE || !fs.existsSync(file)) {
      fs.mkdirSync(SNAPSHOT_DIR, { recursive: true });
      fs.writeFileSync(file, rendered);
      return;
    }
    // Git may check the snapshots out with CRLF on Windows; the renderer is LF.
    expect(rendered).toBe(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
  });
}
