import type { Database } from 'bun:sqlite';
import { type UpstreamConfig, isBuiltinUpstream, loadConfig } from './config';
import { openStateDb, stateDbFile } from './db';
import { AUDIT_RETENTION, rotateIfNeeded } from './logs';
import { type PathSet, configFile, resolvePathSet } from './paths';
import { DEFAULT_RETENTION, pruneJsonlTree, resolveRetention, retentionMs } from './retention';
import type { RuntimeAdapters } from './runtime/contracts';
import type { StoredTokenFields } from './tokens';

/**
 * Configuration audit trail: one JSONL line per token, upstream, rule, or
 * context mutation.
 * Never carries secrets — credentials appear as prefixes only.
 */

export interface AuditEntry {
  actor: 'cli' | 'dashboard' | 'proxy';
  event:
    | 'token.created'
    | 'token.rotated'
    | 'token.updated'
    | 'token.renamed'
    | 'token.removed'
    | 'token.migrated'
    | 'upstream.created'
    | 'upstream.updated'
    | 'upstream.enabled'
    | 'upstream.disabled'
    | 'upstream.removed'
    | 'upstream.default'
    | 'rule.created'
    | 'rule.updated'
    | 'rule.moved'
    | 'rule.removed'
    | 'context.updated'
    | 'context.reset';
  name?: string;
  /** Credential prefix (never the secret). */
  prefix?: string;
  detail?: string;
}

export interface AuditRecord {
  ts: string;
  actor: string;
  event: string;
  name?: string;
  prefix?: string;
  detail?: string;
}

const AUDIT_IMPORT = 'audit_jsonl_imported';

function withStateDb<T>(runtime: RuntimeAdapters, paths: PathSet, fn: (db: Database) => T): T {
  runtime.fs.mkdirp(paths.state);
  const db = openStateDb(stateDbFile(runtime, paths));
  try {
    return fn(db);
  } finally {
    db.close();
  }
}

function auditImported(db: Database): boolean {
  const row = db.query('SELECT value FROM meta WHERE key = ?').get(AUDIT_IMPORT) as { value: string } | null;
  return row?.value === '1';
}

function insertAudit(db: Database, row: AuditRecord): void {
  db.query('INSERT INTO audit (ts, actor, event, name, prefix, detail) VALUES (?, ?, ?, ?, ?, ?)').run(
    row.ts,
    row.actor,
    row.event,
    row.name ?? null,
    row.prefix ?? null,
    row.detail ?? null,
  );
}

function importAuditJsonl(runtime: RuntimeAdapters, paths: PathSet, db: Database): void {
  db.exec('BEGIN IMMEDIATE');
  try {
    if (auditImported(db)) {
      db.exec('COMMIT');
      return;
    }
    const file = runtime.path.join(paths.state, 'audit.jsonl');
    if (runtime.fs.statKind(file) === 'file') {
      for (const line of runtime.fs.readText(file).split('\n')) {
        if (!line.trim()) continue;
        try {
          const row = JSON.parse(line) as AuditRecord;
          if (!row.ts || !row.actor || !row.event) continue;
          insertAudit(db, row);
        } catch {
          /* skip a broken line */
        }
      }
    }
    db.query('INSERT INTO meta (key, value) VALUES (?, ?)').run(AUDIT_IMPORT, '1');
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

/** Newest-last audit rows. Imports `audit.jsonl` once, then reads the table. */
export function readAuditEntries(runtime: RuntimeAdapters, paths: PathSet): AuditRecord[] {
  return withStateDb(runtime, paths, (db) => {
    importAuditJsonl(runtime, paths, db);
    const rows = db.query('SELECT ts, actor, event, name, prefix, detail FROM audit ORDER BY id').all() as {
      ts: string;
      actor: string;
      event: string;
      name: string | null;
      prefix: string | null;
      detail: string | null;
    }[];
    return rows.map((row) => ({
      ts: row.ts,
      actor: row.actor,
      event: row.event,
      ...(row.name ? { name: row.name } : {}),
      ...(row.prefix ? { prefix: row.prefix } : {}),
      ...(row.detail ? { detail: row.detail } : {}),
    }));
  });
}

/** Drop audit rows older than the window. `never` keeps every row. */
export function pruneAuditRows(
  runtime: RuntimeAdapters,
  paths: PathSet,
  maxAgeMs: number | null,
  now = runtime.system.now(),
): number {
  if (maxAgeMs === null) return 0;
  const cutoff = new Date(now - maxAgeMs).toISOString();
  return withStateDb(runtime, paths, (db) => {
    importAuditJsonl(runtime, paths, db);
    return db.query('DELETE FROM audit WHERE ts < ?').run(cutoff).changes;
  });
}

/** Delete every audit row. The import flag stays set so a later read does not restore them. */
export function clearAuditRows(runtime: RuntimeAdapters, paths: PathSet): number {
  return withStateDb(runtime, paths, (db) => {
    importAuditJsonl(runtime, paths, db);
    return db.query('DELETE FROM audit').run().changes;
  });
}

/** Append one line and one row; auditing must never break the command that triggers it. */
export function appendAudit(runtime: RuntimeAdapters, entry: AuditEntry): void {
  try {
    const paths = resolvePathSet(runtime);
    runtime.fs.mkdirp(paths.state);
    const record: AuditRecord = {
      ts: new Date(runtime.system.now()).toISOString(),
      actor: entry.actor,
      event: entry.event,
      ...(entry.name !== undefined ? { name: entry.name } : {}),
      ...(entry.prefix !== undefined ? { prefix: entry.prefix } : {}),
      ...(entry.detail !== undefined ? { detail: entry.detail } : {}),
    };
    try {
      withStateDb(runtime, paths, (db) => {
        importAuditJsonl(runtime, paths, db);
        insertAudit(db, record);
      });
    } catch {
      /* the JSONL line below still records the event if the database write fails */
    }
    const file = runtime.path.join(paths.state, 'audit.jsonl');
    rotateIfNeeded(runtime, file, AUDIT_RETENTION);
    runtime.fs.appendText(file, `${JSON.stringify(record)}\n`);
    let preset = DEFAULT_RETENTION.audit;
    try {
      preset = resolveRetention(loadConfig(configFile(runtime, paths), runtime).storage?.retention).audit;
    } catch {
      /* keep the default window when config cannot be read */
    }
    const maxAge = retentionMs(preset);
    pruneJsonlTree(runtime, file, maxAge);
    try {
      pruneAuditRows(runtime, paths, maxAge);
    } catch {
      /* pruning rows must not break the command */
    }
  } catch {
    /* never throw from auditing */
  }
}

/** Describe a credential for the audit log without exposing it. */
export function auditPrefix(stored: StoredTokenFields): string | undefined {
  return stored.token_prefix ?? undefined;
}

/** Describe an upstream mutation without its credentials. */
export function upstreamDetail(cfg: UpstreamConfig): string {
  const parts = [`type=${cfg.type}`];
  if (cfg.base_url) parts.push(`base_url=${cfg.base_url}`);
  if (isBuiltinUpstream(cfg.type) || cfg.type === 'opencode-free') parts.push('builtin');
  if (cfg.enabled === false) parts.push('disabled');
  return parts.join(' ');
}
