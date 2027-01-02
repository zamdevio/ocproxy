import {
  ConfigSchema,
  type MigrationResult,
  createConfigStore,
  loadConfig,
  migrateConfigRaw,
  parseValue,
  redactConfig as redact,
} from '@ocproxy/core';
import { importConfig } from '../config/import';
import { controlOrFail } from '../control';
import { getConfigKey, setConfigKey, unsetConfigKey } from '../control/settings';
import { fail, print, show, showTable } from '../output';
import { style } from '../style';
import type { CliContext } from '../types';

function summarize(value: unknown): string {
  if (Array.isArray(value)) return `[${value.length}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value as Record<string, unknown>).length} keys}`;
  if (typeof value === 'string' && value.length > 60) return `${value.slice(0, 57)}...`;
  return String(value);
}

type ConfigTreeLine =
  | { kind: 'branch'; depth: number; key: string }
  | { kind: 'leaf'; depth: number; key: string; value: unknown };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function formatConfigScalar(value: unknown): string {
  if (value === '***') return style.magenta(style.dim('***'));
  if (value === null) return style.dim('null');
  if (value === undefined) return style.dim('undefined');
  if (typeof value === 'boolean') return value ? style.green('true') : style.red(style.dim('false'));
  if (typeof value === 'number') return style.yellow(String(value));
  if (typeof value === 'string') return style.cyan(value.replace(/\n/g, '\\n'));
  if (Array.isArray(value)) {
    if (value.length === 0) return style.dim('[]');
    return `[${value.map((item) => (isPlainObject(item) ? style.dim(JSON.stringify(item)) : formatConfigScalar(item))).join(', ')}]`;
  }
  return style.dim(JSON.stringify(value) ?? String(value));
}

function collectConfigLines(source: Record<string, unknown>, depth: number, out: ConfigTreeLine[]): void {
  for (const [key, value] of Object.entries(source)) {
    if (isPlainObject(value) && Object.keys(value).length > 0) {
      out.push({ kind: 'branch', depth, key });
      collectConfigLines(value, depth + 1, out);
    } else {
      out.push({ kind: 'leaf', depth, key, value });
    }
  }
}

function renderConfigLines(lines: ConfigTreeLine[]): string[] {
  const leafLefts = lines
    .filter((line): line is Extract<ConfigTreeLine, { kind: 'leaf' }> => line.kind === 'leaf')
    .map((line) => `${'  '.repeat(line.depth)}${line.key}`);
  const width = leafLefts.reduce((max, left) => Math.max(max, left.length), 0);
  const out: string[] = [];
  for (const line of lines) {
    const indent = '  '.repeat(line.depth);
    if (line.kind === 'branch') {
      out.push(`${indent}${style.bold(line.key)}`);
    } else {
      const pad = ' '.repeat(Math.max(2, width + 2 - (indent.length + line.key.length)));
      out.push(`${indent}${style.dim(line.key)}${pad}${formatConfigScalar(line.value)}`);
    }
  }
  return out;
}

/** Human `config list` view: a nested colored tree with leaf keys + values. */
export function formatConfigTree(value: Record<string, unknown>): string {
  const lines: ConfigTreeLine[] = [];
  collectConfigLines(value, 1, lines);
  if (lines.length === 0) return style.dim('config is empty');
  return [style.bold('config list'), ...renderConfigLines(lines)].join('\n');
}

/** Human `config get|set` detail: a scalar on one line, an object as a nested tree. */
export function formatConfigDetail(
  title: string,
  key: string,
  value: unknown,
  extra: Array<[string, string]> = [],
): string {
  const labelWidth = Math.max(5, ...extra.map(([label]) => label.length));
  const out = [style.bold(title), `  ${style.dim('key'.padEnd(labelWidth))}  ${key}`];
  if (isPlainObject(value) && Object.keys(value).length > 0) {
    out.push(`  ${style.dim('value'.padEnd(labelWidth))}`);
    const lines: ConfigTreeLine[] = [];
    collectConfigLines(value, 2, lines);
    out.push(...renderConfigLines(lines));
  } else {
    out.push(`  ${style.dim('value'.padEnd(labelWidth))}  ${formatConfigScalar(value)}`);
  }
  for (const [label, textValue] of extra) out.push(`  ${style.dim(label.padEnd(labelWidth))}  ${textValue}`);
  return out.join('\n');
}

function readKey(source: unknown, key: string): unknown {
  let current: unknown = source;
  for (const part of key.split('.')) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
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
        if (ctx.opts.silent) return;
        if (ctx.opts.json) {
          print({ file: ctx.configFile, config: redacted }, ctx.opts);
          return;
        }
        if (ctx.opts.quiet) return;
        process.stdout.write(`${formatConfigTree(redacted)}\n`);
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'get': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config get <key>', ctx.opts);
      const { value } = await controlOrFail(ctx, () => getConfigKey(ctx, key));
      const redactedValue = readKey(redact(store.read()), key);
      const shown = redactedValue === undefined ? value : redactedValue;
      if (ctx.opts.silent) return;
      if (ctx.opts.json) {
        print({ key, value: shown }, ctx.opts);
        return;
      }
      if (ctx.opts.quiet) return;
      process.stdout.write(`${formatConfigDetail('config get', key, shown)}\n`);
      return;
    }
    case 'set': {
      const key = args[1];
      const raw = args[2];
      if (!key || raw === undefined) fail('usage: ocproxy config set <key> <value>', ctx.opts);
      const parsed = parseValue(raw);
      const { value } = await controlOrFail(ctx, () => setConfigKey(ctx, key, parsed));
      const redactedValue = readKey(redact(store.read()), key);
      const shown = redactedValue === undefined ? value : redactedValue;
      const restart = ['port', 'host'].includes(key.split('.')[0] ?? '');
      if (ctx.opts.silent) return;
      if (ctx.opts.json) {
        print({ key, value: shown, restart }, ctx.opts);
        return;
      }
      if (ctx.opts.quiet) return;
      process.stdout.write(
        `${formatConfigDetail('config set', key, shown, [['restart', restart ? 'yes: ocproxy service restart' : 'no']])}\n`,
      );
      return;
    }
    case 'unset': {
      const key = args[1];
      if (!key) fail('usage: ocproxy config unset <key>', ctx.opts);
      const { present } = await controlOrFail(ctx, () => unsetConfigKey(ctx, key));
      show(
        'config unset',
        [
          ['key', key],
          ['present', present ? 'yes' : 'no'],
        ],
        ctx.opts,
        { key, present },
      );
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
      const merge = Boolean(ctx.flags.merge);
      if (ctx.flags['dry-run']) {
        const before = redact(store.read()) as Record<string, unknown>;
        const plan = await controlOrFail(ctx, () => importConfig(ctx, incoming, { merge, dryRun: true }));
        const after = redact(plan.config) as Record<string, unknown>;
        showTable(
          'config import dry-run',
          ['key', 'before', 'after'],
          plan.changed.map((key) => [key, summarize(before[key]), summarize(after[key])]),
          ctx.opts,
          { dry_run: true, keys: plan.changed, kept: plan.kept },
          'no differences',
        );
        return;
      }
      const plan = await controlOrFail(ctx, () => importConfig(ctx, incoming, { merge }));
      show(
        'config import',
        [
          ['file', file],
          ['merged', merge ? 'yes' : 'no'],
          ['changed', plan.changed.join(', ') || 'nothing'],
          [
            'secrets',
            plan.kept.length > 0 ? `kept ${plan.kept.length} redacted value(s) from this config` : 'from file',
          ],
        ],
        ctx.opts,
        { file, merge, changed: plan.changed, kept: plan.kept },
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
