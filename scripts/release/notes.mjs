#!/usr/bin/env node
/**
 * Build GitHub release notes for a version tag.
 *
 * scripts/release/note.txt is used only when its version line matches the
 * tag and its body is not the same text as the previous release. Otherwise
 * the notes are generated from the commits since that release.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const notePath = path.join(root, 'scripts/release/note.txt');

function arg(name, fallback = '') {
  const index = process.argv.indexOf(name);
  if (index === -1 || index === process.argv.length - 1) return fallback;
  return process.argv[index + 1];
}

function run(command, args) {
  return spawnSync(command, args, { cwd: root, encoding: 'utf8' });
}

function normalize(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .trim();
}

function versionOf(tag) {
  return tag.replace(/^v/, '');
}

function previousRelease(currentTag) {
  const listed = run('gh', ['release', 'list', '--limit', '30', '--json', 'tagName,isDraft']);
  if (listed.status !== 0) return null;
  let releases = [];
  try {
    releases = JSON.parse(listed.stdout || '[]');
  } catch {
    return null;
  }
  const previous = releases.find((item) => item.tagName && item.tagName !== currentTag && !item.isDraft);
  if (!previous) return null;
  const viewed = run('gh', ['release', 'view', previous.tagName, '--json', 'body,tagName']);
  if (viewed.status !== 0) return { tagName: previous.tagName, body: '' };
  try {
    const data = JSON.parse(viewed.stdout || '{}');
    return { tagName: previous.tagName, body: String(data.body ?? '') };
  } catch {
    return { tagName: previous.tagName, body: '' };
  }
}

function handwritten(version, previousBody) {
  if (!fs.existsSync(notePath)) return { text: '', reason: 'note.txt is missing' };
  const raw = fs.readFileSync(notePath, 'utf8').replace(/\r\n/g, '\n');
  const lines = raw.split('\n');
  const header = lines.find((line) => line.trim()) ?? '';
  const match = header.trim().match(/^version:\s*v?(\S+)\s*$/i);
  if (!match) return { text: '', reason: 'note.txt has no version line' };
  if (match[1] !== version) return { text: '', reason: `note.txt is for ${match[1]}, not ${version}` };
  const body = normalize(lines.slice(lines.indexOf(header) + 1).join('\n'));
  if (!body) return { text: '', reason: 'note.txt is empty' };
  if (previousBody && normalize(previousBody).includes(body)) {
    return { text: '', reason: 'note.txt repeats the previous release notes' };
  }
  return { text: body, reason: '' };
}

function previousTag(currentTag) {
  const tags = run('git', ['tag', '--list', 'v*', '--sort=-v:refname']);
  if (tags.status !== 0) return '';
  return (
    tags.stdout
      .split('\n')
      .map((line) => line.trim())
      .find((tag) => tag && tag !== currentTag) ?? ''
  );
}

function commitsSince(currentTag) {
  const previous = previousTag(currentTag);
  const args = previous
    ? ['log', `${previous}..HEAD`, '--no-merges', '--pretty=format:%s']
    : ['log', '-25', '--no-merges', '--pretty=format:%s'];
  const logged = run('git', args);
  if (logged.status !== 0) return [];
  return logged.stdout
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

const COMMIT_SECTIONS = [
  ['Changes', '✨', ['feat']],
  ['Fixes', '🐛', ['fix']],
  ['Performance', '⚡', ['perf']],
  ['Documentation', '📝', ['docs']],
  ['Tests', '🧪', ['test']],
  ['Maintenance', '🔧', ['chore', 'ci', 'refactor', 'build']],
  ['Other', '📦', []],
];

function groupCommits(subjects) {
  const groups = new Map(COMMIT_SECTIONS.map(([title]) => [title, []]));
  for (const subject of subjects) {
    const kind = subject.match(/^(\w+)(?:\([^)]+\))?!?:/)?.[1] ?? '';
    const text = subject.replace(/^(\w+)(?:\([^)]+\))?!?:\s*/, '');
    const section = COMMIT_SECTIONS.find(([, , kinds]) => kinds.includes(kind))?.[0] ?? 'Other';
    if (section === 'Other') groups.get('Other').push(subject);
    else groups.get(section).push(text);
  }
  return groups;
}

function renderChanges(subjects) {
  if (subjects.length === 0) return 'No commit summary is available for this tag.';
  const groups = groupCommits(subjects);
  const parts = [];
  for (const [title, emoji] of COMMIT_SECTIONS) {
    const items = groups.get(title) ?? [];
    if (items.length === 0) continue;
    parts.push(`## ${emoji} ${title}`, '', ...items.map((item) => `- ${item}`), '');
  }
  return parts.join('\n').trim();
}

function render(tag) {
  const version = versionOf(tag);
  const previous = previousRelease(tag);
  const note = handwritten(version, previous?.body ?? '');
  if (note.reason) console.error(`release notes: ${note.reason}; using generated notes`);
  const intro = note.text ? note.text : `Release ${version} of ocproxy.`;
  const changes = renderChanges(commitsSince(tag));
  return [
    `## ocproxy ${version}`,
    '',
    intro,
    '',
    changes,
    '',
    '## 📥 Install',
    '',
    'Download the installer for this release, read it, then run it.',
    '',
    'Linux and macOS:',
    '',
    '```bash',
    `curl -fsSLO https://github.com/zamdevio/ocproxy/releases/download/${tag}/install.sh`,
    'less install.sh',
    'bash install.sh',
    '```',
    '',
    'Windows PowerShell:',
    '',
    '```powershell',
    `Invoke-WebRequest https://github.com/zamdevio/ocproxy/releases/download/${tag}/install.ps1 -OutFile install.ps1`,
    'notepad install.ps1',
    'powershell -ExecutionPolicy Bypass -File .\\install.ps1',
    '```',
    '',
    'The script defaults to this release tag. Use `--version` / `-Version` to pick another release, or `--dry-run` / `-WhatIf` to preview the download. The archives contain the compiled binary and the dashboard files. `SHA256SUMS` lists the archive and installer checksums.',
    '',
    'Package install:',
    '',
    '```bash',
    'pnpm add -g @zamdevio/ocproxy',
    '```',
    '',
    'Docs: https://theocproxy.pages.dev/',
    '',
  ].join('\n');
}

const tag = arg('--tag', process.env.GITHUB_REF_NAME || '');
const out = arg('--out', '');
if (!tag) {
  console.error('usage: node scripts/release/notes.mjs --tag v0.1.0 [--out notes.md]');
  process.exit(1);
}
const text = render(tag);
if (out) fs.writeFileSync(path.resolve(out), text);
else process.stdout.write(text);
