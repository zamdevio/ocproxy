// Mirror the repo's markdown into the VitePress site. The repo stays the
// source of truth: docs/*.md become content/*.md (generated, gitignored) and
// relative .md links are rewritten to the site's clean URLs.
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const docsDir = path.join(repoRoot, 'docs');
const outDir = path.resolve(import.meta.dirname, '..', 'content');

function fixLinks(text) {
  // [label](./other.md) and [label](other.md#anchor) -> /content/other#anchor
  // (never touches absolute URLs)
  return text
    .replace(/\]\(\.\/([^)#\s]+)\.md(#?[^)\s]*)\)/g, '](/content/$1$2)')
    .replace(/\]\((?!https?:\/\/)([^/)#\s][^)#\s]*)\.md(#?[^)\s]*)\)/g, '](/content/$1$2)');
}

function write(target, text) {
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, fixLinks(text));
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const file of fs.readdirSync(docsDir).filter((name) => name.endsWith('.md'))) {
  write(path.join(outDir, file), fs.readFileSync(path.join(docsDir, file), 'utf8'));
}

const githubUrl = (rel) =>
  `https://github.com/zamdevio/ocproxy/${rel.endsWith('/') ? 'tree' : 'blob'}/main/${rel.replace(/\/$/, '')}`;
const readme = path.join(repoRoot, 'README.md');
if (fs.existsSync(readme)) {
  const text = fs
    .readFileSync(readme, 'utf8')
    // Repo-only files are not on the site: point them at GitHub instead.
    .replace(/\]\(\.\/(LICENSE|maintainer\/[^)]*)\)/g, (_, rel) => `](${githubUrl(rel)})`);
  write(path.join(outDir, 'readme.md'), text);
}

// Images referenced by the synced pages (the README header mark).
const assets = path.join(repoRoot, 'assets');
if (fs.existsSync(assets)) {
  fs.cpSync(assets, path.join(outDir, 'assets'), { recursive: true });
}

console.log(`synced ${fs.readdirSync(outDir).length} pages into apps/docs/content`);
