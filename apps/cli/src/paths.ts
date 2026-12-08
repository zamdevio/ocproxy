import { type PathSet, type RuntimeAdapters, configFile, ensurePathSet, resolvePathSet } from '@ocproxy/core';

export function resolvePaths(
  runtime: RuntimeAdapters,
  overrides: Partial<PathSet> = {},
): { paths: PathSet; configFile: string } {
  const paths = resolvePathSet(runtime, overrides);
  return { paths, configFile: configFile(runtime, paths) };
}

export { ensurePathSet };
