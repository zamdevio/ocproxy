#!/usr/bin/env bun
import fs from 'node:fs';
import path from 'node:path';
// Prebuild the dashboard, bundle the CLI, and ship the web assets next to it.
import { $ } from 'bun';

const root = path.resolve(import.meta.dir, '../../..');
const cliDir = path.join(root, 'apps/cli');
const webDist = path.join(root, 'apps/web/dist');
const outDir = path.join(cliDir, 'dist');

if (!process.argv.includes('--no-deps')) {
  console.log('• building workspace dependencies');
  for (const pkg of ['@ocproxy/core', '@ocproxy/proxy', '@ocproxy/expose']) {
    await $`pnpm --filter ${pkg} build`.cwd(root);
  }
}

const forceWeb = process.argv.includes('--web');
if (forceWeb || !fs.existsSync(path.join(webDist, 'index.html'))) {
  console.log('• building web');
  await $`pnpm --filter @ocproxy/web build`.cwd(root);
}

console.log('• bundling cli');
await $`bun build src/index.ts --target bun --outfile dist/cli.js`.cwd(cliDir);

console.log('• copying web assets');
fs.rmSync(path.join(outDir, 'web'), { recursive: true, force: true });
fs.cpSync(webDist, path.join(outDir, 'web'), { recursive: true });

// npm package metadata files must live next to the package
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(cliDir, 'LICENSE'));
fs.copyFileSync(path.join(root, 'README.md'), path.join(cliDir, 'README.md'));

console.log(`✓ ${path.join(outDir, 'cli.js')}`);
