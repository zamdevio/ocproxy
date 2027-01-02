import type { CommandSpec } from './types';

export interface ParsedArgs {
  flags: Record<string, string | boolean>;
  positional: string[];
}

type FlagKind = 'boolean' | 'value' | 'optional';

interface FlagInfo {
  kind: FlagKind;
  repeat: boolean;
}

/** Flags any command may accept; unknown ones draw a typo hint on stderr. */

/** Nearest known flag within one edit (typos like --expires vs --expired). */
function suggest(flag: string, known: Set<string>): string | null {
  for (const candidate of known) {
    if (candidate.length !== flag.length) continue;
    let diff = 0;
    for (let i = 0; i < candidate.length; i++) {
      if (candidate[i] !== flag[i]) diff++;
      if (diff > 1) break;
    }
    if (diff === 1) return candidate;
  }
  return null;
}

function splitOutside(text: string, sep: string): string[] {
  const parts: string[] = [];
  let current = '';
  let depth = 0;
  for (const char of text) {
    if (char === '<' || char === '[') depth++;
    if (char === '>' || char === ']') depth = Math.max(0, depth - 1);
    if (char === sep && depth === 0) {
      parts.push(current);
      current = '';
      continue;
    }
    current += char;
  }
  parts.push(current);
  return parts;
}

function optionParts(flags: string): string[] {
  return splitOutside(flags, ',')
    .flatMap((chunk) => splitOutside(chunk, '|'))
    .map((part) => part.trim())
    .filter((part) => part.startsWith('-'));
}

function flagName(part: string): string {
  return part
    .replace(/^-+/, '')
    .replace(/[<\[=].*$/, '')
    .trim();
}

function flagKind(part: string, summary: string): FlagKind {
  if (/\[[^\]]+\]/.test(part)) return 'optional';
  if (/<[^>]+>/.test(part)) return /\bbare\b/i.test(summary) ? 'optional' : 'value';
  return 'boolean';
}

function stronger(current: FlagKind | undefined, next: FlagKind): FlagKind {
  if (current === 'value' || next === 'value') return 'value';
  if (current === 'optional' || next === 'optional') return 'optional';
  return 'boolean';
}

/** Every option flag declared anywhere in the command tree, plus globals. */
function flagCatalog(root?: CommandSpec): Map<string, FlagInfo> {
  const catalog = new Map<string, FlagInfo>([
    ['json', { kind: 'boolean', repeat: false }],
    ['j', { kind: 'boolean', repeat: false }],
    ['verbose', { kind: 'boolean', repeat: false }],
    ['v', { kind: 'boolean', repeat: false }],
    ['quiet', { kind: 'boolean', repeat: false }],
    ['q', { kind: 'boolean', repeat: false }],
    ['help', { kind: 'boolean', repeat: false }],
    ['h', { kind: 'boolean', repeat: false }],
    ['config', { kind: 'value', repeat: false }],
  ]);
  if (!root) return catalog;
  const walk = (spec: CommandSpec) => {
    for (const option of spec.options ?? []) {
      for (const part of optionParts(option.flags)) {
        const name = flagName(part);
        if (!name) continue;
        const kind = flagKind(part, option.summary);
        const previous = catalog.get(name);
        catalog.set(name, {
          kind: stronger(previous?.kind, kind),
          repeat: previous?.repeat === true || name === 'header',
        });
      }
    }
    for (const child of spec.commands ?? []) walk(child);
  };
  walk(root);
  return catalog;
}

function knownFlags(root: CommandSpec): Set<string> {
  return new Set(flagCatalog(root).keys());
}

export function unknownFlagHints(flags: Record<string, string | boolean>, root?: CommandSpec): string[] {
  const known = root ? knownFlags(root) : new Set<string>();
  const hints: string[] = [];
  for (const flag of Object.keys(flags)) {
    if (known.has(flag)) continue;
    const suggestion = suggest(flag, known);
    hints.push(suggestion ? `unknown flag --${flag}; did you mean --${suggestion}?` : `unknown flag --${flag}`);
  }
  return hints;
}

function assign(flags: Record<string, string | boolean>, key: string, value: string | boolean, repeat: boolean): void {
  if (repeat && typeof value === 'string' && typeof flags[key] === 'string') {
    flags[key] = `${flags[key]}\n${value}`;
    return;
  }
  flags[key] = value;
}

function takesValue(kind: FlagKind, next: string | undefined): next is string {
  if (!next || next.startsWith('-')) return false;
  return kind === 'value' || kind === 'optional';
}

export function parseArgs(argv: string[], root?: CommandSpec): ParsedArgs {
  const catalog = flagCatalog(root);
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const raw = argv[i] as string;
    if (raw.startsWith('--')) {
      const body = raw.slice(2);
      const eq = body.indexOf('=');
      const key = eq >= 0 ? body.slice(0, eq) : body;
      const info = catalog.get(key) ?? { kind: 'boolean' as const, repeat: false };
      if (eq >= 0) {
        const value = body.slice(eq + 1);
        assign(
          flags,
          key,
          info.kind === 'boolean' && (value === 'true' || value === 'false') ? value === 'true' : value,
          info.repeat,
        );
        continue;
      }
      const next = argv[i + 1];
      if (takesValue(info.kind, next)) {
        assign(flags, key, next, info.repeat);
        i++;
      } else assign(flags, key, true, info.repeat);
    } else if (raw.startsWith('-') && raw.length === 2) {
      const key = raw.slice(1);
      const info = catalog.get(key) ?? { kind: 'boolean' as const, repeat: false };
      const next = argv[i + 1];
      if (takesValue(info.kind, next)) {
        assign(flags, key, next, info.repeat);
        i++;
      } else assign(flags, key, true, info.repeat);
    } else if (raw.startsWith('-') && raw.includes('=')) {
      const eq = raw.indexOf('=');
      const key = raw.slice(1, eq);
      const info = catalog.get(key) ?? { kind: 'boolean' as const, repeat: false };
      const value = raw.slice(eq + 1);
      assign(
        flags,
        key,
        info.kind === 'boolean' && (value === 'true' || value === 'false') ? value === 'true' : value,
        info.repeat,
      );
    } else {
      positional.push(raw);
    }
  }
  if (flags.j) flags.json = flags.j;
  if (flags.v) flags.verbose = flags.v;
  if (flags.q) flags.quiet = flags.q;
  return { flags, positional };
}
