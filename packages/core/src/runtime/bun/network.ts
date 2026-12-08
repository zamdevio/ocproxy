import type { RuntimeNetworkPort } from '../contracts';
import { sharedNetworkRuntime } from '../shared/network';

export const bunNetworkRuntime: RuntimeNetworkPort = {
  ...sharedNetworkRuntime,
  fetchViaProxy: (input, init, proxyUrl) =>
    fetch(input, { ...init, proxy: proxyUrl } as RequestInit & { proxy: string }),
};
