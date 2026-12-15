#!/usr/bin/env node
/**
 * Keep release versions aligned.
 *
 * Source of truth for --sync: root package.json version.
 *
 *   node scripts/release/sync.mjs --sync
 *   node scripts/release/sync.mjs --verify
 *   node scripts/release/sync.mjs --up 0.1.1
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const PACKAGE_PATHS = [
  'package.json',
  'apps/cli/package.json',
  'apps/web/package.json',
  'apps/docs/package.json',
  'packages/core/package.json',
  'packages/proxy/package.json',
];

const VERSION_FILE = 'packages/core/src/version.ts';

function readJson(rel) {
  return JSON.parse(readFileSync(path.join(root, rel), 'utf8'));
}

function writeJson(rel, value) {
  writeFileSync(path.join(root, rel), `${JSON.stringify(value, null, 2)}\n`);
}

/** JSON.stringify expands short arrays; biome wants them compact — format after bump. */
function formatPackageJsonFiles() {
  const result = spawnSync('pnpm', ['exec', 'biome', 'check', '--write', ...PACKAGE_PATHS], {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.status !== 0) {
    process.stderr.write(result.stdout ?? '');
    process.stderr.write(result.stderr ?? '');
    process.exit(result.status ?? 1);
  }
}

function currentVersions() {
  return PACKAGE_PATHS.map((rel) => ({ rel, version: readJson(rel).version }));
}

function sourceVersion() {
  const match = readFileSync(path.join(root, VERSION_FILE), 'utf8').match(/VERSION = '([^']+)'/);
  return match?.[1] ?? '';
}

function setVersion(version) {
  for (const rel of PACKAGE_PATHS) {
    const json = readJson(rel);
    json.version = version;
    writeJson(rel, json);
  }
  const file = path.join(root, VERSION_FILE);
  const text = readFileSync(file, 'utf8').replace(/VERSION = '[^']+'/, `VERSION = '${version}'`);
  writeFileSync(file, text);
  formatPackageJsonFiles();
}

function verify() {
  const expected = readJson('package.json').version;
  const mismatches = currentVersions().filter((item) => item.version !== expected);
  const source = sourceVersion();
  if (source !== expected) mismatches.push({ rel: VERSION_FILE, version: source });
  const tag = process.env.GITHUB_REF_NAME;
  if (tag?.startsWith('v') && tag.slice(1) !== expected) {
    mismatches.push({ rel: 'git tag', version: tag });
  }
  if (mismatches.length > 0) {
    for (const item of mismatches) {
      console.error(`${item.rel} is ${item.version}, expected ${expected}`);
    }
    process.exit(1);
  }
  console.log(`versions match ${expected}`);
}

const args = process.argv.slice(2);
if (args.includes('--up')) {
  const next = args[args.indexOf('--up') + 1];
  if (!next || !/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(next)) {
    console.error('usage: versions:up -- <version>');
    process.exit(2);
  }
  setVersion(next);
  console.log(`versions set to ${next}`);
} else if (args.includes('--sync')) {
  const version = readJson('package.json').version;
  setVersion(version);
  console.log(`versions synced to ${version}`);
} else if (args.includes('--verify')) {
  verify();
} else {
  console.error('usage: --sync | --verify | --up <version>');
  process.exit(2);
}
