import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const dirs: string[] = [];
const cli = path.join(import.meta.dir, '..', 'index.ts');

function home(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-provider-cli-'));
  dirs.push(dir);
  fs.writeFileSync(
    path.join(dir, 'config.json'),
    `${JSON.stringify({
      upstreams: {
        paid: { type: 'openai-compatible', base_url: 'https://127.0.0.1:1/v1', api_key: 'sk-test' },
      },
    })}\n`,
    { mode: 0o600 },
  );
  return dir;
}

async function run(dir: string, args: string[]): Promise<{ code: number; stdout: string; stderr: string }> {
  const proc = Bun.spawn(['bun', cli, ...args], {
    cwd: dir,
    env: { ...process.env, OCPROXY_HOME: dir },
    stdout: 'pipe',
    stderr: 'pipe',
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, stdout, stderr };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

describe('provider presets (CLI)', () => {
  test('provider presets lists curated entries with base urls', async () => {
    const dir = home();
    const result = await run(dir, ['provider', 'presets', '--json']);
    expect(result.code).toBe(0);
    const body = JSON.parse(result.stdout) as { data?: { presets?: Array<{ id: string; base_url: string }> } };
    const ids = (body.data?.presets ?? []).map((p) => p.id);
    expect(ids).toContain('openai');
    expect(ids).toContain('opencode-go');
  });

  test('provider add --preset bakes base url and type; unknown preset fails cleanly', async () => {
    const dir = home();
    const bad = await run(dir, ['provider', 'add', 'x', '--preset', 'nope', '--json']);
    expect(bad.code).not.toBe(0);
    expect(`${bad.stderr}${bad.stdout}`).toContain("unknown preset 'nope'");

    // Fake upstream speaking the OpenAI wire so the probe can pass.
    const server = Bun.serve({
      port: 0,
      hostname: '127.0.0.1',
      fetch: (req) => {
        const url = new URL(req.url);
        if (url.pathname.endsWith('/models')) {
          return Response.json({ data: [{ id: 'mirror-model' }] });
        }
        return Response.json({
          id: 'x',
          object: 'chat.completion',
          created: 1,
          model: 'mirror-model',
          choices: [{ index: 0, message: { role: 'assistant', content: 'ok' }, finish_reason: 'stop' }],
        });
      },
    });
    try {
      const port = server.port;
      const created = await run(dir, [
        'provider',
        'add',
        'mirror',
        '--preset',
        'venice',
        '--base-url',
        `http://127.0.0.1:${port}/v1`,
        '--api-key',
        'sk-mirror',
        '--json',
      ]);
      expect(created.code).toBe(0);
      expect(created.stdout).toContain('"preset": "venice"');
      const get = await run(dir, ['provider', 'get', 'mirror', '--json']);
      const body = JSON.parse(get.stdout) as { data?: { type?: string; base_url?: string } };
      expect(body.data?.type).toBe('openai-compatible');
      expect(body.data?.base_url).toBe(`http://127.0.0.1:${port}/v1`);
      // The picked format starts untested until the live probe runs.
      const probe = await run(dir, [
        'provider',
        'probe',
        'mirror',
        '--format',
        'openai',
        '--model',
        'mirror-model',
        '--json',
      ]);
      expect(probe.code).toBe(0);
      expect(probe.stdout).toContain('"probe": "passed"');
    } finally {
      server.stop(true);
    }
  });

  test('multi-format preset rejects an unsupported format choice', async () => {
    const dir = home();
    const bad = await run(dir, ['provider', 'add', 'go1', '--preset', 'opencode-go', '--format', 'gemini', '--json']);
    expect(bad.code).not.toBe(0);
    expect(`${bad.stderr}${bad.stdout}`).toContain('supports formats');
  });
});

describe('provider CLI flags', () => {
  test('--default-model is a known flag and stores the model id', async () => {
    const dir = home();
    const set = await run(dir, ['provider', 'set', 'paid', '--default-model', 'local-model', '--json']);
    expect(set.stderr).not.toContain('unknown flag --default-model');
    expect(set.code).toBe(0);
    const get = await run(dir, ['provider', 'get', 'paid', '--json']);
    expect(get.code).toBe(0);
    const body = JSON.parse(get.stdout) as { data?: { default_model?: string | null } };
    expect(body.data?.default_model).toBe('local-model');
  });

  test('bare provider probe asks for a name or --all', async () => {
    const dir = home();
    const result = await run(dir, ['provider', 'probe', '--json']);
    expect(result.code).not.toBe(0);
    expect(`${result.stderr}${result.stdout}`).toMatch(/NAME|--all/);
    expect(`${result.stderr}${result.stdout}`).not.toContain('provider probe --all');
  });

  test('provider probe NAME without --format uses openai', async () => {
    const dir = home();
    const result = await run(dir, ['provider', 'probe', 'paid', '--json']);
    const text = `${result.stderr}${result.stdout}`;
    expect(text).not.toMatch(/usage:.*--format/);
    expect(text).toMatch(/openai/);
  });
});
