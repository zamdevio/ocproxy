import type { RuntimeAdapters } from '../contracts';
import { sharedFsRuntime } from '../shared/fs';
import { sharedNetworkRuntime } from '../shared/network';
import { sharedPathRuntime } from '../shared/path';
import { sharedSystemRuntime } from '../shared/system';
import { bunProcessRuntime } from './process';
import { bunServerRuntime } from './server';

export function createBunRuntimeAdapters(): RuntimeAdapters {
  return {
    kind: 'bun',
    fs: sharedFsRuntime,
    path: sharedPathRuntime,
    system: sharedSystemRuntime,
    network: sharedNetworkRuntime,
    process: bunProcessRuntime,
    server: bunServerRuntime,
  };
}
