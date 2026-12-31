import { resolvePathSet } from '../paths';
import type { RuntimeAdapters } from '../runtime';

/**
 * Per client token last-used timestamps (ms). One shared file covers regular
 * tokens and node-link tokens; the filename predates the generalization.
 */
function seenFile(runtime: RuntimeAdapters): string {
  const paths = resolvePathSet(runtime);
  return runtime.path.join(paths.state, 'node-link-seen.json');
}

export function readNodeTokenSeen(runtime: RuntimeAdapters): Record<string, number> {
  try {
    const file = seenFile(runtime);
    if (runtime.fs.statKind(file) !== 'file') return {};
    const parsed = JSON.parse(runtime.fs.readText(file)) as Record<string, unknown>;
    const out: Record<string, number> = {};
    for (const [name, value] of Object.entries(parsed)) {
      const n = Number(value);
      if (Number.isFinite(n) && n > 0) out[name] = n;
    }
    return out;
  } catch {
    return {};
  }
}

/** Last flush time per token so hot tokens do not rewrite the file per request. */
const FLUSH_INTERVAL_MS = 60_000;
const lastFlush = new Map<string, number>();

/** Best-effort; never throws into the request path. */
export function touchNodeTokenSeen(runtime: RuntimeAdapters, clientName: string, at = runtime.system.now()): void {
  try {
    const last = lastFlush.get(clientName) ?? 0;
    if (at - last < FLUSH_INTERVAL_MS) return;
    lastFlush.set(clientName, at);
    const paths = resolvePathSet(runtime);
    runtime.fs.mkdirp(paths.state);
    const file = seenFile(runtime);
    const current = readNodeTokenSeen(runtime);
    current[clientName] = at;
    runtime.fs.writeText(file, `${JSON.stringify(current)}\n`);
    runtime.fs.chmod(file, 0o600);
  } catch {
    /* ignore */
  }
}

/** Force-write regardless of the throttle (tests, explicit rotations). */
export function flushNodeTokenSeen(runtime: RuntimeAdapters, clientName: string, at = runtime.system.now()): void {
  try {
    lastFlush.delete(clientName);
    const paths = resolvePathSet(runtime);
    runtime.fs.mkdirp(paths.state);
    const file = seenFile(runtime);
    const current = readNodeTokenSeen(runtime);
    current[clientName] = at;
    runtime.fs.writeText(file, `${JSON.stringify(current)}\n`);
    runtime.fs.chmod(file, 0o600);
  } catch {
    /* ignore */
  }
}

export function clearNodeTokenSeen(runtime: RuntimeAdapters, clientName: string): void {
  try {
    const paths = resolvePathSet(runtime);
    const file = seenFile(runtime);
    if (runtime.fs.statKind(file) !== 'file') return;
    const current = readNodeTokenSeen(runtime);
    if (!(clientName in current)) return;
    delete current[clientName];
    runtime.fs.writeText(file, `${JSON.stringify(current)}\n`);
  } catch {
    /* ignore */
  }
}
