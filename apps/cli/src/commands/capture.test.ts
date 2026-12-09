import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet, RuntimeAdapters, RuntimeSystemPort } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { captureCommand } from './capture';

const dirs: string[] = [];

function tempHome(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-capture-'));
  dirs.push(dir);
  return dir;
}

function runtimeFor(home: string, cwd: string): RuntimeAdapters {
  const rt = createBunRuntimeAdapters();
  const system: RuntimeSystemPort = {
    ...rt.system,
    cwd: () => cwd,
    homedir: () => home,
  };
  const process = {
    ...rt.process,
    run: async (command: string) =>
      command === 'opencode'
        ? { exitCode: 0, stdout: 'opencode v2.4.6\n', stderr: '' }
        : { exitCode: 1, stdout: '', stderr: 'not found' },
  };
  return { ...rt, system, process } as unknown as RuntimeAdapters;
}

function context(runtime: RuntimeAdapters, configFile: string) {
  return {
    runtime,
    paths: {} as PathSet,
    configFile,
    flags: {},
    opts: {},
  };
}

function seedOpencodeDb(home: string, cwd: string): void {
  const { Database } = require('bun:sqlite');
  const dbDir = path.join(home, '.local', 'share', 'opencode');
  fs.mkdirSync(dbDir, { recursive: true });
  const db = new Database(path.join(dbDir, 'opencode.db'));
  db.exec(
    'CREATE TABLE credential (id TEXT PRIMARY KEY, label TEXT, integration_id TEXT, value TEXT, time_updated INTEGER)',
  );
  db.exec('CREATE TABLE project (id TEXT PRIMARY KEY, worktree TEXT, time_updated INTEGER)');
  db.run(
    "INSERT INTO credential (id, label, integration_id, value, time_updated) VALUES ('cred_1', 'Personal', 'opencode', ?, 1000)",
    JSON.stringify({
      type: 'oauth',
      access: 'st_abcdef1234567890',
      expires: Date.now() + 3_600_000,
      metadata: { orgID: 'org_123', orgName: 'me' },
    }),
  );
  db.run("INSERT INTO project (id, worktree, time_updated) VALUES ('proj_1', ?, 1000)", cwd);
  db.close();
}

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
  process.exitCode = 0;
});

describe('capture (offline OpenCode identity import)', () => {
  test('imports the stored CLI credential into config + secrets', async () => {
    const home = tempHome();
    const work = path.join(home, 'work');
    seedOpencodeDb(home, work);
    const configFile = path.join(home, 'config.json');
    const runtime = runtimeFor(home, work);

    await captureCommand(context(runtime, configFile));

    const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8')) as {
      identity?: Record<string, string>;
    };
    expect(cfg.identity?.org).toBe('org_123');
    expect(cfg.identity?.project).toBe('proj_1');
    expect(cfg.identity?.client).toBe('cli');
    expect(cfg.identity?.user_agent).toBe('opencode/latest/2.4.6/cli');
    expect(cfg.identity?.authorization).toBeUndefined();

    const secrets = JSON.parse(fs.readFileSync(path.join(home, 'secrets.json'), 'utf8')) as {
      identity?: { authorization?: string };
    };
    expect(secrets.identity?.authorization).toBe('st_abcdef1234567890');
  });

  test('fails cleanly when OpenCode has never signed in', async () => {
    const home = tempHome();
    const configFile = path.join(home, 'config.json');
    const runtime = runtimeFor(home, home);

    await captureCommand(context(runtime, configFile));

    expect(process.exitCode).toBe(1);
    expect(fs.existsSync(configFile)).toBe(false);
  });
});
