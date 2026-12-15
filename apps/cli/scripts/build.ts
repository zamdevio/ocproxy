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
  for (const pkg of ['@ocproxy/core', '@ocproxy/proxy']) {
    await $`pnpm --filter ${pkg} build`.cwd(root);
  }
}

// Always rebuild the dashboard so pack/publish/cli:build never ship a stale SPA.
// Pass --no-web to reuse apps/web/dist when iterating on the CLI bundle only.
const skipWeb = process.argv.includes('--no-web');
if (skipWeb && fs.existsSync(path.join(webDist, 'index.html'))) {
  console.log('• reusing existing web dist (--no-web)');
} else {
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
