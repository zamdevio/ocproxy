import { spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';

const DEMO_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(DEMO_DIR, '..', '..');
const CLI = path.join(REPO_ROOT, 'apps/cli/dist/cli.js');
const WORK = path.join(DEMO_DIR, '.work');
const SCREENSHOTS = path.join(WORK, 'screenshots');

const PAGES: Array<[name: string, hash: string]> = [
  ['overview', '#/'],
  ['providers', '#/providers'],
  ['models', '#/models'],
  ['tokens', '#/tokens'],
  ['policies', '#/policies'],
  ['playground', '#/playground'],
  ['usage', '#/usage'],
];

const TRAFFIC: Array<[name: string, count: number]> = [
  ['demo-laptop', 22],
  ['worker-1', 7],
  ['ci-bot', 8],
];

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

export function findChrome(): string {
  const explicit = process.env.CHROME_PATH || process.env.CHROME;
  if (explicit) return explicit;
  for (const candidate of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser']) {
    const found = Bun.which(candidate);
    if (found) return found;
  }
  throw new Error('Chrome/Chromium not found. Set CHROME_PATH to a headless-capable Chrome binary.');
}

async function waitFor(url: string, label: string, timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastError = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = String(err);
    }
    await Bun.sleep(150);
  }
  throw new Error(`${label} did not become ready at ${url}: ${lastError}`);
}

function runChrome(chrome: string, args: string[]): void {
  const result = spawnSync(chrome, args, { encoding: 'utf8', timeout: 35_000 });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`Chrome screenshot failed (${result.status})\n${(result.stderr || '').slice(-800)}`);
  }
}

function hashFile(file: string): string {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

export async function captureScreenshots(): Promise<{ dark: string; light: string }> {
  if (!fs.existsSync(CLI)) throw new Error(`Built CLI missing at ${CLI}. Run pnpm build first.`);
  const chrome = findChrome();
  const port = await freePort();
  const providerPort = await freePort();
  const home = path.join(WORK, 'demo-home');
  fs.rmSync(home, { recursive: true, force: true });
  fs.rmSync(SCREENSHOTS, { recursive: true, force: true });
  fs.mkdirSync(SCREENSHOTS, { recursive: true });

  const seed = spawnSync(
    process.execPath,
    [
      path.join(DEMO_DIR, 'scripts/seed.ts'),
      '--clean',
      '--port',
      String(port),
      '--provider-port',
      String(providerPort),
    ],
    { encoding: 'utf8', env: { ...process.env, OCPROXY_HOME: home } },
  );
  if (seed.status !== 0) throw new Error(`seed failed:\n${seed.stderr || seed.stdout}`);
  const info = JSON.parse(fs.readFileSync(path.join(home, 'demo-info.json'), 'utf8')) as {
    tokens: Record<string, string>;
  };

  const provider = Bun.spawn([process.execPath, path.join(DEMO_DIR, 'scripts/fake-provider.ts')], {
    env: { ...process.env, DEMO_PROVIDER_PORT: String(providerPort) },
    stdout: 'ignore',
    stderr: 'ignore',
  });
  const service = Bun.spawn(
    [process.execPath, CLI, 'service', 'start', '--fg', '--port', String(port), '--host', '127.0.0.1'],
    { env: { ...process.env, OCPROXY_HOME: home }, stdout: 'ignore', stderr: 'ignore' },
  );

  try {
    await waitFor(`http://127.0.0.1:${providerPort}/health`, 'fake provider');
    await waitFor(`http://127.0.0.1:${port}/health`, 'ocproxy demo server');

    const mint = spawnSync(process.execPath, [CLI, 'pair', 'token', '--new', '--json'], {
      encoding: 'utf8',
      env: { ...process.env, OCPROXY_HOME: home },
    });
    if (mint.status !== 0) throw new Error(`pair token failed:\n${mint.stderr || mint.stdout}`);
    const token = (JSON.parse(mint.stdout) as { data: { token: string } }).data.token;

    for (const [name, count] of TRAFFIC) {
      const apiToken = info.tokens[name];
      if (!apiToken) throw new Error(`missing seeded token for ${name}`);
      for (let i = 0; i < count; i += 1) {
        const res = await fetch(`http://127.0.0.1:${port}/v1/chat/completions`, {
          method: 'POST',
          headers: { authorization: `Bearer ${apiToken}`, 'content-type': 'application/json' },
          body: JSON.stringify({
            model: 'demo-chat',
            messages: [{ role: 'user', content: `Demo request ${i + 1} from ${name}: explain proxy routing.` }],
          }),
        });
        if (!res.ok) throw new Error(`demo traffic request failed for ${name}: HTTP ${res.status}`);
        await res.arrayBuffer();
      }
    }

    const outputs = { dark: path.join(SCREENSHOTS, 'dark'), light: path.join(SCREENSHOTS, 'light') };
    for (const [theme, dir] of Object.entries(outputs)) {
      fs.mkdirSync(dir, { recursive: true });
      const profile = path.join(WORK, `chrome-${theme}`);
      fs.rmSync(profile, { recursive: true, force: true });
      const common = [
        '--headless=new',
        '--no-sandbox',
        '--disable-gpu',
        '--hide-scrollbars',
        '--window-size=1600,900',
        `--user-data-dir=${profile}`,
        '--virtual-time-budget=6500',
        ...(theme === 'dark' ? ['--force-dark-mode'] : []),
      ];
      const loginShot = path.join(dir, '_login.png');
      runChrome(chrome, [
        ...common,
        '--virtual-time-budget=6000',
        `--screenshot=${loginShot}`,
        `http://127.0.0.1:${port}/?token=${token}`,
      ]);
      for (const [name, hash] of PAGES) {
        const out = path.join(dir, `${name}.png`);
        runChrome(chrome, [...common, `--screenshot=${out}`, `http://127.0.0.1:${port}/${hash}`]);
        if (!fs.existsSync(out) || fs.statSync(out).size < 10_000) {
          throw new Error(`screenshot too small or missing: ${out}`);
        }
      }
      fs.rmSync(loginShot, { force: true });
    }

    for (const [name] of PAGES) {
      if (hashFile(path.join(outputs.dark, `${name}.png`)) === hashFile(path.join(outputs.light, `${name}.png`))) {
        throw new Error(`dark and light screenshots are identical for ${name}`);
      }
    }
    console.log(`screenshots captured: ${path.relative(REPO_ROOT, SCREENSHOTS)} ({dark,light} x ${PAGES.length})`);
    return outputs;
  } finally {
    provider.kill();
    service.kill();
    await Promise.allSettled([provider.exited, service.exited]);
    fs.rmSync(home, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  await captureScreenshots();
}
