import type { RuntimeNetworkPort } from '../contracts';

export const sharedNetworkRuntime: RuntimeNetworkPort = {
  fetch: (input, init) => fetch(input, init),
};
