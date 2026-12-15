import type { CommandSpec } from './types';

export interface ParsedArgs {
  flags: Record<string, string | boolean>;
  positional: string[];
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

/** Every option flag declared anywhere in the command tree, plus globals. */
function knownFlags(root: CommandSpec): Set<string> {
  const known = new Set(['json', 'j', 'verbose', 'v', 'quiet', 'q', 'help', 'h', 'config']);
  const walk = (spec: CommandSpec) => {
    for (const option of spec.options ?? []) {
      for (const part of option.flags.split(/[\s,]+/)) {
        const name = part.replace(/^-+/, '').replace(/[<>=].*$/, '');
        if (name) known.add(name);
      }
    }
    for (const child of spec.commands ?? []) walk(child);
  };
  walk(root);
  return known;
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

export function parseArgs(argv: string[]): ParsedArgs {
  const flags: Record<string, string | boolean> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] as string;
    if (a.startsWith('--')) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        flags[key] = key === 'header' && typeof flags.header === 'string' ? `${flags.header}\n${next}` : next;
        i++;
      } else flags[key] = true;
    } else if (a.startsWith('-') && a.length === 2) {
      const key = a.slice(1);
      const next = argv[i + 1];
      if (next && !next.startsWith('-')) {
        flags[key] = next;
        i++;
      } else flags[key] = true;
    } else {
      positional.push(a);
    }
  }
  if (flags.j) flags.json = flags.j;
  if (flags.v) flags.verbose = flags.v;
  return { flags, positional };
}
