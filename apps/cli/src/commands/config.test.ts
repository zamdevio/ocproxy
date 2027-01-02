import { afterEach, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import type { CliContext } from '../types';
import { configCommand, formatConfigTree } from './config';

const dirs: string[] = [];

afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

// biome-ignore lint/suspicious/noControlCharactersInRegex: stripping ANSI escapes
const stripAnsi = (text: string) => text.replace(/\x1b\[[0-9;]*m/g, '');

test('config list renders a nested tree with aligned leaf values (no dotted paths or JSON dump)', () => {
  const tree = stripAnsi(
    formatConfigTree({
      ui: {
        expose: true,
        expose_tailscale: true,
        expose_cloudflared: false,
        metrics: true,
        access: { tailscale: { view: true, 'manage-data': false } },
      },
      port: 7410,
      host: '127.0.0.1',
      upstreams: { 'opencode-free': { type: 'opencode-free', enabled: true, api_key: '***' } },
      clients: { 'amf-phone': { token_hash: '***', scopes: ['proxy'] } },
      cors_origins: [],
      tools_mode: 'client',
    }),
  );
  expect(tree).toBe(
    [
      'config list',
      '  ui',
      '    expose              true',
      '    expose_tailscale    true',
      '    expose_cloudflared  false',
      '    metrics             true',
      '    access',
      '      tailscale',
      '        view            true',
      '        manage-data     false',
      '  port                  7410',
      '  host                  127.0.0.1',
      '  upstreams',
      '    opencode-free',
      '      type              opencode-free',
      '      enabled           true',
      '      api_key           ***',
      '  clients',
      '    amf-phone',
      '      token_hash        ***',
      '      scopes            [proxy]',
      '  cors_origins          []',
      '  tools_mode            client',
    ].join('\n'),
  );
});

function ctxForList(opts: CliContext['opts']): CliContext {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-config-list-'));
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
  const configFile = path.join(paths.config, 'config.json');
  fs.writeFileSync(
    configFile,
    JSON.stringify({
      port: 7410,
      host: '127.0.0.1',
      upstreams: { go: { type: 'openai', base_url: 'https://go.example/v1', api_key: 'secret-key' } },
    }),
    { mode: 0o600 },
  );
  return { runtime: createBunRuntimeAdapters(), paths, configFile, flags: {}, opts };
}

async function captureConfig(opts: CliContext['opts'], args: string[]): Promise<string> {
  let captured = '';
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    captured += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    await configCommand(ctxForList(opts), args);
  } finally {
    process.stdout.write = original;
  }
  return captured;
}

test('config list keeps structured --json, redaction, and --quiet behavior', async () => {
  const jsonOut = await captureConfig({ json: true, command: 'config list' }, ['list']);
  const envelope = JSON.parse(jsonOut) as {
    ok: boolean;
    data: { file: string; config: { upstreams: { go: { api_key: string } } } };
  };
  expect(envelope.ok).toBe(true);
  expect(envelope.data.file).toContain('config.json');
  expect(envelope.data.config.upstreams.go.api_key).toBe('***');

  const quietOut = await captureConfig({ quiet: true, command: 'config list' }, ['list']);
  expect(quietOut).toBe('');

  const human = stripAnsi(await captureConfig({ command: 'config list' }, ['list']));
  expect(human).toContain('config list\n');
  expect(human).toContain('  upstreams\n');
  expect(human).toContain('    go\n');
  expect(human).toContain('api_key');
  expect(human).toContain('***');
  expect(human).not.toContain('secret-key');
  expect(human).not.toContain('{"');
});

test('config get/set print objects as a nested tree while --json keeps the payload shape', async () => {
  const human = stripAnsi(await captureConfig({ command: 'config get' }, ['get', 'upstreams.go']));
  expect(human).toContain('config get');
  expect(human).toContain('key');
  expect(human).toContain('upstreams.go');
  expect(human).toContain('api_key');
  expect(human).toContain('***');
  expect(human).not.toContain('secret-key');
  expect(human).not.toContain('{"');

  const jsonOut = await captureConfig({ json: true, command: 'config get' }, ['get', 'upstreams.go']);
  const parsed = JSON.parse(jsonOut) as {
    ok: boolean;
    data: { key: string; value: { base_url: string; api_key: string } };
  };
  expect(parsed.ok).toBe(true);
  expect(parsed.data.key).toBe('upstreams.go');
  expect(parsed.data.value.api_key).toBe('***');

  const setHuman = stripAnsi(await captureConfig({ command: 'config set' }, ['set', 'port', '7411']));
  expect(setHuman).toContain('config set');
  expect(setHuman).toContain('7411');
  expect(setHuman).toContain('restart');
  const setJson = JSON.parse(await captureConfig({ json: true, command: 'config set' }, ['set', 'port', '7411'])) as {
    ok: boolean;
    data: { key: string; value: number; restart: boolean };
  };
  expect(setJson.data).toMatchObject({ key: 'port', value: 7411, restart: true });
});
