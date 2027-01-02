import { type Config, loadConfig } from '../config';
import { failoverFile } from '../paths';
import type { RuntimeAdapters } from '../runtime/contracts';
import { secretsFileFor } from '../secrets';

/**
 * Hot-reloading config loader with a last-good fallback.
 *
 * The file is re-read (and re-parsed) on every `load()`, so edits apply
 * without a restart. If an edit is invalid, the loader keeps serving the last
 * valid config instead of breaking the running server, and exposes the error
 * until the file parses again. Only a config that was never valid throws.
 */
export interface ConfigLoader {
  load(): Config;
  /** The error from the latest reload attempt, or null when the file is valid. */
  error(): string | null;
  lastGood(): Config | null;
}

export function createConfigLoader(filePath: string, runtime: RuntimeAdapters): ConfigLoader {
  let lastText: string | null = null;
  let lastGood: Config | null = null;
  let lastError: string | null = null;

  return {
    load(): Config {
      const text = runtime.fs.exists(filePath) ? runtime.fs.readText(filePath) : '';
      const secretsFile = secretsFileFor(filePath, runtime);
      const secretsText = runtime.fs.exists(secretsFile) ? runtime.fs.readText(secretsFile) : '';
      const legacyFailover = failoverFile(runtime);
      const failoverText = runtime.fs.exists(legacyFailover) ? runtime.fs.readText(legacyFailover) : '';
      const cacheKey = `${text}\0${secretsText}\0${failoverText}`;
      if (lastGood && cacheKey === lastText && lastError === null) return lastGood;
      lastText = cacheKey;
      try {
        const config = loadConfig(filePath, runtime);
        lastGood = config;
        lastError = null;
        return config;
      } catch (e) {
        lastError = String((e as Error).message);
        if (lastGood) return lastGood;
        throw e;
      }
    },
    error: () => lastError,
    lastGood: () => lastGood,
  };
}
