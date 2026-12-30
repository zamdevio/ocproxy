import {
  AUDIT_RETENTION,
  DEFAULT_RETENTION,
  type RuntimeAdapters,
  configFile,
  loadConfig,
  pruneJsonlTree,
  resolvePathSet,
  resolveRetention,
  retentionMs,
  rotateIfNeeded,
} from '@ocproxy/core';

export interface AuditRecord {
  id: string;
  level?: 'info' | 'warn' | 'error';
  event: string;
  status?: number;
  ms?: number;
  client?: string;
  upstream?: string;
  model?: string;
  bytes?: number;
  egress?: string;
  detail?: string;
}

/** Append one JSONL line. Logging must never break a request. */
export function audit(runtime: RuntimeAdapters, record: AuditRecord): void {
  try {
    const paths = resolvePathSet(runtime);
    runtime.fs.mkdirp(paths.logs);
    const line = JSON.stringify({
      ts: new Date(runtime.system.now()).toISOString(),
      ...record,
    });
    const file = runtime.path.join(paths.logs, 'proxy.jsonl');
    rotateIfNeeded(runtime, file, AUDIT_RETENTION);
    runtime.fs.appendText(file, `${line}\n`);
    let preset = DEFAULT_RETENTION.logs;
    try {
      preset = resolveRetention(loadConfig(configFile(runtime, paths), runtime).storage?.retention).logs;
    } catch {
      /* keep the default window when config cannot be read */
    }
    pruneJsonlTree(runtime, file, retentionMs(preset));
  } catch {
    /* never throw from logging */
  }
}
