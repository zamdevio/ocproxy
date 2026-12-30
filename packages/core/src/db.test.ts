import { Database } from 'bun:sqlite';
import { describe, expect, test } from 'bun:test';
import { STATE_DB_VERSION, migrateStateDb, openStateDb } from './db';

function tableNames(db: Database): string[] {
  return db
    .query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name")
    .all()
    .map((row) => (row as { name: string }).name);
}

describe('state db', () => {
  test('opens an in-memory database with the usage, audit, and inspector tables', () => {
    const db = openStateDb(':memory:');
    expect(db.query('PRAGMA user_version').get()).toEqual({ user_version: STATE_DB_VERSION });
    expect(tableNames(db)).toEqual(['audit', 'inspector_traces', 'meta', 'requests']);
    db.query(
      'INSERT INTO requests (ts, client, upstream, model, status, ms, bytes_in, bytes_out) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    ).run(1_700_000_000_000, 'local', 'venice', 'model', 200, 12, 10, 20);
    const row = db.query('SELECT client, status, bytes_in FROM requests').get() as {
      client: string;
      status: number;
      bytes_in: number;
    };
    expect(row).toEqual({ client: 'local', status: 200, bytes_in: 10 });
    db.close();
  });

  test('migrate is idempotent and keeps existing rows', () => {
    const db = new Database(':memory:');
    migrateStateDb(db);
    db.query('INSERT INTO audit (ts, actor, event, name) VALUES (?, ?, ?, ?)').run(
      '2026-12-30T00:00:00.000Z',
      'cli',
      'token.created',
      'local',
    );
    migrateStateDb(db);
    expect(db.query('PRAGMA user_version').get()).toEqual({ user_version: STATE_DB_VERSION });
    expect(db.query('SELECT name FROM audit').get()).toEqual({ name: 'local' });
    db.close();
  });

  test('a version 1 database gains the meta table and keeps request rows', () => {
    const db = new Database(':memory:');
    db.exec(`CREATE TABLE requests (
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
    )`);
    db.query('INSERT INTO requests (ts, client, status) VALUES (?, ?, ?)').run(1, 'local', 200);
    db.exec('PRAGMA user_version = 1');
    migrateStateDb(db);
    expect(db.query('PRAGMA user_version').get()).toEqual({ user_version: STATE_DB_VERSION });
    expect(tableNames(db)).toContain('meta');
    expect(db.query('SELECT client FROM requests').get()).toEqual({ client: 'local' });
    db.close();
  });

  test('a newer database version is refused', () => {
    const db = new Database(':memory:');
    db.exec('PRAGMA user_version = 9');
    expect(() => migrateStateDb(db)).toThrow(/newer than this build/);
    db.close();
  });
});
