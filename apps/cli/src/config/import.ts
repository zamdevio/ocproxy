import {
  CONFIG_SCHEMA_VERSION,
  type Config,
  ConfigSchema,
  createConfigStore,
  redactConfig,
  stripDefaultedBuiltins,
} from '@ocproxy/core';
import { ControlError } from '../control';
import type { CliContext } from '../types';

/**
 * Config import shared by `ocproxy config import` and the dashboard. Every
 * `***` left by a redacted export is put back from the current config at the
 * same path, so token hashes, upstream keys, and the admin token survive a
 * round trip; a real value in the file replaces the current one. Nothing
 * here prints or exits.
 */

const REDACTED = '***';

export interface ConfigImport {
  config: Config;
  merged: boolean;
  /** Top-level keys whose (redacted) value changes. */
  changed: string[];
  /** Dotted paths whose redacted value was kept from the current config. */
  kept: string[];
  /** Dotted paths the schema does not know; they are dropped from the import. */
  unknown: string[];
}

function deepMerge(base: unknown, incoming: unknown): unknown {
  if (isRecord(base) && isRecord(incoming)) {
    const out: Record<string, unknown> = { ...base };
    for (const [key, value] of Object.entries(incoming)) {
      out[key] = key in out ? deepMerge(out[key], value) : value;
    }
    return out;
  }
  return incoming;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function at(source: unknown, path: string[]): unknown {
  let current = source;
  for (const part of path) {
    if (!current || typeof current !== 'object') return undefined;
    current = (current as Record<string, unknown>)[part];
  }
  return current;
}

function restoreRedacted(node: unknown, current: unknown, path: string[], kept: string[], missing: string[]): unknown {
  if (node === REDACTED) {
    const previous = at(current, path);
    if (typeof previous === 'string' && previous !== REDACTED) {
      kept.push(path.join('.'));
      return previous;
    }
    missing.push(path.join('.'));
    return node;
  }
  if (Array.isArray(node)) {
    return node.map((item, index) => restoreRedacted(item, current, [...path, String(index)], kept, missing));
  }
  if (isRecord(node)) {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(node)) {
      out[key] = restoreRedacted(value, current, [...path, key], kept, missing);
    }
    return out;
  }
  return node;
}

/** Collect dotted paths present in `node` but missing from the parsed copy. */
function findUnknown(node: unknown, parsed: unknown, path: string[], out: string[]): void {
  if (isRecord(node)) {
    if (!isRecord(parsed)) {
      out.push(path.join('.') || '(root)');
      return;
    }
    for (const [key, value] of Object.entries(node)) {
      if (!(key in parsed)) {
        out.push([...path, key].join('.'));
        continue;
      }
      findUnknown(value, parsed[key], [...path, key], out);
    }
    return;
  }
  if (Array.isArray(node)) {
    if (!Array.isArray(parsed)) {
      out.push(path.join('.'));
      return;
    }
    for (const [index, item] of node.entries()) {
      findUnknown(item, parsed[index], [...path, String(index)], out);
    }
  }
}

/** Work out the config an import would produce, without writing it. */
export function planConfigImport(current: Config, incoming: unknown, merge: boolean): ConfigImport {
  if (!isRecord(incoming)) throw new ControlError('config must be a JSON object');
  if (incoming.schema_version !== undefined && incoming.schema_version !== CONFIG_SCHEMA_VERSION) {
    throw new ControlError('schema_version is managed by ocproxy config migrate');
  }
  const next = merge ? deepMerge(current, incoming) : incoming;
  const kept: string[] = [];
  const missing: string[] = [];
  const restored = restoreRedacted(next, current, [], kept, missing);
  if (missing.length > 0) {
    const shown = missing.slice(0, 5).join(', ');
    const more = missing.length > 5 ? ` and ${missing.length - 5} more` : '';
    throw new ControlError(
      `redacted values with nothing to keep here: ${shown}${more}. Remove those entries or put the real values in the file`,
    );
  }
  const parsed = ConfigSchema.safeParse(restored);
  if (!parsed.success) throw new ControlError(`invalid config: ${parsed.error.message}`);
  // The schema drops keys it does not know; report them so the caller can warn.
  const unknown: string[] = [];
  findUnknown(restored, parsed.data, [], unknown);
  unknown.sort();
  const stripped = stripDefaultedBuiltins(parsed.data.upstreams);
  const normalized: Config = {
    ...parsed.data,
    upstreams: stripped,
  };
  const currentStripped: Config = { ...current, upstreams: stripDefaultedBuiltins(current.upstreams) };
  const before = redactConfig(currentStripped) as Record<string, unknown>;
  const after = redactConfig(normalized) as Record<string, unknown>;
  const keys = [...new Set([...Object.keys(before), ...Object.keys(after)])].sort();
  const changed = keys.filter((key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]));
  return { config: normalized, merged: merge, changed, kept, unknown };
}

/** Import `incoming` into the config file (unless `dryRun`). */
export function importConfig(
  ctx: CliContext,
  incoming: unknown,
  options: { merge: boolean; dryRun?: boolean },
): ConfigImport {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  if (options.dryRun) return planConfigImport(store.read(), incoming, options.merge);
  let plan: ConfigImport | undefined;
  store.update((draft) => {
    plan = planConfigImport(draft, incoming, options.merge);
    const target = draft as unknown as Record<string, unknown>;
    for (const key of Object.keys(target)) delete target[key];
    Object.assign(target, plan.config);
  });
  return plan as ConfigImport;
}
