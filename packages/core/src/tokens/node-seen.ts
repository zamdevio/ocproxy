import { resolvePathSet } from '../paths';
import type { RuntimeAdapters } from '../runtime';

/**
 * Per node-session client last-used timestamps (ms). Worker Sessions → Nodes.
 * On-disk filename kept for existing installs.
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

/** Best-effort; never throws into the request path. */
export function touchNodeTokenSeen(runtime: RuntimeAdapters, clientName: string, at = runtime.system.now()): void {
  try {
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
    const current = readNodeTokenSeen(runtime);
    if (!(clientName in current)) return;
    delete current[clientName];
    const file = seenFile(runtime);
    runtime.fs.writeText(file, `${JSON.stringify(current)}\n`);
  } catch {
    /* ignore */
  }
}
