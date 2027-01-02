import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { CONFIG_SCHEMA_VERSION, type PathSet, loadConfig } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { ControlError } from '.';
import type { CliContext } from '../types';
import {
  getConfigKey,
  getCors,
  getSettings,
  setConfigKey,
  unsetConfigKey,
  updateCors,
  updateSettings,
} from './settings';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function ctx(seed: Record<string, unknown> = {}): CliContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-settings-'));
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
  fs.writeFileSync(configFile, JSON.stringify(seed), { mode: 0o600 });
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts: { quiet: true } };
}

describe('settings control', () => {
  test('exposes leftover catalog_url and refuses a new global catalog URL', () => {
    const c = ctx({
      ui: {
        session_ttl_ms: 3_600_000,
        session_ttl_remote_ms: 1_800_000,
        session_max_age_ms: 86_400_000,
        session_max: 7,
        revoke_on_unexpose: true,
        expose: false,
        expose_tailscale: false,
        expose_cloudflared: false,
        metrics: true,
      },
      tools_mode: 'template',
      catalog_url: 'https://catalog.example/models.json',
      cors_origins: ['https://app.example'],
    });
    const view = getSettings(c);
    expect(view.session_ttl_remote_ms).toBe(1_800_000);
    expect(view.session_max_age_ms).toBe(86_400_000);
    expect(view.session_max).toBe(7);
    expect(view.revoke_on_unexpose).toBe(true);
    expect(view.expose).toBe(false);
    expect(view.expose_tailscale).toBe(false);
    expect(view.expose_cloudflared).toBe(false);
    expect(view.metrics).toBe(true);
    expect(view.tools_mode).toBe('template');
    expect(view.catalog_url).toBe('https://catalog.example/models.json');
    expect(() => updateSettings(c, { catalog_url: 'https://other.example/models' })).toThrow(
      /catalog_url is per provider/,
    );
    expect(view.cors_origins).toEqual(['https://app.example']);
  });

  test('enabling a surface also opens the master ui.expose gate; explicit expose:false wins', () => {
    const c = ctx({ ui: { expose: false, expose_tailscale: false, expose_cloudflared: false } });
    const tailnet = updateSettings(c, { expose_tailscale: true });
    expect(tailnet.expose).toBe(true);
    expect(tailnet.expose_tailscale).toBe(true);
    expect(loadConfig(c.configFile, c.runtime).ui?.expose).toBe(true);

    updateSettings(c, { expose: false });
    const explicitOff = updateSettings(c, { expose_cloudflared: true, expose: false });
    expect(explicitOff.expose).toBe(false);
    expect(explicitOff.expose_cloudflared).toBe(true);
    expect(loadConfig(c.configFile, c.runtime).ui?.expose).toBe(false);

    updateSettings(c, { expose: false, expose_tailscale: false, expose_cloudflared: false });
    setConfigKey(c, 'ui.expose_tailscale', true);
    expect(getSettings(c).expose).toBe(true);
    expect(getSettings(c).expose_tailscale).toBe(true);
    expect(loadConfig(c.configFile, c.runtime).ui?.expose).toBe(true);

    updateSettings(c, { expose: false, expose_tailscale: false });
    setConfigKey(c, 'ui.expose_cloudflared', true);
    expect(getSettings(c).expose).toBe(true);
    expect(getSettings(c).expose_cloudflared).toBe(true);
  });

  test('updates ui fields and clears optional ms values with null', () => {
    const c = ctx({ ui: { session_ttl_remote_ms: 1_800_000 } });
    const view = updateSettings(c, {
      session_ttl_remote_ms: null,
      session_max_age_ms: 7_200_000,
      revoke_on_unexpose: true,
      tools_mode: 'client',
      catalog_url: null,
      session_max: 9,
    });
    expect(view.session_ttl_remote_ms).toBeNull();
    expect(view.session_max_age_ms).toBe(7_200_000);
    expect(view.revoke_on_unexpose).toBe(true);
    expect(view.tools_mode).toBe('client');
    expect(view.catalog_url).toBeNull();
    expect(view.session_max).toBe(9);
    expect(loadConfig(c.configFile, c.runtime).ui?.session_ttl_remote_ms).toBeUndefined();
  });

  test('refuses invalid ttl, tools_mode, and port', () => {
    const c = ctx();
    expect(() => updateSettings(c, { session_ttl_ms: 100 })).toThrow(ControlError);
    expect(() => updateSettings(c, { tools_mode: 'bogus' as any })).toThrow(ControlError);
    expect(() => updateSettings(c, { port: 99999 })).toThrow(ControlError);
  });

  test('timezone defaults to local and accepts an IANA zone', () => {
    const c = ctx();
    expect(getSettings(c).timezone).toBeNull();
    expect(updateSettings(c, { timezone: 'UTC' }).timezone).toBe('UTC');
    expect(loadConfig(c.configFile, c.runtime).ui?.timezone).toBe('UTC');
    expect(updateSettings(c, { timezone: null }).timezone).toBeNull();
    expect(loadConfig(c.configFile, c.runtime).ui?.timezone).toBeUndefined();
    expect(() => updateSettings(c, { timezone: 'Not/AZone' })).toThrow(ControlError);
  });

  test('CORS add, dedupe, remove, and reset', () => {
    const c = ctx();
    expect(updateCors(c, { origin: 'https://a.example' }).policy).toBe('allow-list');
    expect(updateCors(c, { origin: 'https://a.example/' }).origins).toEqual(['https://a.example']);
    expect(updateCors(c, { origin: 'https://b.example' }).origins).toEqual(['https://a.example', 'https://b.example']);
    expect(updateCors(c, { action: 'remove', origin: 'https://a.example' }).origins).toEqual(['https://b.example']);
    expect(getCors(c).origins).toEqual(['https://b.example']);
    expect(updateCors(c, { action: 'reset' })).toEqual({ origins: [], policy: 'any' });
  });

  test('raw config keys get, set, and unset', () => {
    const c = ctx({
      port: 7410,
      upstreams: {
        go: {
          type: 'openai-compatible',
          base_url: 'https://go.example/v1',
          api_key: 'secret-key',
          headers: { Authorization: 'Bearer secret' },
        },
      },
      clients: { cursor: { token_hash: 'hash', scopes: ['proxy'] } },
    });
    expect(getConfigKey(c, 'port').value).toBe(7410);
    expect(setConfigKey(c, 'ui.revoke_on_unexpose', true).value).toBe(true);
    expect(loadConfig(c.configFile, c.runtime).ui?.revoke_on_unexpose).toBe(true);
    expect(unsetConfigKey(c, 'ui.revoke_on_unexpose').present).toBe(true);
    expect(() => getConfigKey(c, 'ui.revoke_on_unexpose')).toThrow(ControlError);
    expect(() => setConfigKey(c, 'upstreams.go.api_key', '***')).toThrow(/redacted secret/);
    expect(() => setConfigKey(c, 'clients.cursor.token', '')).toThrow(/redacted secret/);
    expect(() => setConfigKey(c, 'upstreams.go.headers.Authorization', '***')).toThrow(/redacted secret/);
    expect(getConfigKey(c, 'upstreams.go.api_key', { redact: true }).value).toBe('***');
    expect(getConfigKey(c, 'upstreams.go.api_key').value).toBe('secret-key');
    expect(getConfigKey(c, 'upstreams', { redact: true }).value).toMatchObject({
      go: { api_key: '***', headers: { Authorization: '***' } },
    });
  });

  test('schema_version cannot be set or unset through raw config writes', () => {
    const c = ctx({ schema_version: CONFIG_SCHEMA_VERSION, port: 7410 });
    expect(() => setConfigKey(c, 'schema_version', 8)).toThrow(/schema_version/);
    expect(loadConfig(c.configFile, c.runtime).schema_version).toBe(CONFIG_SCHEMA_VERSION);
    expect(() => unsetConfigKey(c, 'schema_version')).toThrow(/schema_version/);
    expect(loadConfig(c.configFile, c.runtime).port).toBe(7410);
  });

  test('a hand-edited future schema_version can be restored to the supported version', () => {
    const c = ctx({ schema_version: CONFIG_SCHEMA_VERSION + 1, port: 7410 });
    expect(() => loadConfig(c.configFile, c.runtime)).toThrow(/newer than this CLI/);
    expect(() => setConfigKey(c, 'port', 7411)).toThrow(/newer than this CLI/);
    expect(setConfigKey(c, 'schema_version', CONFIG_SCHEMA_VERSION).value).toBe(CONFIG_SCHEMA_VERSION);
    expect(loadConfig(c.configFile, c.runtime).schema_version).toBe(CONFIG_SCHEMA_VERSION);
    expect(setConfigKey(c, 'port', 7411).value).toBe(7411);
  });
});
