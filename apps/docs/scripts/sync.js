// Mirror the repo's markdown into the VitePress site. The repo stays the
// source of truth: docs/*.md become content/*.md (generated, gitignored) and
// relative .md links are rewritten to the site's clean URLs.
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const docsDir = path.join(repoRoot, 'docs');
const outDir = path.resolve(import.meta.dirname, '..', 'content');

function fixLinks(text, fileRel) {
  // Resolve links relative to the file they appear in, then map to /content/...
  const dir = path.posix.dirname(fileRel.replace(/\\/g, '/'));
  return text.replace(/\]\((?!https?:\/\/|#|\/)([^)#\s]+)\.md(#?[^)\s]*)\)/g, (_, target, hash = '') => {
    const joined = dir === '.' ? target : path.posix.join(dir, target);
    const resolved = path.posix
      .normalize(joined)
      .replace(/^\.\//, '')
      .replace(/^(\.\.\/)+/, '');
    return `](/content/${resolved}${hash})`;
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
    if (!entry.name.endsWith('.md')) continue;
    const fileRel = next.replace(/\\/g, '/');
    write(path.join(outDir, next), fs.readFileSync(path.join(source, entry.name), 'utf8'), fileRel);
  }
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });
syncDir(docsDir);

const githubUrl = (rel) =>
  `https://github.com/zamdevio/ocproxy/${rel.endsWith('/') ? 'tree' : 'blob'}/main/${rel.replace(/\/$/, '')}`;
const readme = path.join(repoRoot, 'README.md');
if (fs.existsSync(readme)) {
  const text = fs
    .readFileSync(readme, 'utf8')
    // Repo-only files are not on the site: point them at GitHub instead.
    .replace(/\]\(\.\/(LICENSE|maintainer\/[^)]*)\)/g, (_, rel) => `](${githubUrl(rel)})`)
    .replace(/\]\(\.\/docs\/([^)#\s]+)\.md(#?[^)\s]*)\)/g, '](/content/$1$2)')
    .replace(/src="\.\/apps\/docs\/public\/opencode\.svg"/g, 'src="/opencode.svg"')
    .replace(/src="https:\/\/theocproxy\.pages\.dev\/opencode\.svg"/g, 'src="/opencode.svg"');
  write(path.join(outDir, 'readme.md'), text, 'readme.md');
}

console.log(`synced ${fs.readdirSync(outDir).length} pages into apps/docs/content`);
