import type { RuntimeAdapters } from './runtime/contracts';

export function dataDir(runtime: RuntimeAdapters, override?: string): string {
  if (override) return runtime.path.resolve(override);
  const xdg = runtime.system.env('XDG_DATA_HOME');
  if (xdg) return runtime.path.join(xdg, 'ocproxy');
  return runtime.path.join(runtime.system.homedir(), '.local', 'share', 'ocproxy');
}

export function configDir(runtime: RuntimeAdapters, override?: string): string {
  if (override) return runtime.path.resolve(override);
  const xdg = runtime.system.env('XDG_CONFIG_HOME');
  if (xdg) return runtime.path.join(xdg, 'ocproxy');
  return runtime.path.join(runtime.system.homedir(), '.config', 'ocproxy');
}

export function rootDir(runtime: RuntimeAdapters): string {
  const override = runtime.system.env('OC_PROXY_ROOT');
  return override ? runtime.path.resolve(override) : runtime.system.cwd();
}
