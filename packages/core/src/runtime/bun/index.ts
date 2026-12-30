import type { RuntimeAdapters } from '../contracts';
import { sharedCryptoRuntime } from '../shared/crypto';
import { sharedFsRuntime } from '../shared/fs';
import { sharedPathRuntime } from '../shared/path';
import { sharedSystemRuntime } from '../shared/system';
import { bunNetworkRuntime } from './network';
import { bunProcessRuntime } from './process';
import { bunServerRuntime } from './server';

export function createBunRuntimeAdapters(): RuntimeAdapters {
  return {
    kind: 'bun',
    fs: sharedFsRuntime,
    path: sharedPathRuntime,
    system: sharedSystemRuntime,
    network: { ...bunNetworkRuntime },
    crypto: sharedCryptoRuntime,
    process: bunProcessRuntime,
    server: bunServerRuntime,
  };
}
