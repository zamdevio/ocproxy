import { type RuntimeAdapters, loadConfig, resolvePathSet } from '@ocproxy/core';

/**
 * Failover configuration, shared with the dashboard (`/api/failover` writes
 * the same file). When a candidate upstream fails (429, 5xx, network error or
 * timeout) the data plane walks the client's remaining upstreams until one
 * answers or `max_retries` attempts are spent.
 */

export interface FailoverConfig {
  enabled: boolean;
  max_retries: number;
}

const DEFAULTS: FailoverConfig = { enabled: true, max_retries: 3 };

export function failoverFile(runtime: RuntimeAdapters): string {
  return runtime.path.join(resolvePathSet(runtime).data, 'failover.json');
}

export function readFailoverConfig(runtime: RuntimeAdapters): FailoverConfig {
  try {
    const file = failoverFile(runtime);
    const paths = resolvePathSet(runtime);
    const cfg = loadConfig(paths.config, runtime).failover;
    if (cfg) return { enabled: cfg.enabled, max_retries: cfg.max_retries };
    if (runtime.fs.statKind(file) !== 'file') return DEFAULTS;
    const parsed = JSON.parse(runtime.fs.readText(file)) as Partial<FailoverConfig>;
    return {
      enabled: parsed.enabled !== false,
      max_retries: Number(parsed.max_retries) > 0 ? Math.floor(Number(parsed.max_retries)) : DEFAULTS.max_retries,
    };
  } catch {
    return DEFAULTS;
  }
}

/** Should the request move to the next candidate upstream after this result? */
export function shouldFailOver(status: number, networkError: boolean, config: FailoverConfig): boolean {
  if (!config.enabled) return false;
  if (networkError) return true;
  return status === 429 || status >= 500;
}
