import {
  ConfigSchema,
  type MigrationResult,
  createConfigStore,
  loadConfig,
  migrateConfigRaw,
  parseValue,
  redactConfig as redact,
} from '@ocproxy/core';
import { fail, print, show, showTable } from '../output';
import type { CliContext } from '../types';

function summarize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).length} keys}`;
  if (typeof value === 'string' && value.length > 60) return `${value.slice(0, 57)}...`;
  return String(value);
}

function readKey(source: unknown, key: string): unknown {
  let current: unknown = source;
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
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
    case 'path': {
      const secrets = ctx.runtime.path.join(ctx.runtime.path.dirname(ctx.configFile), 'secrets.json');
      show(
        'config path',
        [
          ['config', ctx.configFile],
          ['secrets', secrets],
        ],
        ctx.opts,
        { config: ctx.configFile, secrets },
      );
      return;
    }
    case 'paths': {
      showTable(
        'config paths',
        ['name', 'path'],
        Object.entries(ctx.paths).map(([name, dir]) => [name, String(dir)]),
        ctx.opts,
        ctx.paths,
      );
      return;
    }
    case 'list': {
      try {
        const redacted = redact(store.read()) as Record<string, unknown>;
        showTable(
          'config list',
          ['key', 'value'],
          Object.entries(redacted).map(([key, value]) => [key, summarize(value)]),
          ctx.opts,
          { file: ctx.configFile, config: redacted },
          'config is empty',
        );
        if (!ctx.opts.json && !ctx.opts.quiet) print(`  file: ${ctx.configFile}`, ctx.opts);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'get': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config get <key>', ctx.opts);
      const raw = store.get(key);
      if (raw === undefined) fail(`no such key: ${key}`, ctx.opts);
      const redactedValue = readKey(redact(store.read()), key);
      const value = redactedValue === undefined ? raw : redactedValue;
      show(
        'config get',
        [
          ['key', key],
          ['value', typeof value === 'object' ? JSON.stringify(value) : String(value)],
        ],
        ctx.opts,
        { key, value },
      );
      return;
    }
    case 'set': {
      const key = args[1];
      const raw = args[2];
      if (!key || raw === undefined) fail('usage: ocproxy config set <key> <value>', ctx.opts);
      try {
        store.set(key, parseValue(raw));
        const value = readKey(redact(store.read()), key);
        const restart = ['port', 'host'].includes(key.split('.')[0] ?? '');
        show(
          'config set',
          [
            ['key', key],
            ['value', typeof value === 'object' ? JSON.stringify(value) : String(value ?? '')],
            ['restart', restart ? 'yes: ocproxy service restart' : 'no'],
          ],
          ctx.opts,
          { key, value, restart },
        );
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'unset': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config unset <key>', ctx.opts);
      const present = store.get(key) !== undefined;
      try {
        store.unset(key);
        show(
          'config unset',
          [
            ['key', key],
            ['present', present ? 'yes' : 'no'],
          ],
          ctx.opts,
          { key, present },
        );
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'validate': {
      try {
        loadConfig(ctx.configFile, ctx.runtime);
        show(
          'config validate',
          [
            ['file', ctx.configFile],
            ['valid', 'yes'],
          ],
          ctx.opts,
          { valid: true, file: ctx.configFile, issues: [] },
        );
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
        const changed = keys.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
        showTable(
          'config import dry-run',
          ['key', 'before', 'after'],
          changed.map((key) => [key, summarize(before[key]), summarize(after[key])]),
          ctx.opts,
          { dry_run: true, keys: changed },
          'no differences',
        );
        return;
      }
      store.write(parsed.data);
      const kept = JSON.stringify(incoming).includes('***');
      show(
        'config import',
        [
          ['file', file],
          ['merged', ctx.flags.merge ? 'yes' : 'no'],
          ['keys', Object.keys(parsed.data as object).join(', ')],
          ['secrets', kept ? 'kept redacted values' : 'replaced from file'],
        ],
        ctx.opts,
        { file, merge: Boolean(ctx.flags.merge), keys: Object.keys(parsed.data as object), secrets_kept: kept },
      );
      return;
    }
    case 'edit': {
      const fallback = ctx.runtime.system.platform === 'win32' ? 'notepad' : 'vi';
      const editor = ctx.runtime.system.env('EDITOR') ?? ctx.runtime.system.env('VISUAL') ?? fallback;
      const result = await ctx.runtime.process.runInherit(editor, [ctx.configFile]);
      if (result !== 0) fail(`${editor} exited ${result}`, ctx.opts);
      try {
        loadConfig(ctx.configFile, ctx.runtime);
        show(
          'config edit',
          [
            ['editor', editor],
            ['path', ctx.configFile],
            ['valid', 'yes'],
          ],
          ctx.opts,
          { editor, path: ctx.configFile, valid: true },
        );
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'export': {
      // Always redacted — secrets stay in secrets.json. Full migrate = future `backup`.
      const exported = redact(store.read());
      const body = JSON.stringify(exported, null, 2);
      const saveTo = typeof ctx.flags['save-to'] === 'string' ? String(ctx.flags['save-to']).trim() : '';
      if (saveTo) {
        const dir = ctx.runtime.path.dirname(saveTo);
        if (dir && dir !== '.' && dir !== saveTo) ctx.runtime.fs.mkdirp(dir);
        ctx.runtime.fs.writeText(saveTo, `${body}\n`);
        show(
          'config export',
          [
            ['file', saveTo],
            ['secrets', 'omitted'],
            ['note', 'redacted config only; use backup later for secrets/nodes/state'],
          ],
          ctx.opts,
          { file: saveTo, config: exported, secrets: false },
        );
        return;
      }
      if (ctx.opts.json) print({ config: exported, secrets: false }, ctx.opts);
      else print(body, ctx.opts);
      return;
    }
    case 'migrate': {
      if (ctx.runtime.fs.statKind(ctx.configFile) !== 'file') {
        show(
          'config migrate',
          [
            ['file', ctx.configFile],
            ['changed', 'none'],
          ],
          ctx.opts,
          { migrated: false, reason: 'no config file' },
        );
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
        show(
          'config migrate',
          [
            ['from', String(result.config.schema_version)],
            ['to', String(result.config.schema_version)],
            ['changed', 'none'],
          ],
          ctx.opts,
          { from: result.config.schema_version, to: result.config.schema_version, applied: [] },
        );
        return;
      }
      if (ctx.flags['dry-run']) {
        showTable(
          `config migrate v${result.from} → v${result.config.schema_version}`,
          ['from', 'to', 'change'],
          result.applied.map((migration) => [String(migration.from), String(migration.to), migration.summary]),
          ctx.opts,
          { dry_run: true, from: result.from, to: result.config.schema_version, applied: result.applied },
        );
        return;
      }
      // Backup first: a migration is a rewrite, and the old file is cheap to keep.
      const stamp = new Date(ctx.runtime.system.now()).toISOString().replace(/[:.]/g, '-');
      const backup = `${ctx.configFile}.bak.${stamp}`;
      ctx.runtime.fs.writeText(backup, ctx.runtime.fs.readText(ctx.configFile));
      const parsed = ConfigSchema.safeParse(result.config);
      if (!parsed.success) fail(`migrated config is invalid: ${parsed.error.message}`, ctx.opts);
      store.write(parsed.data);
      show(
        'config migrate',
        [
          ['from', String(result.from)],
          ['to', String(result.config.schema_version)],
          ['backup', backup],
          ['changed', result.applied.map((migration) => migration.summary).join('; ')],
        ],
        ctx.opts,
        { from: result.from, to: result.config.schema_version, backup, applied: result.applied },
      );
      return;
    }
    default:
      fail(`config ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
