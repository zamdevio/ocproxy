import {
  ConfigSchema,
  type MigrationResult,
  createConfigStore,
  loadConfig,
  migrateConfigRaw,
  parseValue,
  redactConfig as redact,
} from '@ocproxy/core';
import { fail, ok, print } from '../output';
import { kv, table } from '../style';
import type { CliContext } from '../types';

function summarize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).length} keys}`;
  if (typeof value === 'string' && value.length > 60) return `${value.slice(0, 57)}...`;
  return String(value);
}

function merge(base: unknown, incoming: unknown): unknown {
  if (
    base &&
    incoming &&
    typeof base === 'object' &&
    typeof incoming === 'object' &&
    !Array.isArray(base) &&
    !Array.isArray(incoming)
  ) {
    const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
    for (const [key, value] of Object.entries(incoming as Record<string, unknown>)) {
      out[key] = key in out ? merge(out[key], value) : value;
    }
    return out;
  }
  return incoming;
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
        const redacted = redact(store.read()) as Record<string, unknown>;
        if (ctx.opts.json) {
          print(redacted, ctx.opts);
        } else {
          print(
            table(
              ['key', 'value'],
              Object.entries(redacted).map(([key, value]) => [key, summarize(value)]),
            ),
            ctx.opts,
          );
          print(`\n  file: ${ctx.configFile}`, ctx.opts);
        }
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
    case 'import': {
      const file = args[1];
      if (!file) fail('usage: ocproxy config import FILE [--merge] [--dry-run]', ctx.opts);
      if (ctx.runtime.fs.statKind(file) !== 'file') fail(`no such file: ${file}`, ctx.opts);
      let incoming: unknown;
      try {
        incoming = JSON.parse(ctx.runtime.fs.readText(file));
      } catch (e) {
        fail(`invalid JSON: ${String((e as Error).message)}`, ctx.opts);
      }
      const current = store.read() as unknown as Record<string, unknown>;
      const next = ctx.flags.merge ? merge(current, incoming) : incoming;
      const parsed = ConfigSchema.safeParse(next);
      if (!parsed.success) fail(`invalid config: ${parsed.error.message}`, ctx.opts);
      if (ctx.flags['dry-run']) {
        const before = redact(current) as Record<string, unknown>;
        const after = redact(parsed.data) as Record<string, unknown>;
        const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
        print(
          table(
            ['key', 'before', 'after'],
            keys
              .filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]))
              .map((key) => [key, summarize(before[key]), summarize(after[key])]),
          ),
          ctx.opts,
        );
        return;
      }
      store.write(parsed.data);
      ok(`imported ${file}${ctx.flags.merge ? ' (merged)' : ''}`, ctx.opts);
      return;
    }
    case 'edit': {
      const fallback = ctx.runtime.system.platform === 'win32' ? 'notepad' : 'vi';
      const editor = ctx.runtime.system.env('EDITOR') ?? ctx.runtime.system.env('VISUAL') ?? fallback;
      const result = await ctx.runtime.process.runInherit(editor, [ctx.configFile]);
      if (result !== 0) fail(`${editor} exited ${result}`, ctx.opts);
      try {
        loadConfig(ctx.configFile, ctx.runtime);
        ok('config is valid', ctx.opts);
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
    case 'migrate': {
      if (ctx.runtime.fs.statKind(ctx.configFile) !== 'file') {
        ok('no config file; nothing to migrate', ctx.opts);
        return;
      }
      let raw: Record<string, unknown>;
      try {
        raw = JSON.parse(ctx.runtime.fs.readText(ctx.configFile)) as Record<string, unknown>;
      } catch (e) {
        fail(`invalid JSON: ${String((e as Error).message)}`, ctx.opts);
      }
      let result: MigrationResult;
      try {
        result = migrateConfigRaw(raw);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      if (result.applied.length === 0) {
        ok(`already at schema_version ${result.config.schema_version}`, ctx.opts);
        return;
      }
      if (ctx.flags['dry-run']) {
        print(`would migrate v${result.from} → v${result.config.schema_version}:`, ctx.opts);
        for (const migration of result.applied)
          print(`  v${migration.from}→v${migration.to}  ${migration.summary}`, ctx.opts);
        return;
      }
      // Backup first: a migration is a rewrite, and the old file is cheap to keep.
      const stamp = new Date(ctx.runtime.system.now()).toISOString().replace(/[:.]/g, '-');
      const backup = `${ctx.configFile}.bak.${stamp}`;
      ctx.runtime.fs.writeText(backup, ctx.runtime.fs.readText(ctx.configFile));
      const parsed = ConfigSchema.safeParse(result.config);
      if (!parsed.success) fail(`migrated config is invalid: ${parsed.error.message}`, ctx.opts);
      store.write(parsed.data);
      ok(`migrated v${result.from} → v${result.config.schema_version} (backup: ${backup})`, ctx.opts);
      for (const migration of result.applied)
        print(`  v${migration.from}→v${migration.to}  ${migration.summary}`, ctx.opts);
      return;
    }
    default:
      fail(`config ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
