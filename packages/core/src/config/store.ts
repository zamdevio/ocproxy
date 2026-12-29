import { type Config, ConfigSchema, loadConfig, stripDefaultedBuiltins } from '../config';
import type { RuntimeAdapters } from '../runtime/contracts';
import { secretsFileFor, splitSecrets, writeSecrets } from '../secrets';

export interface ConfigStore {
  filePath: string;
  read(): Config;
  write(cfg: Config): void;
  update(mutator: (draft: Config) => void): Config;
  get(dotPath: string): unknown;
  set(dotPath: string, value: unknown): Config;
  unset(dotPath: string): Config;
}

function splitPath(dotPath: string): string[] {
  return dotPath.split('.').filter(Boolean);
}

function readAt(target: unknown, parts: string[]): unknown {
  let cur = target;
  for (const part of parts) {
    if (cur === null || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function writeAt(target: Record<string, unknown>, parts: string[], value: unknown): void {
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i] as string;
    const next = cur[part];
    if (next === null || typeof next !== 'object') cur[part] = {};
    cur = cur[part] as Record<string, unknown>;
  }
  cur[parts[parts.length - 1] as string] = value;
}

function deleteAt(target: Record<string, unknown>, parts: string[]): void {
  let cur: Record<string, unknown> = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const next = cur[parts[i] as string];
    if (next === null || typeof next !== 'object') return;
    cur = next as Record<string, unknown>;
  }
  const last = parts[parts.length - 1] as string;
  const parent = cur[last];
  if (Array.isArray(parent)) {
    const index = Number(parts[parts.length - 1]);
    if (Number.isInteger(index)) parent.splice(index, 1);
    return;
  }
  delete cur[last];
}

function parseValue(raw: string): unknown {
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  if (raw === 'null') return null;
  if (raw !== '' && !Number.isNaN(Number(raw))) return Number(raw);
  if (raw.startsWith('[') || raw.startsWith('{')) {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export function createConfigStore(filePath: string, runtime: RuntimeAdapters): ConfigStore {
  const lockPath = `${filePath}.lock`;

  function withLock<T>(fn: () => T): T {
    const dir = runtime.path.dirname(filePath);
    runtime.fs.mkdirp(dir);
    if (!runtime.fs.createExclusive(lockPath, String(runtime.system.pid))) {
      const owner = Number(runtime.fs.readText(lockPath).trim());
      const stale = !owner || !runtime.process.isAlive(owner);
      if (!stale) throw new Error(`config is locked by pid ${owner}`);
      runtime.fs.deleteFile(lockPath);
      if (!runtime.fs.createExclusive(lockPath, String(runtime.system.pid))) {
        throw new Error('could not acquire the config lock');
      }
    }
    try {
      return fn();
    } finally {
      try {
        runtime.fs.deleteFile(lockPath);
      } catch {
        /* already gone */
      }
    }
  }

  const store: ConfigStore = {
    filePath,
    read: () =>
      loadConfig(
        filePath,
        runtime,
        runtime.path.join(runtime.path.dirname(runtime.path.dirname(filePath)), 'data', 'failover.json'),
      ),
    write(cfg) {
      const parsed = ConfigSchema.parse(cfg);
      // Built-ins stay in code: persist only entries that differ from their
      // compiled defaults (i.e. real user overrides).
      parsed.upstreams = stripDefaultedBuiltins(parsed.upstreams);
      // Secrets split: plaintext secrets move to the 0600 secrets file, so the
      // config on disk stays exportable and redacted by construction.
      const { config: clean, secrets } = splitSecrets(parsed as unknown as Record<string, unknown>);
      writeSecrets(runtime, secretsFileFor(filePath, runtime), secrets);
      const tmp = `${filePath}.${runtime.system.pid}.tmp`;
      runtime.fs.writeText(tmp, `${JSON.stringify(clean, null, 2)}\n`);
      runtime.fs.chmod(tmp, 0o600);
      runtime.fs.rename(tmp, filePath);
      runtime.fs.chmod(filePath, 0o600);
    },
    update(mutator) {
      return withLock(() => {
        const cfg = loadConfig(filePath, runtime);
        mutator(cfg);
        store.write(cfg);
        return cfg;
      });
    },
    get(dotPath) {
      return readAt(store.read(), splitPath(dotPath));
    },
    set(dotPath, value) {
      return store.update((cfg) => {
        writeAt(cfg as unknown as Record<string, unknown>, splitPath(dotPath), value);
      });
    },
    unset(dotPath) {
      return store.update((cfg) => {
        deleteAt(cfg as unknown as Record<string, unknown>, splitPath(dotPath));
      });
    },
  };
  return store;
}

export { parseValue };
