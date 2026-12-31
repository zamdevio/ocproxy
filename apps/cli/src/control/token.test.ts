import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, isExpired, loadConfig, verifyPreviousToken, verifyToken } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from '.';
import { handleTokensApi } from '../api/tokens';
import type { CliContext } from '../types';
import {
  addToken,
  defaultTokenUpstreams,
  expiryOrThrow,
  getToken,
  listTokens,
  preparePlaygroundToken,
  readAudit,
  removeToken,
  renameToken,
  rotateClientToken,
  updateToken,
} from './token';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();
const OLD = 'ocp_old_token_value';
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function home(extra: Record<string, unknown> = {}): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-token-'));
  dirs.push(root);
  // appendAudit resolves paths from OCPROXY_HOME; give each test its own log.
  process.env.OCPROXY_HOME = root;
  const paths: PathSet = {
    config: root,
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'runtime'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(root, 'config.json');
  const clients = { alice: { token_hash: runtime.crypto.sha256(OLD), token_prefix: OLD.slice(0, 12) } };
  fs.writeFileSync(configFile, JSON.stringify({ clients, ...extra }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

const UPSTREAMS = {
  upstreams: {
    paid: { type: 'openai-compatible', base_url: 'https://api.example.com/v1' },
    spare: { type: 'openai-compatible', base_url: 'https://b.example.com/v1' },
    off: { type: 'openai-compatible', base_url: 'https://c.example.com/v1', enabled: false },
  },
};

describe('token control', () => {
  test('relative expiry is stored as a date, not the raw string', () => {
    const now = Date.parse('2026-12-28T00:00:00Z');
    expect(expiryOrThrow(now, '30d')).toBe('2027-01-27T00:00:00.000Z');
    expect(expiryOrThrow(now, '')).toBe('never');
    expect(isExpired(now, expiryOrThrow(now, '30d'))).toBe(false);
    expect(() => expiryOrThrow(now, 'soon')).toThrow(ControlError);
  });

  test('rotate keeps the old token working for the grace window', () => {
    const ctx = home();
    const rotated = rotateClientToken(ctx, 'alice', 24, 'dashboard');
    const stored = loadConfig(ctx.configFile, ctx.runtime).clients.alice;
    if (!stored) throw new Error('missing client');
    const now = Date.now();
    expect(verifyToken(runtime.crypto, rotated.token, stored)).toBe(true);
    expect(verifyPreviousToken(runtime.crypto, OLD, stored, now)).toBe(true);
    expect(verifyPreviousToken(runtime.crypto, OLD, stored, now + 25 * 3_600_000)).toBe(false);
    expect(rotated.grace_expires_at).not.toBeNull();
    expect(getToken(ctx, 'alice').grace_expires_at).not.toBeNull();
  });

  test('rotate with no grace clears the previous token', () => {
    const ctx = home();
    rotateClientToken(ctx, 'alice', 24, 'cli');
    rotateClientToken(ctx, 'alice', 0, 'cli');
    const stored = loadConfig(ctx.configFile, ctx.runtime).clients.alice;
    expect(stored?.previous_token_hash).toBeUndefined();
    expect(stored?.grace_expires_at).toBeUndefined();
  });

  test('unknown token and bad grace are ControlErrors', () => {
    const ctx = home();
    expect(() => rotateClientToken(ctx, 'nobody', 24, 'cli')).toThrow(ControlError);
    expect(() => rotateClientToken(ctx, 'alice', -1, 'cli')).toThrow(ControlError);
  });

  test('token view reports passed formats from the token providers', () => {
    const ctx = home({
      clients: {
        alice: {
          token_hash: runtime.crypto.sha256(OLD),
          token_prefix: OLD.slice(0, 12),
          upstreams: ['paid'],
        },
      },
      upstreams: {
        paid: {
          type: 'openai-compatible',
          base_url: 'https://api.example.com/v1',
          formats: [
            { type: 'openai', probe: 'passed' },
            { type: 'anthropic', probe: 'failed' },
          ],
        },
      },
    });
    expect(getToken(ctx, 'alice').formats.sort()).toEqual(['openai']);
  });

  test('add without upstreams uses the default upstream, else every enabled one', () => {
    const ctx = home(UPSTREAMS);
    const added = addToken(ctx, 'ci', {}, 'dashboard');
    expect(added.upstreams_defaulted).toBe(true);
    expect(added.view.upstreams).toEqual(['paid', 'spare']);
    expect(added.token).toStartWith('ocp_');
    expect(added.view.issued_at).not.toBeNull();

    const withDefault = home({ ...UPSTREAMS, defaults: { upstream: 'spare' } });
    expect(addToken(withDefault, 'ci', { upstreams: [] }, 'cli').view.upstreams).toEqual(['spare']);
    expect(defaultTokenUpstreams(loadConfig(withDefault.configFile, runtime))).toEqual(['spare']);
  });

  test('add validates name, upstreams, expiry, and limits before writing', () => {
    const ctx = home(UPSTREAMS);
    const before = fs.readFileSync(ctx.configFile, 'utf8');
    expect(() => addToken(ctx, 'alice', {}, 'cli')).toThrow('already exists');
    expect(() => addToken(ctx, 'a b', {}, 'cli')).toThrow(ControlError);
    expect(() => addToken(ctx, 'x', { upstreams: ['pad'] }, 'cli')).toThrow("did you mean 'paid'");
    expect(() => addToken(ctx, 'x', { expires: 'soon' }, 'cli')).toThrow(ControlError);
    expect(() => addToken(ctx, 'x', { rpm: 0 }, 'cli')).toThrow(ControlError);
    expect(() => addToken(ctx, 'x', { protocol: 'grpc' }, 'cli')).toThrow(ControlError);
    expect(fs.readFileSync(ctx.configFile, 'utf8')).toBe(before);
  });

  test('a provided value is stored as a hash and not returned', () => {
    const ctx = home(UPSTREAMS);
    const added = addToken(ctx, 'mine', { value: 'ocp_chosen_secret_value' }, 'cli');
    expect(added.token).toBeNull();
    const stored = loadConfig(ctx.configFile, runtime).clients.mine;
    if (!stored) throw new Error('missing');
    expect(verifyToken(runtime.crypto, 'ocp_chosen_secret_value', stored)).toBe(true);
  });

  test('update sets and clears limits, and audits only what changed', () => {
    const ctx = home(UPSTREAMS);
    const { after } = updateToken(
      ctx,
      'alice',
      { rpm: 30, allowed_models: ['gpt-*', ' '], tools_mode: 'template', upstreams: ['paid'], expires: '12h' },
      'dashboard',
    );
    expect(after.rpm).toBe(30);
    expect(after.allowed_models).toEqual(['gpt-*']);
    expect(after.tools_mode).toBe('template');
    expect(after.upstreams).toEqual(['paid']);
    expect(after.expires_at).not.toBe('12h');
    const cleared = updateToken(ctx, 'alice', { rpm: null, tools_mode: null }, 'cli').after;
    expect(cleared.rpm).toBeNull();
    expect(cleared.tools_mode).toBeNull();
    expect(() => updateToken(ctx, 'alice', { upstreams: [] }, 'cli')).toThrow(ControlError);
    expect(() => updateToken(ctx, 'alice', { tools_mode: 'all' }, 'cli')).toThrow(ControlError);
    const audit = readAudit(ctx, 'alice');
    expect(audit.map((row) => row.action)).toEqual(['token.updated', 'token.updated']);
    expect(audit[0]?.detail).toContain('rpm=30');
    expect(JSON.stringify(audit)).not.toContain(OLD);
  });

  test('rename moves the record; clashes and unknown names refuse', () => {
    const ctx = home(UPSTREAMS);
    addToken(ctx, 'bob', {}, 'cli');
    expect(() => renameToken(ctx, 'alice', 'bob', 'cli')).toThrow('already exists');
    expect(() => renameToken(ctx, 'nobody', 'carol', 'cli')).toThrow('not found');
    expect(renameToken(ctx, 'alice', 'carol', 'dashboard').name).toBe('carol');
    expect(readAudit(ctx, 'carol').map((row) => row.action)).toEqual(['token.renamed']);
    updateToken(ctx, 'carol', { rpm: 5 }, 'cli');
    renameToken(ctx, 'carol', 'dave', 'cli');
    addToken(ctx, 'carol', {}, 'cli');
    expect(readAudit(ctx, 'dave').map((row) => row.action)).toEqual([
      'token.renamed',
      'token.updated',
      'token.renamed',
    ]);
    const clients = loadConfig(ctx.configFile, runtime).clients;
    expect(clients.alice).toBeUndefined();
    expect(clients.dave?.token_prefix).toBe(OLD.slice(0, 12));
  });

  test('remove reports what is left and audits', () => {
    const ctx = home();
    expect(removeToken(ctx, 'alice', 'cli').remaining).toBe(0);
    expect(() => removeToken(ctx, 'alice', 'cli')).toThrow('not found');
    expect(readAudit(ctx).at(-1)?.action).toBe('token.removed');
  });
});

describe('tokens API', () => {
  const call = (ctx: CliContext, method: string, url: string, body?: unknown) =>
    handleTokensApi(
      ctx,
      new Request(`http://127.0.0.1${url}`, {
        method,
        ...(body ? { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } } : {}),
      }),
      new URL(`http://127.0.0.1${url}`),
    );

  test('list returns inherited formats for each token', async () => {
    const ctx = home({
      clients: {
        alice: {
          token_hash: runtime.crypto.sha256(OLD),
          token_prefix: OLD.slice(0, 12),
          upstreams: ['paid'],
        },
      },
      upstreams: {
        paid: {
          type: 'openai-compatible',
          base_url: 'https://api.example.com/v1',
          formats: [
            { type: 'openai', probe: 'passed' },
            { type: 'gemini', probe: 'passed' },
          ],
        },
      },
    });
    const res = await call(ctx, 'GET', '/api/tokens');
    const data = (await res?.json()) as { tokens: Array<{ name: string; formats: string[] }> };
    expect(data.tokens.find((row) => row.name === 'alice')?.formats.sort()).toEqual(['gemini', 'openai']);
  });

  test('create without upstreams matches the CLI default', async () => {
    const ctx = home(UPSTREAMS);
    const res = await call(ctx, 'POST', '/api/tokens', { name: 'web' });
    const data = (await res?.json()) as { upstreams: string[]; upstreams_defaulted: boolean; token: string };
    expect(res?.status).toBe(200);
    expect(data.upstreams).toEqual(['paid', 'spare']);
    expect(data.upstreams_defaulted).toBe(true);
    expect(data.token).toStartWith('ocp_');
  });

  test('token list hides the playground credential, and prepare mints one', async () => {
    const ctx = home({
      ...UPSTREAMS,
      clients: {
        alice: { token_hash: runtime.crypto.sha256(OLD), token_prefix: OLD.slice(0, 12) },
        playground: { token_hash: runtime.crypto.sha256('playground-secret'), token_prefix: 'playground' },
      },
    });
    expect(listTokens(ctx).map((token) => token.name)).toEqual(['alice']);
    const listed = await call(ctx, 'GET', '/api/tokens');
    const body = (await listed?.json()) as { tokens: Array<{ name: string }> };
    expect(body.tokens.map((token) => token.name)).toEqual(['alice']);
    expect(() => addToken(ctx, 'playground', {}, 'cli')).toThrow(ControlError);
    const prepared = preparePlaygroundToken(ctx);
    expect(prepared.token.startsWith('ocp_')).toBe(true);
    expect(listTokens(ctx).some((token) => token.name === 'playground')).toBe(false);
    expect(getToken(ctx, 'playground').name).toBe('playground');
  });

  test('edit, rename, audit, and errors', async () => {
    const ctx = home(UPSTREAMS);
    const patched = await call(ctx, 'PATCH', '/api/tokens/alice', {
      rpm: '',
      max_body_bytes: 2048,
      protocol: 'anthropic',
    });
    expect(((await patched?.json()) as { token: { protocol: string } }).token.protocol).toBe('anthropic');
    expect((await call(ctx, 'PATCH', '/api/tokens/alice', { rpm: -1 }))?.status).toBe(400);
    expect((await call(ctx, 'PATCH', '/api/tokens/nobody', { rpm: 5 }))?.status).toBe(404);
    expect((await call(ctx, 'POST', '/api/tokens', { name: 'x', upstreams: ['nope'] }))?.status).toBe(400);
    const renamed = await call(ctx, 'POST', '/api/tokens/alice/rename', { to: 'carol' });
    expect(((await renamed?.json()) as { token: { name: string } }).token.name).toBe('carol');
    const audit = (await (await call(ctx, 'GET', '/api/audit?name=carol'))?.json()) as { audit: unknown[] };
    expect(audit.audit).toHaveLength(2);
    expect((await call(ctx, 'DELETE', '/api/tokens/nobody'))?.status).toBe(200);
    expect(await call(ctx, 'GET', '/api/tokensx')).toBeNull();
  });
});
