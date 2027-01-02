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

async function captureList(opts: CliContext['opts']): Promise<string> {
  let captured = '';
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array) => {
    captured += typeof chunk === 'string' ? chunk : new TextDecoder().decode(chunk);
    return true;
  }) as typeof process.stdout.write;
  try {
    await configCommand(ctxForList(opts), ['list']);
  } finally {
    process.stdout.write = original;
  }
  return captured;
}

test('config list keeps structured --json, redaction, and --quiet behavior', async () => {
  const jsonOut = await captureList({ json: true, command: 'config list' });
  const envelope = JSON.parse(jsonOut) as {
    ok: boolean;
    data: { file: string; config: { upstreams: { go: { api_key: string } } } };
  };
  expect(envelope.ok).toBe(true);
  expect(envelope.data.file).toContain('config.json');
  expect(envelope.data.config.upstreams.go.api_key).toBe('***');

  const quietOut = await captureList({ quiet: true, command: 'config list' });
  expect(quietOut).toBe('');

  const human = stripAnsi(await captureList({ command: 'config list' }));
  expect(human).toContain('config list\n');
  expect(human).toContain('  upstreams\n');
  expect(human).toContain('    go\n');
  expect(human).toContain('api_key');
  expect(human).toContain('***');
  expect(human).not.toContain('secret-key');
  expect(human).not.toContain('{"');
});
