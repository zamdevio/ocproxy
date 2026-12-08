import { defineConfig } from '@expgov/cli/core';

// Publish-gate surface for the SDK-shaped core package.
export default defineConfig({
  packageName: '@ocproxy/core',
  core: {
    dir: 'packages/core',
    rootBarrel: 'packages/core/src/index.ts',
    subpaths: { '.': 'src/index.ts' },
  },
  tsconfig: 'tsconfig.base.json',
  cache: { dir: '.expgov/cache' },
  git: { tagPattern: 'v*', timelineBarrelPath: 'packages/core/src/index.ts' },
  tiers: {
    tag: { name: 'sdkTier', precedence: 'tag' },
    policies: { stable: { rules: { rootFlat: 'allow' } } },
    stable: { exact: [] },
  },
});
