import { createConfigStore, loadConfig, parseValue } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { kv } from '../style';
import type { CliContext } from '../types';

function redact(value: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  const clients = copy.clients as Record<string, { token?: string }> | undefined;
  if (clients) for (const client of Object.values(clients)) if (client.token) client.token = '***';
  const upstreams = copy.upstreams as Record<string, { api_key?: string; session?: string }> | undefined;
  if (upstreams) {
    for (const upstream of Object.values(upstreams)) {
      if (upstream.api_key) upstream.api_key = '***';
      if (upstream.session) upstream.session = '***';
    }
  }
  const ui = copy.ui as { token?: string } | undefined;
  if (ui?.token) ui.token = '***';
  const identity = copy.identity as Record<string, unknown> | undefined;
  if (identity?.authorization) identity.authorization = '***';
  return copy;
}

export async function configCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'path';
  const store = createConfigStore(ctx.configFile, ctx.runtime);

  switch (sub) {
    case 'path':
      print(ctx.configFile, ctx.opts);
      return;
    case 'paths': {
      const rows = Object.entries(ctx.paths).map(([name, dir]) => [name, dir]);
      if (ctx.opts.json) print(ctx.paths, ctx.opts);
      else print(kv(rows as Array<[string, string]>), ctx.opts);
      return;
    }
    case 'list': {
      try {
        print(ctx.opts.json ? redact(store.read()) : JSON.stringify(redact(store.read()), null, 2), ctx.opts);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'get': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config get <key>', ctx.opts);
      const value = store.get(key);
      if (value === undefined) fail(`no such key: ${key}`, ctx.opts);
      print(
        ctx.opts.json ? { key, value } : String(typeof value === 'object' ? JSON.stringify(value, null, 2) : value),
        ctx.opts,
      );
      return;
    }
    case 'set': {
      const key = args[1];
      const raw = args[2];
      if (!key || raw === undefined) fail('usage: ocproxy config set <key> <value>', ctx.opts);
      try {
        store.set(key, parseValue(raw));
        ok(`set ${key}`, ctx.opts);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'unset': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config unset <key>', ctx.opts);
      try {
        store.unset(key);
        ok(`unset ${key}`, ctx.opts);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'validate': {
      try {
        loadConfig(ctx.configFile, ctx.runtime);
        ok(`valid: ${ctx.configFile}`, ctx.opts);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'export': {
      const cfg = store.read();
      print(JSON.stringify(ctx.flags['include-secrets'] ? cfg : redact(cfg), null, 2), ctx.opts);
      return;
    }
    default:
      fail(`config ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
