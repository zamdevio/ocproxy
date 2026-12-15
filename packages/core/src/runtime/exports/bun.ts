/** Bun runtime surface. Import from `@ocproxy/core/runtime/bun`. */

export { createBunRuntimeAdapters } from '../bun';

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
