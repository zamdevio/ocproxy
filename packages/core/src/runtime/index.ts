/** Runtime package entry — `@ocproxy/core/runtime`. */

export type * as contracts from './contracts';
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
} from './contracts';

export { createRuntimeAdaptersForKind } from './factory';
export { assertRuntimeAdapters } from './guards';
