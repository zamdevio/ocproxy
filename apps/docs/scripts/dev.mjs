// Dev loop: sync once, start VitePress, re-sync when docs/ or README changes.
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const repoRoot = path.resolve(import.meta.dirname, '..', '..', '..');
const here = path.resolve(import.meta.dirname, '..');

function sync() {
  const result = spawnSync(process.execPath, [path.join(here, 'scripts', 'sync.js')], { stdio: 'inherit' });
  if (result.status !== 0) process.exitCode = result.status ?? 1;
  const llms = spawnSync(process.execPath, [path.join(here, 'scripts', 'llms.mjs')], { stdio: 'inherit' });
  if (llms.status !== 0) process.exitCode = llms.status ?? 1;
}

sync();
let timer;
for (const dir of [path.join(repoRoot, 'docs')]) {
  fs.watch(dir, () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 150);
  });
}
const readme = path.join(repoRoot, 'README.md');
if (fs.existsSync(readme)) {
  fs.watch(readme, () => {
    clearTimeout(timer);
    timer = setTimeout(sync, 150);
  });
}

const vitepress = spawn('pnpm', ['exec', 'vitepress', 'dev'], { cwd: here, stdio: 'inherit' });
vitepress.on('exit', (code) => process.exit(code ?? 0));
