import { describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';
import { resolveCommand } from './help';
import { buildRegistry } from './registry';
import type { CommandSpec } from './types';

const ROOT = path.join(import.meta.dir, '../../..');

function docsFiles(): string[] {
  const files = [path.join(ROOT, 'README.md'), path.join(ROOT, 'apps/docs/index.md')];
  const docs = path.join(ROOT, 'docs');
  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.md')) files.push(full);
    }
  };
  walk(docs);
  return files;
}

function shellSegments(line: string): string[] {
  const trimmed = line.trim().replace(/^\$\s+/, '');
  if (!trimmed || trimmed.startsWith('#')) return [];
  return trimmed
    .split(/\s*(?:&&|\|\||;|\|)\s*/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function invocations(source: string): Array<{ command: string; block: boolean }> {
  const out: Array<{ command: string; block: boolean }> = [];
  const fence = /^```[^\n]*\n([\s\S]*?)^```\s*$/gm;
  for (const match of source.matchAll(fence)) {
    for (const line of (match[1] ?? '').split('\n')) {
      for (const segment of shellSegments(line)) {
        if (/^ocproxy(?:\s|$)/.test(segment)) out.push({ command: segment, block: true });
      }
    }
  }
  for (const match of source.matchAll(/`([^`\n]+)`/g)) {
    const text = (match[1] ?? '').trim();
    if (/^ocproxy(?:\s|$)/.test(text)) out.push({ command: text, block: false });
  }
  return out;
}

function firstProblem(root: CommandSpec, command: string, block: boolean): string | null {
  const tokens = command
    .replace(/^ocproxy\s*/, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (tokens.length === 0) return null;
  const first = tokens[0] ?? '';
  if (first.startsWith('-')) return null;
  const head = root.commands?.find((cmd) => cmd.name === first);
  if (!head) return block ? `unknown command '${first}'` : null;
  if (first === 'help' || first === 'version') return null;
  let spec: CommandSpec = head;
  let index = 1;
  while (index < tokens.length) {
    const next = tokens[index] ?? '';
    const child = spec.commands?.find((cmd) => cmd.name === next);
    if (!child) break;
    spec = child;
    index++;
  }
  if (spec.commands?.length && index === 1) {
    const next = tokens[index] ?? '';
    const syntaxLabel = next.includes('|');
    if (!syntaxLabel && (!next || !next.startsWith('-'))) {
      if (block || first === 'doctor' || first === 'pair') return `bare command group '${first}' (use a subcommand)`;
    }
  }
  if (!resolveCommand(root, tokens.slice(0, 1))) return `unresolved '${first}'`;
  return null;
}

describe('documented CLI commands', () => {
  test('every ocproxy command in README and docs exists in the command registry', () => {
    const root = buildRegistry();
    const failures: string[] = [];
    for (const file of docsFiles()) {
      const source = fs.readFileSync(file, 'utf8');
      for (const { command, block } of invocations(source)) {
        const problem = firstProblem(root, command, block);
        if (problem) failures.push(`${path.relative(ROOT, file)}: ${problem} in \`${command}\``);
      }
    }
    expect(failures).toEqual([]);
  });
});
