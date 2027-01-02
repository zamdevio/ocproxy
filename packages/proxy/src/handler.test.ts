import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { createProxyHandler } from './handler';

const runtime = createBunRuntimeAdapters();
const dirs: string[] = [];

interface Fixture {
  configPath: string;
  token: string;
}

function setup(upstreams: Record<string, unknown>, enabled: boolean): Fixture {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-handler-'));
  dirs.push(dir);
  const token = 'ocp_test_token_123';
  const configPath = path.join(dir, 'config.json');
  fs.writeFileSync(
    configPath,
    JSON.stringify({
      upstreams: Object.fromEntries(
        Object.entries(upstreams).map(([name, cfg]) => [
          name,
          {
            ...(cfg as Record<string, unknown>),
            formats: [{ type: 'openai', probe: 'passed' }],
          },
        ]),
      ),
      clients: { test: { token_hash: runtime.crypto.sha256(token), upstreams: ['opencode-free'] } },
    }),
  );
  fs.chmodSync(configPath, 0o600);
  return { configPath, token };
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function request(url: string, token: string, body: unknown): Request {
  return new Request(url, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

describe('disabled built-in upstream', () => {
  test('requests get a clear 403 while disabled', async () => {
    const { configPath, token } = setup(
      { 'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1' } },
      false,
    );
    const handler = createProxyHandler({ configPath, runtime });
    const res = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'opencode-free:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; hint: string };
    expect(body.error).toContain('disabled');
    expect(body.hint).toContain('ocproxy provider enable opencode-free');
  });

  test('an enabled upstream passes the gate and fails at the (fake) upstream', async () => {
    const { configPath, token } = setup(
      { 'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1', enabled: true } },
      true,
    );
    const handler = createProxyHandler({ configPath, runtime });
    const res = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    // The gate is open; the unreachable mirror makes it a 502, not a 403/400.
    expect(res.status).toBe(502);
  });
});

describe('session_mode', () => {
  function sessionSetup(cfg: Record<string, unknown>) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-session-'));
    dirs.push(dir);
    const token = 'ocp_test_token_123';
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        upstreams: {
          gated: {
            type: 'openai-compatible',
            base_url: 'https://mirror.example/v1',
            api_key: 'sk-test',
            formats: [{ type: 'openai', probe: 'passed' }],
            ...cfg,
          },
        },
        clients: { test: { token_hash: runtime.crypto.sha256(token), upstreams: ['gated'] } },
      }),
    );
    fs.chmodSync(configPath, 0o600);
    return { configPath, token };
  }

  test('refuses requests until a session is set', async () => {
    const { configPath, token } = sessionSetup({ session_mode: 'static' });
    const handler = createProxyHandler({ configPath, runtime });
    const res = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(res.status).toBe(403);
    const body = (await res.json()) as { error: string; hint: string };
    expect(body.error).toContain('requires a session');
    expect(body.hint).toContain('ocproxy provider set gated --session');
  });

  test('a configured session or a client session header passes the gate', async () => {
    const withSession = sessionSetup({ session_mode: 'static', session: 'ses_static' });
    const handler = createProxyHandler({ configPath: withSession.configPath, runtime });
    const configured = await handler(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', withSession.token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(configured.status).not.toBe(403);

    const missing = sessionSetup({ session_mode: 'static' });
    const clientHandler = createProxyHandler({ configPath: missing.configPath, runtime });
    const headed = await clientHandler(
      new Request('http://127.0.0.1:7410/openai/v1/chat/completions', {
        method: 'POST',
        headers: {
          authorization: `Bearer ${missing.token}`,
          'content-type': 'application/json',
          'x-opencode-session': 'ses_client',
        },
        body: JSON.stringify({ model: 'gated:test-model', messages: [{ role: 'user', content: 'hi' }] }),
      }),
    );
    expect(headed.status).not.toBe(403);
  });

  test('opencode-go derives a session from the conversation and honors a static header', async () => {
    const derived = sessionSetup({ type: 'opencode-go', session_mode: 'auto', base_url: 'http://127.0.0.1:1/v1' });
    const derivedRes = await createProxyHandler({ configPath: derived.configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', derived.token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(derivedRes.status).not.toBe(403);

    const staticHeader = sessionSetup({
      session_mode: 'auto',
      base_url: 'http://127.0.0.1:1/v1',
      headers: { 'X-Opencode-Session': 'ses_static' },
    });
    const headerRes = await createProxyHandler({ configPath: staticHeader.configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', staticHeader.token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(headerRes.status).not.toBe(403);
  });

  test('opencode-console derives a session by default; session_mode off disables handling', async () => {
    const consoleCfg = sessionSetup({
      type: 'opencode-console',
      base_url: 'http://127.0.0.1:1/v1',
    });
    const consoleRes = await createProxyHandler({ configPath: consoleCfg.configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', consoleCfg.token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(consoleRes.status).not.toBe(403);

    const offCfg = sessionSetup({
      session_mode: 'off',
      base_url: 'http://127.0.0.1:1/v1',
    });
    const offRes = await createProxyHandler({ configPath: offCfg.configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', offCfg.token, {
        model: 'gated:test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    expect(offRes.status).not.toBe(403);
  });
});

describe('rule client match', () => {
  async function status(client: string): Promise<number> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-rules-'));
    dirs.push(dir);
    const token = 'ocp_rule_token_123';
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        upstreams: {
          'opencode-free': {
            type: 'opencode-free',
            base_url: 'https://mirror.example/v1',
            enabled: true,
            formats: [{ type: 'openai', probe: 'passed' }],
          },
        },
        clients: { 'team-a': { token_hash: runtime.crypto.sha256(token), upstreams: ['opencode-free'] } },
        rules: [{ id: 'r1', match: { client }, action: 'deny' }],
      }),
    );
    fs.chmodSync(configPath, 0o600);
    const res = await createProxyHandler({ configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', token, {
        model: 'test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    return res.status;
  }

  test('* and globs match any token name; exact names still work', async () => {
    expect(await status('*')).toBe(403);
    expect(await status('team-*')).toBe(403);
    expect(await status('team-a')).toBe(403);
  });

  test('a rule for another token does not fire', async () => {
    expect(await status('team-b')).toBe(502);
  });
});

describe('rotated token grace', () => {
  async function statusWith(grace: string): Promise<number> {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-grace-'));
    dirs.push(dir);
    const configPath = path.join(dir, 'config.json');
    fs.writeFileSync(
      configPath,
      JSON.stringify({
        upstreams: { 'opencode-free': { type: 'opencode-free', base_url: 'https://mirror.example/v1', enabled: true } },
        clients: {
          a: {
            token_hash: runtime.crypto.sha256('ocp_new_token'),
            previous_token_hash: runtime.crypto.sha256('ocp_old_token'),
            grace_expires_at: grace,
            upstreams: ['opencode-free'],
          },
        },
        rules: [{ id: 'mark', match: { client: 'a' }, action: 'deny' }],
      }),
    );
    fs.chmodSync(configPath, 0o600);
    const res = await createProxyHandler({ configPath, runtime })(
      request('http://127.0.0.1:7410/openai/v1/chat/completions', 'ocp_old_token', {
        model: 'test-model',
        messages: [{ role: 'user', content: 'hi' }],
      }),
    );
    return res.status;
  }

  test('the previous token is accepted as the same client until the grace window closes', async () => {
    // 403 from the client-scoped rule proves the old token resolved to client `a`.
    expect(await statusWith(new Date(Date.now() + 3_600_000).toISOString())).toBe(403);
    expect(await statusWith(new Date(Date.now() - 1000).toISOString())).toBe(401);
  });
});
