// Mirror the repo's markdown into the VitePress site. The repo stays the
// source of truth: docs/*.md become content/*.md (generated, gitignored) and
// relative .md links are rewritten to the site's clean URLs.
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const docsDir = path.join(repoRoot, 'docs');
const outDir = path.resolve(import.meta.dirname, '..', 'content');

function fixLinks(text, fileRel) {
  // Resolve links relative to the file they appear in, then map to clean site URLs.
  const dir = path.posix.dirname(fileRel.replace(/\\/g, '/'));
  return text.replace(/\]\((?!https?:\/\/|#|\/)([^)#\s]+)\.md(#?[^)\s]*)\)/g, (_, target, hash = '') => {
    const joined = dir === '.' ? target : path.posix.join(dir, target);
    const resolved = path.posix
      .normalize(joined)
      .replace(/^\.\//, '')
      .replace(/^(\.\.\/)+/, '');
    return `](/${resolved}${hash})`;
  });
}

function write(target, text, fileRel) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, fixLinks(text, fileRel));
}

function syncDir(source, relative = '') {
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) {
      syncDir(path.join(source, entry.name), next);
      continue;
    }
    // The home page (apps/docs/index.md) is the site overview; skip docs/index.md.
    if (!entry.name.endsWith('.md') || next === 'index.md') continue;
    const fileRel = next.replace(/\\/g, '/');
    write(path.join(outDir, next), fs.readFileSync(path.join(source, entry.name), 'utf8'), fileRel);
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
syncDir(docsDir);

console.log('synced files into apps/docs/content');
