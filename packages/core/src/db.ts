import type { Database } from 'bun:sqlite';
import type { PathSet } from './paths';
import type { RuntimeAdapters } from './runtime/contracts';

/** SQLite schema version stored in `PRAGMA user_version`. Independent of config `schema_version`. */
export const STATE_DB_VERSION = 3;

export function stateDbFile(runtime: RuntimeAdapters, paths: PathSet): string {
  return runtime.path.join(paths.state, 'ocproxy.db');
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS requests (
  id INTEGER PRIMARY KEY,
  ts INTEGER NOT NULL,
  client TEXT,
  upstream TEXT,
  model TEXT,
  status INTEGER NOT NULL,
  ms INTEGER,
  bytes_in INTEGER,
  bytes_out INTEGER,
  reason TEXT
);
CREATE INDEX IF NOT EXISTS requests_ts ON requests(ts);
CREATE INDEX IF NOT EXISTS requests_client ON requests(client);
CREATE INDEX IF NOT EXISTS requests_upstream ON requests(upstream);

CREATE TABLE IF NOT EXISTS audit (
  id INTEGER PRIMARY KEY,
  ts TEXT NOT NULL,
  actor TEXT NOT NULL,
  event TEXT NOT NULL,
  name TEXT,
  prefix TEXT,
  detail TEXT
);
CREATE INDEX IF NOT EXISTS audit_ts ON audit(ts);

CREATE TABLE IF NOT EXISTS inspector_traces (
  id TEXT PRIMARY KEY,
  timestamp TEXT NOT NULL,
  client TEXT,
  model TEXT,
  upstream TEXT,
  protocol TEXT,
  method TEXT,
  path TEXT,
  status INTEGER,
  status_text TEXT,
  egress TEXT,
  streaming INTEGER,
  request_headers TEXT,
  request_body TEXT,
  response_headers TEXT,
  response_content_type TEXT,
  response_body TEXT,
  media TEXT,
  bytes INTEGER,
  latency_ms INTEGER,
  ttfb_ms INTEGER,
  prompt TEXT,
  reason TEXT,
  tools TEXT,
  media_path TEXT,
  truncated INTEGER
);
CREATE INDEX IF NOT EXISTS inspector_traces_timestamp ON inspector_traces(timestamp);

CREATE TABLE IF NOT EXISTS meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

/** Apply the current schema. Safe to call on an already-migrated database. */
export function migrateStateDb(db: Database): void {
  const row = db.query('PRAGMA user_version').get() as { user_version: number } | null;
  const current = row?.user_version ?? 0;
  if (current > STATE_DB_VERSION) {
    throw new Error(`state db version ${current} is newer than this build supports (${STATE_DB_VERSION})`);
  }
  db.exec('PRAGMA journal_mode = WAL');
  db.exec('PRAGMA foreign_keys = ON');
  db.exec(SCHEMA);
  // Serialize the column add + version bump so two processes opening an old
  // database at the same time cannot both try to add `truncated`.
  db.exec('BEGIN IMMEDIATE');
  try {
    const inspectorColumns = db.query('PRAGMA table_info(inspector_traces)').all() as { name: string }[];
    if (!inspectorColumns.some((column) => column.name === 'truncated')) {
      db.exec('ALTER TABLE inspector_traces ADD COLUMN truncated INTEGER');
    }
    db.exec(`PRAGMA user_version = ${STATE_DB_VERSION}`);
    db.exec('COMMIT');
  } catch (e) {
    try {
      db.exec('ROLLBACK');
    } catch {}
    throw e;
  }
}

interface NodeSqliteDb {
  prepare(sql: string): {
    get(...params: unknown[]): unknown;
    all(...params: unknown[]): unknown[];
    run(...params: unknown[]): { changes?: number | bigint };
  };
  exec(sql: string): void;
  close(): void;
}

async function openDriver(): Promise<(file: string) => Database> {
  if (typeof (globalThis as { Bun?: unknown }).Bun !== 'undefined') {
    const { Database: BunDatabase } = await import('bun:sqlite');
    return (file: string) => new BunDatabase(file) as unknown as Database;
  }
  const nodeSqlite = 'node:sqlite';
  const mod = (await import(nodeSqlite)) as unknown as {
    DatabaseSync: new (file: string) => NodeSqliteDb;
  };
  return (file: string) => {
    const raw = new mod.DatabaseSync(file);
    const wrapped = {
      query(sql: string) {
        const statement = raw.prepare(sql);
        return {
          get: (...params: unknown[]) => statement.get(...params),
          all: (...params: unknown[]) => statement.all(...params),
          run: (...params: unknown[]) => {
            const result = statement.run(...params);
            return { changes: Number(result.changes ?? 0) };
          },
        };
      },
      exec: (sql: string) => raw.exec(sql),
      close: () => raw.close(),
    };
    return wrapped as unknown as Database;
  };
}

const openRaw = await openDriver();

/** Open the state database and bring it to `STATE_DB_VERSION`. Use `:memory:` in tests. */
export function openStateDb(file: string): Database {
  const db = openRaw(file);
  try {
    migrateStateDb(db);
  } catch (e) {
    db.close();
    throw e;
  }
  return db;
}
