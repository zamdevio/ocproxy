import { chmodSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dir, '..');
const cli = path.join(root, 'apps', 'cli', 'dist', 'cli.js');
const sandbox = mkdtempSync(path.join(tmpdir(), 'ocproxy-smoke-'));
const env = { ...process.env, OCPROXY_HOME: sandbox };

// A free port, so a developer's running service on the default port doesn't fail the smoke.
const probe = Bun.serve({ port: 0, fetch: () => new Response() });
const port = probe.port;
probe.stop(true);
writeFileSync(path.join(sandbox, 'config.json'), `${JSON.stringify({ port })}\n`);
chmodSync(path.join(sandbox, 'config.json'), 0o600);

let passed = 0;
let failed = 0;

async function step(name: string, args: string[]): Promise<void> {
  const proc = Bun.spawn(['bun', cli, ...args], { env, stdout: 'pipe', stderr: 'pipe' });
  const code = await proc.exited;
  if (code === 0) {
    console.log(`ok  ${name}`);
    passed++;
    return;
  }
  const err = await new Response(proc.stderr).text();
  console.log(`fail  ${name}`);
  console.log(err.trim().split('\n').slice(0, 6).join('\n'));
  failed++;
}

try {
  await step('version', ['version']);
  await step('config path', ['config', 'path']);
  await step('token add', ['token', 'add', 'smoke', '--json']);
  await step('token list', ['token', 'list', '--json']);
  await step('provider list', ['provider', 'list']);
  await step('upstream list alias', ['upstream', 'list']);
  await step('config validate', ['config', 'validate']);
  await step('service start', ['service', 'start', '--remote', 'local']);
  await step('service status', ['service', 'status']);
  await step('pair rotate', ['pair', 'rotate', '--remote', 'local']);
  await step('pair logout', ['pair', 'logout']);
  await step('service status after logout', ['service', 'status']);
  await step('service stop', ['service', 'stop']);
  await step('config export', ['config', 'export']);
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}

console.log(`pass=${passed} fail=${failed}`);
if (failed > 0) process.exit(1);
