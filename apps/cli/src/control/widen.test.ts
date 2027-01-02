import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { configHostOf, narrowHost, refreshTailnetBind, widenHost, widenNeeded } from './widen';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup(initialConfig: Record<string, unknown> = {}): CliContext {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-widen-'));
  dirs.push(home);
  const paths: PathSet = {
    config: path.join(home, 'config'),
    data: path.join(home, 'data'),
    state: path.join(home, 'state'),
    cache: path.join(home, 'cache'),
    logs: path.join(home, 'logs'),
    runtime: path.join(home, 'run'),
  };
  for (const dir of Object.values(paths)) fs.mkdirSync(dir, { recursive: true });
  const runtime = createBunRuntimeAdapters();
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(configFile, JSON.stringify({ port: 7410, ...initialConfig }), { mode: 0o600 });
  return { runtime, paths, configFile, flags: {}, opts: { quiet: true } };
}

function withTailnetIp(ctx: CliContext, ip: string | null): CliContext {
  ctx.runtime.process.run = async (_command, args) => {
    if (args[0] === 'ip' && args[1] === '-4') {
      return ip
        ? { exitCode: 0, stdout: `${ip}\n`, stderr: '' }
        : { exitCode: 1, stdout: '', stderr: 'tailscale is stopped' };
    }
    return { exitCode: 1, stdout: '', stderr: 'unexpected' };
  };
  return ctx;
}

describe('configHostOf', () => {
  test('defaults to 127.0.0.1 when host is unset', () => {
    expect(configHostOf(setup())).toBe('127.0.0.1');
  });

  test('reads the configured host', () => {
    expect(configHostOf(setup({ host: '0.0.0.0' }))).toBe('0.0.0.0');
  });

  test('ignores empty host values', () => {
    expect(configHostOf(setup({ host: '' }))).toBe('127.0.0.1');
  });
});

describe('widenNeeded', () => {
  test('true when config is loopback', () => {
    expect(widenNeeded(setup(), '0.0.0.0')).toBe(true);
  });

  test('false when config is already wide (no running record)', () => {
    expect(widenNeeded(setup({ host: '0.0.0.0' }), '0.0.0.0')).toBe(false);
  });
});

describe('tailnet-IP bind', () => {
  test('widenHost binds the current tailnet IP, never 0.0.0.0', async () => {
    const ctx = withTailnetIp(setup(), '100.64.0.7');
    const outcome = await widenHost(ctx, { assumeYes: true, restart: false });
    expect(outcome).toMatchObject({ changed: true, from: '127.0.0.1', to: '100.64.0.7', restarted: false });
    expect(configHostOf(ctx)).toBe('100.64.0.7');
    const cfg = JSON.parse(fs.readFileSync(ctx.configFile, 'utf8')) as { host?: string };
    expect(cfg.host).toBe('100.64.0.7');
  });

  test('widenHost reports tailscale-unavailable without changing config', async () => {
    const ctx = withTailnetIp(setup(), null);
    const outcome = await widenHost(ctx, { assumeYes: true, restart: false });
    expect(outcome).toMatchObject({ changed: false, to: null, declined: 'tailscale-unavailable' });
    expect(configHostOf(ctx)).toBe('127.0.0.1');
  });

  test('refreshTailnetBind follows a re-auth IP change', async () => {
    const ctx = withTailnetIp(setup({ host: '100.64.0.1' }), '100.64.0.9');
    const outcome = await refreshTailnetBind(ctx, { restart: false });
    expect(outcome).toMatchObject({ changed: true, from: '100.64.0.1', to: '100.64.0.9', unavailable: false });
    expect(configHostOf(ctx)).toBe('100.64.0.9');
  });

  test('refreshTailnetBind leaves a non-tailnet bind alone', async () => {
    const ctx = withTailnetIp(setup(), '100.64.0.9');
    const outcome = await refreshTailnetBind(ctx, { restart: false });
    expect(outcome).toMatchObject({ changed: false, from: '127.0.0.1', unavailable: false });
    expect(configHostOf(ctx)).toBe('127.0.0.1');
  });

  test('narrowHost returns a tailnet bind to loopback', async () => {
    const ctx = withTailnetIp(setup({ host: '100.64.0.9' }), '100.64.0.9');
    const outcome = await narrowHost(ctx, { restart: false });
    expect(outcome).toMatchObject({ changed: true, from: '100.64.0.9', to: '127.0.0.1' });
    expect(configHostOf(ctx)).toBe('127.0.0.1');
  });
});
