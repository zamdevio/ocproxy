// Generate public/llms.txt and public/llms-full.txt from docs/*.md.
// docs/ is the source of truth; run this before the VitePress build.
import fs from 'node:fs';
import path from 'node:path';

const here = path.resolve(import.meta.dirname, '..');
const repoRoot = path.resolve(here, '..', '..');
const docsDir = path.join(repoRoot, 'docs');
const publicDir = path.join(here, 'public');
const siteUrl = 'https://theocproxy.pages.dev';

const order = [
  'install.md',
  'quick-start.md',
  'guides/providers.md',
  'guides/protocol-translation.md',
  'guides/clients.md',
  'guides/tokens.md',
  'guides/pairing.md',
  'guides/exposure.md',
  'guides/nodes.md',
  'guides/playground.md',
  'guides/backup.md',
  'guides/service.md',
  'guides/session-affinity.md',
  'cli.md',
  'configuration.md',
  'dashboard.md',
  'endpoints.md',
  'index.md',
];

function walk(dir, relative = '') {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const next = path.join(relative, entry.name);
    if (entry.isDirectory()) out.push(...walk(path.join(dir, entry.name), next));
    else if (entry.name.endsWith('.md')) out.push(next.replace(/\\/g, '/'));
  }
  return out;
}

const all = walk(docsDir);
const listed = order.filter((rel) => all.includes(rel));
const rest = all.filter((rel) => !listed.includes(rel)).sort();
const files = [...listed, ...rest];

function urlFor(rel) {
  const clean = rel.replace(/\.md$/, '').replace(/(^|\/)index$/, '');
  return clean ? `${siteUrl}/${clean}` : `${siteUrl}/`;
}

function fixLinks(text, rel) {
  const dir = path.posix.dirname(rel);
  return text.replace(/\]\((?!https?:\/\/|#|\/)([^)#\s]+)\.md(#?[^)\s]*)\)/g, (_, target, hash = '') => {
    const joined = dir === '.' ? target : path.posix.join(dir, target);
    const resolved = path.posix
      .normalize(joined)
      .replace(/^\.\//, '')
      .replace(/^(\.\.\/)+/, '');
    return `](${urlFor(resolved)}${hash})`;
  });
}

function titleOf(text, fallback) {
  return text.match(/^#\s+(.+)$/m)?.[1]?.trim() ?? fallback;
}

function summaryOf(text) {
  const lines = text.split('\n');
  const start = lines.findIndex((line) => /^#\s+/.test(line));
  for (const line of lines.slice(start + 1)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('```') || trimmed.startsWith('|')) continue;
    return trimmed.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1');
  }
  return '';
}

const docs = files.map((rel) => {
  const raw = fs.readFileSync(path.join(docsDir, rel), 'utf8').replace(/\r\n/g, '\n');
  return { rel, raw, text: fixLinks(raw, rel) };
});

const llms = [
  '# ocproxy',
  '',
  '> Local multi-provider proxy gateway for coding agents. API tokens, policies, protocol translation, provider-first node mesh on `/v1`, Tailscale, cloudflared tunnels, and a private dashboard share one service (default `127.0.0.1:7410`).',
  '',
  `Canonical docs: ${siteUrl}/`,
  '',
  '## Docs',
  '',
  ...docs.map((doc) => {
    const title = titleOf(doc.raw, doc.rel);
    const summary = summaryOf(doc.raw);
    return `- [${title}](${urlFor(doc.rel)})${summary ? `: ${summary}` : ''}`;
  }),
  '',
  '## Optional',
  '',
  `- [llms-full.txt](${siteUrl}/llms-full.txt): full documentation concatenated from docs/`,
  '- [GitHub](https://github.com/zamdevio/ocproxy): source and releases',
  '',
].join('\n');

const full = [
  '# ocproxy (full)',
  '',
  '> Full documentation generated from docs/ in the ocproxy repository.',
  '',
  `Site: ${siteUrl}/`,
  'Repo: https://github.com/zamdevio/ocproxy',
  '',
  ...docs.flatMap((doc) => [
    `# ${titleOf(doc.raw, doc.rel)}`,
    '',
    `Source: ${urlFor(doc.rel)}`,
    '',
    doc.text.trim(),
    '',
  ]),
].join('\n');

fs.mkdirSync(publicDir, { recursive: true });
fs.writeFileSync(path.join(publicDir, 'llms.txt'), llms);
fs.writeFileSync(path.join(publicDir, 'llms-full.txt'), full);
console.log('generated llms.txt and llms-full.txt from docs/');
