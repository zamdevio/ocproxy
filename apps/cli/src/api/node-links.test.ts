import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { handleNodeLinksApi } from './node-links';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-node-links-api-'));
  dirs.push(home);
  const paths: PathSet = {
    config: path.join(home, 'config'),
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({ port: 7410, upstreams: { 'opencode-free': { type: 'opencode-free' } }, clients: {} }),
    {
      mode: 0o600,
    },
  );
  const ctx: CliContext = { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
  return { ctx, configFile };
}

function req(url: string, method = 'GET', body?: unknown): Request {
  return new Request(`http://127.0.0.1${url}`, {
    method,
    headers: { 'content-type': 'application/json', 'x-forwarded-proto': 'https', 'x-forwarded-host': 'hub.example' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

describe('node-links API', () => {
  test('GET lists node clients and honours the advertised URL override', async () => {
    const { ctx } = setup();
    const empty = await handleNodeLinksApi(ctx, req('/api/node-links'), new URL('http://127.0.0.1/api/node-links'));
    expect(empty?.status).toBe(200);
    expect(((await empty?.json()) as { links: unknown[] }).links).toEqual([]);

    const minted = await handleNodeLinksApi(
      ctx,
      req('/api/node-links', 'POST', { name: 'node-a' }),
      new URL('http://127.0.0.1/api/node-links'),
    );
    expect(minted?.status).toBe(200);
    const body = (await minted?.json()) as { name: string; enrollment: string; token: string };
    expect(body.name).toBe('node-a');
    expect(body.enrollment).toContain('https://hub.example');

    const listed = await handleNodeLinksApi(ctx, req('/api/node-links'), new URL('http://127.0.0.1/api/node-links'));
    expect(((await listed?.json()) as { links: Array<{ name: string }> }).links.map((l) => l.name)).toEqual(['node-a']);
  });

  test('POST rejects duplicate names with 409', async () => {
    const { ctx } = setup();
    const url = new URL('http://127.0.0.1/api/node-links');
    await handleNodeLinksApi(ctx, req('/api/node-links', 'POST', { name: 'node-a' }), url);
    const dup = await handleNodeLinksApi(ctx, req('/api/node-links', 'POST', { name: 'node-a' }), url);
    expect(dup?.status).toBe(409);
    expect(((await dup?.json()) as { error: string }).error).toContain('already exists');
  });

  test('DELETE removes a node client and unrelated paths return null', async () => {
    const { ctx } = setup();
    const url = new URL('http://127.0.0.1/api/node-links');
    await handleNodeLinksApi(ctx, req('/api/node-links', 'POST', { name: 'node-a' }), url);
    const removed = await handleNodeLinksApi(
      ctx,
      req('/api/node-links/node-a', 'DELETE'),
      new URL('http://127.0.0.1/api/node-links/node-a'),
    );
    expect(removed?.status).toBe(200);
    expect(await removed?.json()).toEqual({ ok: true });
    expect(await handleNodeLinksApi(ctx, req('/api/settings'), new URL('http://127.0.0.1/api/settings'))).toBeNull();
  });
});
