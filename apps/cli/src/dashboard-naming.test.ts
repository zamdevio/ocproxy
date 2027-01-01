import { expect, test } from 'bun:test';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(import.meta.dir, '../../web/src');

/** Traffic-direction labels and older route/query names may still say upstream. */
const ALLOWED_EXACT = new Set(['upstreams', 'upstream', 'manage-upstreams']);
const TRAFFIC = /goes upstream|upstream requests|upstream stream|upstream → ocproxy/;

const SCAN_DIRS = ['pages', 'components'];

function walk(dir: string, out: string[]): void {
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    if (fs.statSync(full).isDirectory()) walk(full, out);
    else if (/\.(tsx|html)$/.test(name)) out.push(full);
  }
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1');
}

function isStringStart(source: string, i: number): boolean {
  const quote = source[i];
  if (quote === '"' || quote === '`') return true;
  if (quote !== "'") return false;
  let j = i - 1;
  while (j >= 0 && /\s/.test(source[j] ?? '')) j--;
  if (j < 0) return true;
  return /[=:,([{;!&|?]/.test(source[j] ?? '');
}

function quoted(source: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < source.length; i++) {
    if (!isStringStart(source, i)) continue;
    const quote = source[i] as string;
    let value = '';
    i++;
    while (i < source.length) {
      if (source[i] === '\\') {
        value += source[i] + (source[i + 1] ?? '');
        i += 2;
        continue;
      }
      if (source[i] === quote) break;
      value += source[i];
      i++;
    }
    out.push(value);
  }
  return out;
}

function jsxText(source: string): string[] {
  const out: string[] = [];
  for (const match of source.matchAll(/(?:<\/[\w.-]+>|"\s*>|'\s*>)\s*([^<{]+)</g)) {
    out.push((match[1] ?? '').replace(/\s+/g, ' ').trim());
  }
  return out.filter(Boolean);
}

function visible(chunk: string): string {
  return chunk.replace(/\$\{[^}]*\}/g, '');
}

test('dashboard copy calls the configured target a provider', () => {
  const files: string[] = [path.join(ROOT, 'App.tsx')];
  for (const dir of SCAN_DIRS) walk(path.join(ROOT, dir), files);
  const html = path.join(ROOT, '..', 'index.html');
  if (fs.existsSync(html)) files.push(html);

  const hits: string[] = [];
  for (const file of files) {
    const source = stripComments(fs.readFileSync(file, 'utf8'));
    const rel = path.relative(ROOT, file);
    if (/\bUpstreams?\b/.test(source)) hits.push(`${rel}: capitalized Upstream`);
    for (const chunk of [...quoted(source), ...jsxText(source)]) {
      const text = visible(chunk);
      if (!/\bupstream/i.test(text)) continue;
      if (ALLOWED_EXACT.has(text) || TRAFFIC.test(text)) continue;
      hits.push(`${rel}: ${text}`);
    }
  }
  expect(hits).toEqual([]);
});
