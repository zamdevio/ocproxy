/**
 * @ocproxy/core public barrel — explicit named + namespace re-exports
 * for expgov inventoriability (no `export * from`).
 */

// --- ./paths ---
export * as paths from './paths';
export {
  FILES,
  cacheDir,
  configFile,
  ensurePathSet,
  failoverFile,
  nodesFile,
  resolvePathSet,
  secretsFile,
  serviceLogFile,
  serviceStateFile,
} from './paths';
export type { PathSet } from './paths';

// --- ./config ---
export * as config from './config';
export {
  ACCESS_CAPABILITIES,
  AccessSurfaceSchema,
  BUILTIN_NAMES,
  BUILTIN_UPSTREAMS,
  ClientSchema,
  ConfigSchema,
  ContextSchema,
  FORMAT_TYPES,
  FormatSchema,
  PROBE_STATES,
  RuleSchema,
  SESSION_MODES,
  UPSTREAM_ID_RE,
  UpstreamSchema,
  builtinDefaults,
  isBuiltinUpstream,
  loadConfig,
  mergeBuiltinUpstreams,
  saveConfig,
  stripBuiltinDefaultFields,
  stripDefaultedBuiltins,
} from './config';
export type {
  AccessCapability,
  AccessSurface,
  BuiltinUpstream,
  ClientConfig,
  Config,
  FormatConfig,
  FormatType,
  ProbeState,
  RuleConfig,
  SessionMode,
  UpstreamConfig,
} from './config';

// --- ./logger ---
export * as logger from './logger';
export { createLogger } from './logger';
export type { LogLevel } from './logger';

// --- ./runtime/contracts ---
export type * as contracts from './runtime/contracts';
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
} from './runtime/contracts';

// --- ./config-store ---
export * as configStore from './config/store';
export {
  createConfigStore,
  parseValue,
  readConfigPath,
} from './config/store';
export type { ConfigStore } from './config/store';

// --- ./config-loader ---
export * as configLoader from './config/loader';
export { createConfigLoader } from './config/loader';
export type { ConfigLoader } from './config/loader';

// --- ./migrations ---
export * as migrations from './migrations';
export {
  CONFIG_MIGRATIONS,
  CONFIG_SCHEMA_VERSION,
  migrateConfigRaw,
  upstreamIdFromName,
} from './migrations';
export type {
  ConfigMigration,
  MigrationResult,
} from './migrations';

// --- ./logs ---
export * as logs from './logs';
export {
  AUDIT_RETENTION,
  DEFAULT_ROTATION,
  USAGE_RETENTION_DAYS,
  pruneDayFiles,
  rotateIfNeeded,
} from './logs';
export type { RotationOptions } from './logs';

// --- ./db ---
export * as db from './db';
export { STATE_DB_VERSION, migrateStateDb, openStateDb, stateDbFile } from './db';

// --- ./retention ---
export * as retention from './retention';
export {
  DEFAULT_RETENTION,
  RETENTION_PRESETS,
  parseRetention,
  pruneJsonlOlderThan,
  pruneJsonlTree,
  pruneRotatedLogsOlderThan,
  pruneUsageOlderThan,
  resolveRetention,
  retentionMs,
} from './retention';
export type { RetentionPolicy, RetentionPreset } from './retention';

// --- ./expose ---
export * as expose from './expose';
export {
  classifyCliFailure,
  cloudflaredAvailable,
  cloudflaredVersion,
  formatCliFailure,
  tailscaleAvailable,
  tailscaleIp,
  tailscaleStatus,
} from './expose';
export type {
  CliFailure,
  ExposureMode,
  ExposureStatus,
  ExternalTool,
} from './expose';

// --- ./tokens ---
export * as tokens from './tokens';
export {
  TOKEN_PREFIX,
  isExpired,
  mintToken,
  parseExpiry,
  rotateToken,
  tokenHash,
  tokenPrefix,
  verifyPreviousToken,
  verifyToken,
} from './tokens';
export type {
  RotationRecord,
  StoredTokenFields,
  TokenRecord,
} from './tokens';

// --- ./auth ---
export * as auth from './auth';
export {
  hasAdminToken,
  mintAdminToken,
  verifyAdminToken,
} from './auth';

// --- ./audit ---
export * as audit from './audit';
export {
  appendAudit,
  auditPrefix,
  clearAuditRows,
  pruneAuditRows,
  readAuditEntries,
  upstreamDetail,
} from './audit';
export type { AuditEntry, AuditRecord } from './audit';

// --- ./pairing ---
export * as pairing from './pairing';
export {
  PAIRING_PREFIX,
  PAIRING_TTL_MS,
  clearPairingRecord,
  isPairingExpired,
  mintPairingSecret,
  pairingFile,
  readPairingRecord,
  verifyPairingHash,
  writePairingRecord,
} from './pairing';
export type { PairingRecord } from './pairing';

// --- ./qr ---
export * as qr from './qr';
export { qrMatrix } from './qr';
export type { QrEcc } from './qr';

// --- ./node-token ---
export * as nodeToken from './tokens/node';
export {
  NODE_TOKEN_DEFAULT_TTL_MS,
  NODE_TOKEN_KIND,
  encodeNodeTokenEnrollment,
  hostIdFromFingerprint,
  nodeNameFromEnrollmentUrl,
  parseNodeTokenEnrollment,
} from './tokens/node';
export type { NodeTokenEnrollment } from './tokens/node';

// --- ./node-token-seen ---
export * as nodeTokenSeen from './tokens/node-seen';
export {
  clearNodeTokenSeen,
  flushNodeTokenSeen,
  readNodeTokenSeen,
  touchNodeTokenSeen,
} from './tokens/node-seen';

// --- ./secrets ---
export * as secrets from './secrets';
export {
  applySecrets,
  readSecrets,
  secretsFileFor,
  splitSecrets,
  writeSecrets,
} from './secrets';
export type { SecretsRecord } from './secrets';

// --- ./provider-presets ---
export * as providerPresets from './provider-presets';
export {
  PROVIDER_PRESETS,
  type PresetSummary,
  type ProviderPreset,
  presetById,
  presetModelsUrl,
  presetSummaries,
} from './provider-presets';

// --- ./upstream-accessor ---
export * as upstreamAccessor from './upstream-accessor';
export {
  UPSTREAM_HEALTH_TTL_MS,
  UPSTREAM_TYPES,
  UpstreamError,
  createUpstreamAccessor,
} from './upstream-accessor';
export type {
  UpstreamAccessor,
  UpstreamDraft,
  UpstreamFlags,
  UpstreamHealth,
  UpstreamMutations,
  UpstreamStore,
  UpstreamType,
  UpstreamView,
} from './upstream-accessor';

// --- ./throttle ---
export * as throttle from './throttle';
export { throttleClientKey } from './throttle';

// --- ./usage ---
export * as usage from './usage';
export {
  clearUsageRows,
  emptyTotals,
  parseSince,
  pruneUsageRows,
  readUsage,
  recordUsage,
  usageDir,
} from './usage';
export type {
  UsageDay,
  UsageEvent,
  UsageSummary,
  UsageTotals,
} from './usage';

// --- ./redact ---
export * as redact from './redact';
export { redactConfig } from './redact';

// --- ./version ---
export * as version from './version';
export { VERSION } from './version';

// --- ./permissions ---
export * as permissions from './permissions';
export { assertPrivateFile } from './permissions';

// --- ./output-contract ---
export * as outputContract from './contracts/output';
export {
  envelope,
  failureEnvelope,
  isEnvelope,
  successEnvelope,
} from './contracts/output';
export type {
  CliJsonEnvelope,
  Issue,
  IssueSeverity,
  ResultMeta,
} from './contracts/output';

// --- ./cors ---
export * as cors from './cors';
export { collectCorsOrigins, dataPlaneCorsHeaders, normalizeCorsOrigin } from './cors';
