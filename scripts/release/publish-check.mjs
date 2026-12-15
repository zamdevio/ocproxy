#!/usr/bin/env node
/**
 * Build the CLI package and confirm the tarball is ready to publish.
 * Does not publish.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const cliDir = path.join(root, 'apps/cli');

function run(command, args, cwd = root) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run('pnpm', ['versions:verify']);
run('pnpm', ['build']);

const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-pack-'));
run('npm', ['pack', '--ignore-scripts', '--pack-destination', dest], cliDir);

const tarball = fs.readdirSync(dest).find((name) => name.endsWith('.tgz'));
if (!tarball) {
  console.error('npm pack did not write a tarball');
  process.exit(1);
}

const listed = spawnSync('tar', ['-tzf', path.join(dest, tarball)], { encoding: 'utf8' });
if (listed.status !== 0) {
  console.error(listed.stderr || 'could not read the package tarball');
  process.exit(1);
}
const files = listed.stdout.split('\n').filter(Boolean);
const required = [
  'package/package.json',
  'package/dist/cli.js',
  'package/dist/web/index.html',
  'package/dist/web/theme.js',
  'package/LICENSE',
  'package/README.md',
];
const missing = required.filter((name) => !files.includes(name));
const extra = files.filter((name) => !name.startsWith('package/dist/') && !required.includes(name));
if (missing.length > 0 || extra.length > 0) {
  if (missing.length > 0) console.error(`missing from the tarball: ${missing.join(', ')}`);
  if (extra.length > 0) console.error(`unexpected files in the tarball: ${extra.join(', ')}`);
  process.exit(1);
}

const manifest = spawnSync('tar', ['-xOf', path.join(dest, tarball), 'package/package.json'], { encoding: 'utf8' });
const pkg = JSON.parse(manifest.stdout);
if (pkg.name !== '@zamdevio/ocproxy') {
  console.error(`unexpected package name ${pkg.name}`);
  process.exit(1);
}
if (pkg.private) {
  console.error('the CLI package is marked private');
  process.exit(1);
}
const deps = { ...(pkg.dependencies ?? {}), ...(pkg.optionalDependencies ?? {}) };
if (Object.keys(deps).length > 0) {
  console.error(`published package should not install runtime dependencies: ${Object.keys(deps).join(', ')}`);
  process.exit(1);
}

const cli = spawnSync('tar', ['-xOf', path.join(dest, tarball), 'package/dist/cli.js'], { encoding: 'utf8' });
if (!cli.stdout.startsWith('#!/usr/bin/env bun')) {
  console.error('dist/cli.js is missing the bun shebang');
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
console.log(`publish check passed for ${pkg.name}@${pkg.version}`);
console.log('publish with: cd apps/cli && npm publish --access public');
