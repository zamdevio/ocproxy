import { afterEach, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type PathSet, readUsage, recordUsage } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import {
  BackupPasswordRequired,
  applyRestore,
  createBackup,
  isSealed,
  openBackup,
  parseBundles,
  planRestore,
} from './backup';
import { ControlError } from './control';
import type { CliContext } from './types';
import { writeZip } from './zip';

const FAST = { N: 2 ** 10, r: 8, p: 1 };
const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function home(seed = true): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-backup-'));
  dirs.push(root);
  const paths: PathSet = {
    config: path.join(root, 'config'),
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'state', 'logs'),
    runtime: path.join(root, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(paths.config, 'config.json');
  if (seed) {
    const write = (file: string, text: string) => {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, text, { mode: 0o600 });
    };
    write(configFile, JSON.stringify({ port: 7410 }));
    write(path.join(paths.config, 'secrets.json'), JSON.stringify({ identity: { authorization: 'Bearer sk-test' } }));
    write(path.join(paths.data, 'nodes.json'), JSON.stringify({ nodes: [{ name: 'n1', token: 'tok' }] }));
    write(path.join(paths.state, 'usage', '2026-12-28.jsonl'), '{"n":1}\n');
    write(path.join(paths.state, 'sessions.json'), '{"sessions":[]}');
    write(path.join(paths.logs, 'proxy.log'), 'log line\n');
  }
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('backup', () => {
  test('parseBundles validates names and expands all', () => {
    expect(parseBundles('state,config')).toEqual(['config', 'state']);
    expect(parseBundles('all')).toHaveLength(5);
    expect(parseBundles(undefined)).toBeUndefined();
    expect(() => parseBundles('config,bogus')).toThrow(/unknown bundle "bogus"/);
  });

  test('credentials need a password or an explicit plaintext opt-in', () => {
    const ctx = home();
    expect(() => createBackup(ctx, { bundles: ['config', 'secrets'] })).toThrow(/secrets hold credentials/);
    const plain = createBackup(ctx, { bundles: ['secrets'], plaintextSecrets: true });
    expect(plain.encrypted).toBe(false);
    expect(plain.filename).toMatch(/\.zip$/);
  });

  test('default bundles round-trip to another home', () => {
    const source = home();
    const backup = createBackup(source, { bundles: ['config', 'state'] });
    expect(backup.manifest.files.map((file) => file.name).sort()).toEqual([
      'config/config.json',
      'state/sessions.json',
      'state/usage/2026-12-28.jsonl',
    ]);
    const target = home(false);
    const opened = openBackup(backup.bytes);
    const plan = planRestore(target, opened);
    expect(plan.every((item) => item.action === 'create')).toBe(true);
    const result = applyRestore(target, opened, plan);
    expect(result).toMatchObject({ written: 3, safety: null });
    expect(fs.readFileSync(path.join(target.paths.state, 'usage', '2026-12-28.jsonl'), 'utf8')).toBe('{"n":1}\n');
    if (process.platform !== 'win32') expect(fs.statSync(target.configFile).mode & 0o777).toBe(0o600);
  });

  test('state backup round-trips usage through the database', () => {
    const source = home();
    const ts = Date.now();
    recordUsage(source.runtime, source.paths, {
      ts,
      client: 'local',
      upstream: 'venice',
      status: 200,
      ms: 4,
      bytesIn: 2,
      bytesOut: 3,
    });
    const backup = createBackup(source, { bundles: ['state'] });
    expect(backup.manifest.files.map((file) => file.name)).toContain('state/ocproxy.db');
    fs.rmSync(path.join(source.paths.state, 'ocproxy.db'), { force: true });
    fs.rmSync(path.join(source.paths.state, 'usage'), { recursive: true, force: true });
    const opened = openBackup(backup.bytes);
    applyRestore(source, opened, planRestore(source, opened));
    expect(readUsage(source.runtime, source.paths, 7 * 86_400_000).totals.requests).toBe(1);
  });

  test('encrypted backups need the right password', () => {
    const ctx = home();
    const backup = createBackup(ctx, { bundles: ['secrets', 'nodes'], password: 'correct horse', kdf: FAST });
    expect(backup.encrypted).toBe(true);
    expect(isSealed(backup.bytes)).toBe(true);
    expect(Buffer.from(backup.bytes).includes('sk-test')).toBe(false);
    expect(() => openBackup(backup.bytes)).toThrow(BackupPasswordRequired);
    expect(() => openBackup(backup.bytes, 'wrong')).toThrow(/wrong password/);
    expect(openBackup(backup.bytes, 'correct horse').manifest.bundles).toEqual(['secrets', 'nodes']);
  });

  test('a tampered encrypted header is rejected', () => {
    const ctx = home();
    const backup = createBackup(ctx, { bundles: ['config'], password: 'pw', kdf: FAST });
    const tampered = Buffer.from(backup.bytes);
    const at = tampered.indexOf('"r":8');
    tampered.write('"r":9', at);
    expect(() => openBackup(new Uint8Array(tampered), 'pw')).toThrow(ControlError);
  });

  test('restore overwrites only selected bundles and keeps a safety copy', () => {
    const ctx = home();
    const backup = createBackup(ctx, { bundles: ['config', 'state'] });
    fs.writeFileSync(ctx.configFile, JSON.stringify({ port: 9999 }), { mode: 0o600 });
    fs.writeFileSync(path.join(ctx.paths.state, 'sessions.json'), '{"sessions":[{"changed":true}]}');
    const opened = openBackup(backup.bytes);
    const plan = planRestore(ctx, opened, ['config']);
    expect(plan.map((item) => [item.name, item.action])).toEqual([['config/config.json', 'overwrite']]);
    const result = applyRestore(ctx, opened, plan);
    expect(JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')).port).toBe(7410);
    expect(fs.readFileSync(path.join(ctx.paths.state, 'sessions.json'), 'utf8')).toContain('changed');
    expect(result.safety && fs.existsSync(result.safety)).toBe(true);
    expect(planRestore(ctx, opened, ['config'])[0]?.action).toBe('unchanged');
    expect(() => planRestore(ctx, opened, ['secrets'])).toThrow(/no secrets bundle/);
  });

  test('a restored config that does not load is rolled back', () => {
    const ctx = home();
    const broken = new TextEncoder().encode('{ not json');
    const manifest = {
      format: 'ocproxy-backup',
      version: 1,
      created: new Date().toISOString(),
      ocproxy: 'test',
      bundles: ['config'],
      files: [
        {
          name: 'config/config.json',
          bundle: 'config',
          size: broken.length,
          sha256: createHash('sha256').update(broken).digest('hex'),
        },
      ],
    };
    const bytes = writeZip([
      { name: 'ocproxy-backup.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
      { name: 'config/config.json', data: broken },
    ]);
    const opened = openBackup(bytes);
    expect(() => applyRestore(ctx, opened, planRestore(ctx, opened))).toThrow(/does not load.*rolled back/);
    expect(JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')).port).toBe(7410);
  });

  test('paths outside the known members are refused', () => {
    const ctx = home();
    for (const name of ['state/usage/../../escape.txt', 'config/other.json', 'logs//x']) {
      const data = new TextEncoder().encode('x');
      const manifest = {
        format: 'ocproxy-backup',
        version: 1,
        created: new Date().toISOString(),
        ocproxy: 'test',
        bundles: ['state', 'config', 'logs'],
        files: [{ name, bundle: name.split('/')[0], size: 1, sha256: createHash('sha256').update(data).digest('hex') }],
      };
      const bytes = writeZip([
        { name: 'ocproxy-backup.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
        { name, data },
      ]);
      expect(() => planRestore(ctx, openBackup(bytes))).toThrow(/unexpected path/);
    }
  });

  test('a file that does not match the manifest is reported as damage', () => {
    const manifest = {
      format: 'ocproxy-backup',
      version: 1,
      created: new Date().toISOString(),
      ocproxy: 'test',
      bundles: ['config'],
      files: [{ name: 'config/config.json', bundle: 'config', size: 2, sha256: '0'.repeat(64) }],
    };
    const bytes = writeZip([
      { name: 'ocproxy-backup.json', data: new TextEncoder().encode(JSON.stringify(manifest)) },
      { name: 'config/config.json', data: new TextEncoder().encode('{}') },
    ]);
    expect(() => openBackup(bytes)).toThrow(/does not match/);
  });
});
