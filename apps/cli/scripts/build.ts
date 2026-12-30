#!/usr/bin/env bun
import fs from 'node:fs';
import path from 'node:path';
// Prebuild the dashboard, bundle the CLI, and ship the web assets next to it.

const root = path.resolve(import.meta.dir, '../../..');
const cliDir = path.join(root, 'apps/cli');
const webDist = path.join(root, 'apps/web/dist');
const outDir = path.join(cliDir, 'dist');

if (process.argv.includes('-h') || process.argv.includes('--help')) {
  console.log(`Usage:
  bun apps/cli/scripts/build.ts [options]
  bun run scripts/build.ts [options]

Build the CLI package: compile workspace deps, rebuild the dashboard, bundle
apps/cli/src/index.ts to dist/cli.js, and copy the web assets next to it.

Options:
  --no-web     Reuse apps/web/dist when dist/index.html already exists.
               Use this when iterating on the CLI bundle only. If the web
               dist is missing, the dashboard is still built.
  --no-deps    Skip building @ocproxy/core and @ocproxy/proxy
  -h, --help   Show help`);
  process.exit(0);
}

/** Inherit stdio so child builds keep TTY color. Bun `$` pipes and strips it. */
async function run(argv: string[], cwd: string): Promise<void> {
  const proc = Bun.spawn(argv, {
    cwd,
    stdin: 'inherit',
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const exitCode = await proc.exited;
  if (exitCode !== 0) process.exit(exitCode ?? 1);
}

if (!process.argv.includes('--no-deps')) {
  console.log('• building workspace dependencies');
  for (const pkg of ['@ocproxy/core', '@ocproxy/proxy']) {
    await run(['pnpm', '--filter', pkg, 'build'], root);
  }
}

// Always rebuild the dashboard so pack/publish/cli:build never ship a stale SPA.
// Pass --no-web to reuse apps/web/dist when iterating on the CLI bundle only.
const skipWeb = process.argv.includes('--no-web');
if (skipWeb && fs.existsSync(path.join(webDist, 'index.html'))) {
  console.log('• reusing existing web dist (--no-web)');
} else {
  console.log('• building web');
  await run(['pnpm', '--filter', '@ocproxy/web', 'build'], root);
}

console.log('• bundling cli');
await run(['bun', 'build', 'src/index.ts', '--target', 'bun', '--outfile', 'dist/cli.js'], cliDir);

console.log('• copying web assets');
fs.rmSync(path.join(outDir, 'web'), { recursive: true, force: true });
fs.cpSync(webDist, path.join(outDir, 'web'), { recursive: true });

// npm package metadata files must live next to the package
fs.copyFileSync(path.join(root, 'LICENSE'), path.join(cliDir, 'LICENSE'));
fs.copyFileSync(path.join(root, 'README.md'), path.join(cliDir, 'README.md'));

console.log(`✓ ${path.join(outDir, 'cli.js')}`);
