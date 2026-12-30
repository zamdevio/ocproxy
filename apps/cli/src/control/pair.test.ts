import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { clearDashboardToken, dashboardTokenStatus, setDashboardToken } from './pair';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function ctx(): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-pair-'));
  dirs.push(root);
  const paths: PathSet = {
    config: path.join(root, 'config'),
    data: path.join(root, 'data'),
    state: path.join(root, 'state'),
    cache: path.join(root, 'cache'),
    logs: path.join(root, 'logs'),
    runtime: path.join(root, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410 }), { mode: 0o600 });
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('dashboard token control', () => {
  test('set, status, and clear share one store write', () => {
    const c = ctx();
    expect(dashboardTokenStatus(c).configured).toBe(false);
    const minted = setDashboardToken(c);
    expect(minted.shown_once).toBe(true);
    expect(minted.token).toBeTruthy();
    expect(dashboardTokenStatus(c)).toEqual({ configured: true, prefix: minted.prefix });
    const custom = setDashboardToken(c, 'custom-dashboard-token');
    expect(custom.shown_once).toBe(false);
    expect(custom.token).toBeUndefined();
    expect(custom.prefix).toBeNull();
    expect(dashboardTokenStatus(c)).toEqual({ configured: true, prefix: null });
    expect(clearDashboardToken(c).configured).toBe(false);
  });

  test('custom dashboard tokens need 16 characters and never store a prefix', () => {
    const c = ctx();
    expect(() => setDashboardToken(c, 'short-token')).toThrow(/16/);
    const custom = setDashboardToken(c, 'sixteen-chars-ok');
    expect(custom.prefix).toBeNull();
    const stored = JSON.parse(fs.readFileSync(c.configFile, 'utf8')) as { ui?: { token_prefix?: string } };
    expect(stored.ui?.token_prefix).toBeUndefined();
  });
});
