/**
 * Git-style leaf diff for config JSON and backup previews. Rows are hunk
 * groups: a `··· N unchanged ···` marker for skipped rows, one unchanged
 * context row, then the `-` and `+` change rows. Unchanged configs collapse
 * to a single count marker, so a big config shows only the changes with just
 * enough context to place them.
 */

export type DiffRow =
  | { kind: 'same'; text: string }
  | { kind: 'del'; text: string }
  | { kind: 'add'; text: string }
  | { kind: 'gap'; text: string };

/** Leaves of a JSON object as a dotted key → JSON-stringified value map. */
export function flattenConfig(value: unknown, prefix = '', out: Map<string, string> = new Map()): Map<string, string> {
  if (value !== undefined && value !== null && typeof value === 'object' && !Array.isArray(value)) {
    for (const [key, child] of Object.entries(value)) {
      flattenConfig(child, prefix ? `${prefix}.${key}` : key, out);
    }
  } else {
    out.set(prefix, value === undefined ? '<unset>' : typeof value === 'string' ? value : JSON.stringify(value));
  }
  return out;
}

export interface DiffOptions {
  /** Show `***` instead of the value for keys this returns true for. */
  mask?: (key: string) => boolean;
  /** Unchanged rows kept next to each change hunk. Default 1. */
  context?: number;
}

function format(key: string, value: string, masked: boolean): string {
  return `${key} = ${masked ? '***' : value}`;
}

function gap(count: number): DiffRow {
  return { kind: 'gap', text: `··· ${count} unchanged key(s) ···` };
}

/** Hunk-grouped change rows between two flattened configs. */
export function diffRows(current: unknown, incoming: unknown, options: DiffOptions = {}): DiffRow[] {
  const before = flattenConfig(current);
  const after = flattenConfig(incoming);
  const context = Math.max(0, options.context ?? 1);
  const mask = options.mask ?? (() => false);
  const order = [...before.keys(), ...[...after.keys()].filter((key) => !before.has(key))];
  const out: DiffRow[] = [];
  let pending: Array<{ kind: 'same'; text: string }> = [];

  // Emit `count` context rows, collapsing the skipped rest into a gap marker.
  const emitContext = (count: number, trailing: boolean) => {
    if (count === 0) return;
    if (count <= context) {
      for (const row of pending.slice(0, count)) out.push(row);
    } else if (trailing) {
      out.push(gap(count));
    } else {
      out.push(gap(count - context));
      for (const row of pending.slice(-context)) out.push(row);
    }
    pending = [];
  };

  for (const key of order) {
    const was = before.get(key);
    const now = after.get(key);
    if (was === now) {
      pending.push({ kind: 'same', text: format(key, was ?? '', mask(key)) });
      continue;
    }
    emitContext(pending.length, false);
    if (was !== undefined) out.push({ kind: 'del', text: format(key, was, mask(key)) });
    if (now !== undefined) out.push({ kind: 'add', text: format(key, now, mask(key)) });
  }
  emitContext(pending.length, true);
  if (out.length === 0 && pending.length > 0) {
    // Identical configs: one marker for everything, nothing else.
    return [gap(pending.length)];
  }
  return out;
}
