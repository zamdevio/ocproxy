import type { RuntimeAdapters } from './runtime/contracts';

/** Every durable location the CLI owns, one responsibility each. */
export interface PathSet {
  /** Configuration: config.json, tokens. */
  config: string;
  /** Durable data: nodes, fingerprint captures, model catalogs. */
  data: string;
  /** State that survives restarts: usage rollups, sessions, service records. */
  state: string;
  /** Regenerable: model cache, web build cache. Safe to delete. */
  cache: string;
  /** Log files. */
  logs: string;
  /** Ephemeral: pid files, sockets, locks. */
  runtime: string;
}

const ENV_KEYS: Record<keyof PathSet, string> = {
  config: 'OCPROXY_CONFIG_DIR',
  data: 'OCPROXY_DATA_DIR',
  state: 'OCPROXY_STATE_DIR',
  cache: 'OCPROXY_CACHE_DIR',
  logs: 'OCPROXY_LOG_DIR',
  runtime: 'OCPROXY_RUNTIME_DIR',
};

function platformDefaults(runtime: RuntimeAdapters): PathSet {
  const { system, path } = runtime;
  const home = system.homedir();

  if (system.platform === 'win32') {
    const roaming = system.env('APPDATA') ?? path.join(home, 'AppData', 'Roaming');
    const local = system.env('LOCALAPPDATA') ?? path.join(home, 'AppData', 'Local');
    const base = path.join(local, 'ocproxy');
    return {
      config: path.join(roaming, 'ocproxy'),
      data: base,
      state: path.join(base, 'state'),
      cache: path.join(base, 'cache'),
      logs: path.join(base, 'logs'),
      runtime: path.join(base, 'run'),
    };
  }

  if (system.platform === 'darwin') {
    const support = path.join(home, 'Library', 'Application Support', 'ocproxy');
    return {
      config: support,
      data: support,
      state: path.join(support, 'state'),
      cache: path.join(home, 'Library', 'Caches', 'ocproxy'),
      logs: path.join(home, 'Library', 'Logs', 'ocproxy'),
      runtime: path.join(support, 'run'),
    };
  }

  // Linux and other XDG systems.
  const configHome = system.env('XDG_CONFIG_HOME') ?? path.join(home, '.config');
  const dataHome = system.env('XDG_DATA_HOME') ?? path.join(home, '.local', 'share');
  const stateHome = system.env('XDG_STATE_HOME') ?? path.join(home, '.local', 'state');
  const cacheHome = system.env('XDG_CACHE_HOME') ?? path.join(home, '.cache');
  const runtimeHome = system.env('XDG_RUNTIME_DIR');
  const state = path.join(stateHome, 'ocproxy');
  return {
    config: path.join(configHome, 'ocproxy'),
    data: path.join(dataHome, 'ocproxy'),
    state,
    cache: path.join(cacheHome, 'ocproxy'),
    logs: path.join(state, 'logs'),
    runtime: runtimeHome ? path.join(runtimeHome, 'ocproxy') : path.join(state, 'run'),
  };
}

export function resolvePathSet(runtime: RuntimeAdapters, overrides: Partial<PathSet> = {}): PathSet {
  const { system, path } = runtime;
  const out = platformDefaults(runtime);

  const home = system.env('OCPROXY_HOME');
  if (home) {
    const base = path.resolve(home);
    for (const key of Object.keys(out) as Array<keyof PathSet>) {
      out[key] = key === 'config' ? base : path.join(base, key);
    }
  }

  for (const key of Object.keys(out) as Array<keyof PathSet>) {
    const env = system.env(ENV_KEYS[key]);
    if (env) out[key] = path.resolve(env);
    const override = overrides[key];
    if (override) out[key] = path.resolve(override);
  }
  return out;
}

export function ensurePathSet(runtime: RuntimeAdapters, paths: PathSet): void {
  for (const dir of Object.values(paths)) {
    runtime.fs.mkdirp(dir);
    runtime.fs.chmod(dir, 0o700);
  }
}

export const FILES = {
  config: 'config.json',
  secrets: 'secrets.json',
  nodes: 'nodes.json',
  modelsCache: 'models',
  fingerprint: 'fingerprint',
} as const;

export function configFile(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.config, FILES.config);
}

/** Secrets live beside the config file, so a custom `--config` path works too. */
export function secretsFile(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.config, FILES.secrets);
}

export function nodesFile(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.data, FILES.nodes);
}

export function failoverFile(runtime: RuntimeAdapters): string {
  return runtime.path.join(resolvePathSet(runtime).data, 'failover.json');
}

export function serviceStateFile(runtime: RuntimeAdapters, paths: PathSet, name: string): string {
  return runtime.path.join(paths.runtime, `${name}.json`);
}

export function serviceLogFile(runtime: RuntimeAdapters, paths: PathSet, name: string): string {
  return runtime.path.join(paths.logs, `${name}.log`);
}

export function cacheDir(runtime: RuntimeAdapters, paths: PathSet, ...parts: string[]): string {
  return runtime.path.join(paths.cache, ...parts);
}
