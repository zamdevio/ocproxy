import type { RuntimeAdapters } from '../contracts';
import { sharedCryptoRuntime } from '../shared/crypto';
import { sharedFsRuntime } from '../shared/fs';
import { sharedNetworkRuntime } from '../shared/network';
import { sharedPathRuntime } from '../shared/path';
import { sharedSystemRuntime } from '../shared/system';
import { nodeProcessRuntime } from './process';
import { nodeServerRuntime } from './server';

export function createNodeRuntimeAdapters(): RuntimeAdapters {
  return {
    kind: 'node',
    fs: sharedFsRuntime,
    path: sharedPathRuntime,
    system: sharedSystemRuntime,
    network: { ...sharedNetworkRuntime },
    crypto: sharedCryptoRuntime,
    process: nodeProcessRuntime,
    server: nodeServerRuntime,
  };
}
