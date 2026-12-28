import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, loadConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { handleContextApi } from './commands/context-api';
import { handleRulesApi } from './commands/rules-api';
import { getTokenContext, resetTokenContext, setContext, setTokenContext } from './context-control';
import { ControlError } from './control';
import { addRule, listRules, moveRule, removeRule, updateRule } from './rules-control';
import { readAudit } from './token-control';
import type { CliContext } from './types';

const dirs: string[] = [];
const runtime = createBunRuntimeAdapters();
const outerHome = process.env.OCPROXY_HOME;

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  if (outerHome === undefined) Reflect.deleteProperty(process.env, 'OCPROXY_HOME');
  else process.env.OCPROXY_HOME = outerHome;
});

function home(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-rules-'));
  dirs.push(root);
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
  const clients = { cursor: { token_hash: 'h1' }, node1: { token_hash: 'h2', node_link: true } };
  fs.writeFileSync(configFile, JSON.stringify({ clients }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

const request = (url: string, method: string, body?: unknown) =>
  new Request(`http://127.0.0.1${url}`, {
    method,
    ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'content-type': 'application/json' } }),
  });

async function rulesCall(ctx: CliContext, method: string, url: string, body?: unknown) {
  const res = (await handleRulesApi(ctx, request(url, method, body), new URL(`http://127.0.0.1${url}`))) as Response;
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

async function contextCall(ctx: CliContext, method: string, url: string, body?: unknown) {
  const res = (await handleContextApi(ctx, request(url, method, body), new URL(`http://127.0.0.1${url}`))) as Response;
  return { status: res.status, body: (await res.json()) as Record<string, unknown> };
}

describe('rules control', () => {
  test('add: * and blank match everything, limit needs a value, non-limit drops limits', () => {
    const ctx = home();
    const { rule, position } = addRule(ctx, { id: 'r1', action: 'deny', token: '*', model: ' ' }, 'cli');
    expect(rule).toEqual({ id: 'r1', action: 'deny', match: {} });
    expect(position).toBe(0);
    expect(() => addRule(ctx, { id: 'r2', action: 'limit' }, 'cli')).toThrow('needs rpm');
    expect(() => addRule(ctx, { id: 'bad id', action: 'deny' }, 'cli')).toThrow(ControlError);
    expect(() => addRule(ctx, { id: 'r1' }, 'cli')).toThrow('already exists');
    const allow = addRule(ctx, { id: 'r3', action: 'allow', model: 'gpt-*', rpm: 5 }, 'cli').rule;
    expect(allow.limit).toBeUndefined();
    expect(listRules(ctx).map((r) => r.id)).toEqual(['r1', 'r3']);
  });

  test('update edits in place, renames, clears a limit field, and refuses an empty patch', () => {
    const ctx = home();
    addRule(ctx, { id: 'a', action: 'limit', token: 'cursor', rpm: 10, max_output_tokens: 500 }, 'cli');
    addRule(ctx, { id: 'b', action: 'deny' }, 'cli');
    const { before, after } = updateRule(ctx, 'a', { id: 'a2', rpm: null, model: 'claude-*' }, 'dashboard');
    expect(before.limit).toEqual({ rpm: 10, max_output_tokens: 500 });
    expect(after).toEqual({
      id: 'a2',
      action: 'limit',
      match: { client: 'cursor', model: 'claude-*' },
      limit: { max_output_tokens: 500 },
    });
    expect(listRules(ctx).map((r) => r.id)).toEqual(['a2', 'b']);
    expect(() => updateRule(ctx, 'a2', { max_output_tokens: null }, 'cli')).toThrow('needs rpm');
    expect(() => updateRule(ctx, 'a2', {}, 'cli')).toThrow('nothing to update');
    expect(() => updateRule(ctx, 'a2', { id: 'b' }, 'cli')).toThrow('already exists');
    expect(() => updateRule(ctx, 'zz', { action: 'deny' }, 'cli')).toThrow('not found');
    expect(updateRule(ctx, 'a2', { action: 'allow' }, 'cli').after.limit).toBeUndefined();
  });

  test('move clamps to the end; remove reports what is left; every write is audited', () => {
    const ctx = home();
    for (const id of ['a', 'b', 'c']) addRule(ctx, { id, action: 'deny' }, 'cli');
    expect(moveRule(ctx, 'c', 0, 'cli')).toEqual({ from: 2, to: 0 });
    expect(moveRule(ctx, 'c', 99, 'cli')).toEqual({ from: 0, to: 2 });
    expect(() => moveRule(ctx, 'a', -1, 'cli')).toThrow(ControlError);
    expect(listRules(ctx).map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(removeRule(ctx, 'b', 'cli')).toEqual({ remaining: 2 });
    const events = readAudit(ctx, undefined, 20).map((row) => `${row.action} ${row.subject}`);
    expect(events).toContain('rule.moved c');
    expect(events).toContain('rule.removed b');
    expect(events.filter((e) => e.startsWith('rule.created'))).toHaveLength(3);
  });

  test('API: flat and older shapes, move, idempotent delete', async () => {
    const ctx = home();
    const legacy = await rulesCall(ctx, 'POST', '/api/policies', {
      id: 'old',
      action: 'limit',
      match: { client: 'cursor' },
      limit: { rpm: 7 },
    });
    expect(legacy.status).toBe(200);
    expect(legacy.body.rule).toEqual({ id: 'old', action: 'limit', match: { client: 'cursor' }, limit: { rpm: 7 } });
    const flat = await rulesCall(ctx, 'POST', '/api/rules', { id: 'new', action: 'deny', model: 'gpt-*' });
    expect(flat.body.position).toBe(1);
    expect((await rulesCall(ctx, 'POST', '/api/rules', { id: 'new' })).status).toBe(400);
    const patched = await rulesCall(ctx, 'PATCH', '/api/rules/old', { rpm: '', max_output_tokens: 100 });
    expect(patched.body.rule).toMatchObject({ limit: { max_output_tokens: 100 } });
    expect((await rulesCall(ctx, 'PATCH', '/api/rules/nope', { action: 'deny' })).status).toBe(404);
    const moved = await rulesCall(ctx, 'POST', '/api/rules/new/move', { to: 0 });
    expect(moved.body).toMatchObject({ ok: true, from: 1, to: 0 });
    expect(((await rulesCall(ctx, 'GET', '/api/rules')).body.rules as Array<{ id: string }>).map((r) => r.id)).toEqual([
      'new',
      'old',
    ]);
    expect((await rulesCall(ctx, 'DELETE', '/api/policies/old')).body).toEqual({ ok: true, remaining: 1 });
    expect((await rulesCall(ctx, 'DELETE', '/api/rules/old')).body).toEqual({ ok: true, missing: true });
    expect(await handleRulesApi(ctx, request('/api/policies/tokens/x', 'PATCH'), new URL('http://h/api/x'))).toBeNull();
  });
});

describe('per-token context', () => {
  test('override sits on top of the global settings; null inherits; reset drops it', () => {
    const ctx = home();
    setContext(ctx, { enabled: true, strategy: 'trim-oldest', max_tokens: 64000 }, 'cli');
    const view = setTokenContext(ctx, 'cursor', { strategy: 'truncate-middle', keep_tail: 4 }, 'cli');
    expect(view.override).toEqual({ strategy: 'truncate-middle', keep_tail: 4 });
    expect(view.effective).toMatchObject({
      enabled: true,
      strategy: 'truncate-middle',
      max_tokens: 64000,
      keep_tail: 4,
    });
    expect(loadConfig(ctx.configFile, ctx.runtime).clients.cursor?.context).toEqual(view.override);
    expect(setTokenContext(ctx, 'cursor', { keep_tail: null }, 'cli').override).toEqual({
      strategy: 'truncate-middle',
    });
    expect(resetTokenContext(ctx, 'cursor', 'cli').override).toEqual({});
    expect(loadConfig(ctx.configFile, ctx.runtime).clients.cursor?.context).toBeUndefined();
    expect(() => setTokenContext(ctx, 'cursor', {}, 'cli')).toThrow('nothing to update');
    expect(() => getTokenContext(ctx, 'node1')).toThrow('not found');
    expect(() => setTokenContext(ctx, 'cursor', { strategy: 'smart' }, 'cli')).toThrow(ControlError);
    const events = readAudit(ctx, 'cursor', 20).map((row) => row.action);
    expect(events).toEqual(['context.updated', 'context.updated', 'context.reset']);
  });

  test('API: ?token= reads and writes the override; the global view lists overrides', async () => {
    const ctx = home();
    const set = await contextCall(ctx, 'POST', '/api/context?token=cursor', { max_tokens: 32000 });
    expect(set.status).toBe(200);
    expect(set.body).toMatchObject({ token: 'cursor', override: { max_tokens: 32000 } });
    const global = await contextCall(ctx, 'GET', '/api/context');
    expect(global.body.overrides).toEqual([{ token: 'cursor', override: { max_tokens: 32000 } }]);
    expect(global.body.max_tokens).toBeNull();
    expect((await contextCall(ctx, 'GET', '/api/context?token=ghost')).status).toBe(404);
    const reset = await contextCall(ctx, 'DELETE', '/api/context?token=cursor');
    expect(reset.body).toMatchObject({ ok: true, override: {} });
    expect((await contextCall(ctx, 'GET', '/api/context')).body.overrides).toEqual([]);
  });
});
