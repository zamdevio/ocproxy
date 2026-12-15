/** Node runtime surface. Import from `@ocproxy/core/runtime/node`. */

export { createNodeRuntimeAdapters } from '../node';

export type * as contracts from '../contracts';
export type {
  RuntimeAdapters,
  RuntimeCryptoPort,
  RuntimeDirEntry,
  RuntimeFsPort,
  RuntimeKind,
  RuntimeNetworkPort,
  RuntimePathPort,
  RuntimeProcessPort,
  RuntimeProcessResult,
  RuntimeServerPort,
  RuntimeSystemPort,
  ServerHandle,
} from '../contracts';
