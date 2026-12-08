import { type RuntimeAdapters, configDir, dataDir } from '@ocproxy/core';

export function resolvePaths(runtime: RuntimeAdapters): { configFile: string; dataDir: string } {
  const configOverride = runtime.system.env('OCPROXY_CONFIG');
  const dataOverride = runtime.system.env('OCPROXY_DATA');
  return {
    configFile: configOverride
      ? runtime.path.resolve(configOverride)
      : runtime.path.join(configDir(runtime), 'config.json'),
    dataDir: dataDir(runtime, dataOverride),
  };
}
