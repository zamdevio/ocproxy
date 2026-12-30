import { createConfigStore } from '@ocproxy/core';
import { fail } from '../output';
import type { CliContext } from '../types';

export interface UpstreamNameResolution {
  kept: string[];
  ignored: Array<{ name: string; suggestion: string | null }>;
  available: string[];
}

function editDistance(a: string, b: string): number {
  const left = a.toLowerCase();
  const right = b.toLowerCase();
  const prev = Array.from({ length: right.length + 1 }, (_, index) => index);
  for (let i = 1; i <= left.length; i++) {
    let diagonal = prev[0] ?? 0;
    prev[0] = i;
    for (let j = 1; j <= right.length; j++) {
      const above = prev[j] ?? 0;
      const cost = left[i - 1] === right[j - 1] ? 0 : 1;
      prev[j] = Math.min(above + 1, (prev[j - 1] ?? 0) + 1, diagonal + cost);
      diagonal = above;
    }
  }
  return prev[right.length] ?? Math.max(left.length, right.length);
}

/** Closest configured upstream name, when the typed value looks like a typo. */
export function suggestUpstream(name: string, available: string[]): string | null {
  const typed = name.trim().toLowerCase();
  if (!typed || available.length === 0) return null;
  let best: string | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const candidate of available) {
    const other = candidate.toLowerCase();
    const distance = editDistance(typed, other);
    const prefix = other.startsWith(typed) || typed.startsWith(other);
    const contains = other.includes(typed) || typed.includes(other);
    const limit = Math.max(2, Math.floor(Math.max(typed.length, other.length) / 3));
    if (distance > limit && !prefix && !(contains && typed.length >= 3)) continue;
    const score = distance - (prefix ? 0.5 : 0);
    if (score < bestScore) {
      bestScore = score;
      best = candidate;
    }
  }
  return best;
}

export function resolveUpstreamNames(
  requested: string[],
  upstreams: Record<string, { enabled?: boolean } | undefined>,
): UpstreamNameResolution {
  const available = Object.keys(upstreams);
  const kept: string[] = [];
  const ignored: Array<{ name: string; suggestion: string | null }> = [];
  for (const raw of requested) {
    const name = raw.trim();
    if (!name) continue;
    const exact =
      available.find((item) => item === name) ?? available.find((item) => item.toLowerCase() === name.toLowerCase());
    if (exact) {
      if (!kept.includes(exact)) kept.push(exact);
      continue;
    }
    ignored.push({ name, suggestion: suggestUpstream(name, available) });
  }
  return { kept, ignored, available };
}

function availableLine(available: string[]): string {
  return available.length > 0 ? available.join(', ') : '(none)';
}

/**
 * Keep configured upstream names, ignore unknown ones, and tell the user
 * what is available plus a likely correction when the name looks like a typo.
 * Returns undefined when the caller did not pass a list.
 */
export function acceptUpstreamNames(ctx: CliContext, requested: string[] | undefined): string[] | undefined {
  if (!requested) return undefined;
  const upstreams = createConfigStore(ctx.configFile, ctx.runtime).read().upstreams;
  const resolved = resolveUpstreamNames(requested, upstreams);
  for (const item of resolved.ignored) {
    const hint = item.suggestion ? `; did you mean '${item.suggestion}'?` : '';
    process.stderr.write(`⚠ ignoring unknown provider '${item.name}'${hint}\n`);
  }
  if (resolved.ignored.length > 0) {
    process.stderr.write(`available providers: ${availableLine(resolved.available)}\n`);
  }
  if (resolved.kept.length === 0) {
    fail(`no known providers in that list. available: ${availableLine(resolved.available)}`, ctx.opts);
  }
  for (const name of resolved.kept) {
    if (upstreams[name]?.enabled === false) {
      process.stderr.write(
        `⚠ provider '${name}' is disabled; requests will 403 until you run: ocproxy provider enable ${name}\n`,
      );
    }
  }
  return resolved.kept;
}

export function unknownUpstreamError(
  requested: string[],
  upstreams: Record<string, { enabled?: boolean } | undefined>,
): string | null {
  const resolved = resolveUpstreamNames(requested, upstreams);
  if (resolved.ignored.length === 0) return null;
  const parts = resolved.ignored.map((item) =>
    item.suggestion ? `'${item.name}' (did you mean '${item.suggestion}'?)` : `'${item.name}'`,
  );
  return `unknown provider ${parts.join(', ')}. available: ${availableLine(resolved.available)}`;
}
