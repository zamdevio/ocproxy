import { afterEach, describe, expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { PathSet } from '@ocproxy/core';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { listen } from './server';
import type { CliContext } from './types';

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function setup(host: string) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ocproxy-listen-'));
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
  fs.writeFileSync(path.join(paths.config, 'config.json'), JSON.stringify({ port: 17420, host }), { mode: 0o600 });
  const rt = createBunRuntimeAdapters();
  const hosts: string[] = [];
  const stopped: string[] = [];
  const ctx: CliContext = {
    runtime: {
      ...rt,
      server: {
        ...rt.server,
        serve: ({ host: bindHost }) => {
          hosts.push(bindHost);
          return {
            url: `http://${bindHost}:17420`,
            stop: () => {
              stopped.push(bindHost);
            },
          };
        },
      },
    },
    paths,
    configFile: path.join(paths.config, 'config.json'),
    flags: {},
    opts: { quiet: true },
  };
  return { ctx, hosts, stopped };
}

describe('listen bind addresses', () => {
  test('a tailnet-IP bind also listens on loopback for local control', async () => {
    const { ctx, hosts, stopped } = setup('100.64.0.9');
    const server = listen(ctx);
    expect(hosts).toEqual(['100.64.0.9', '127.0.0.1']);
    await server.stop();
    expect(stopped).toEqual(['127.0.0.1', '100.64.0.9']);
  });

  test('loopback and wildcard binds do not open a duplicate listener', () => {
    const loopback = setup('127.0.0.1');
    listen(loopback.ctx);
    expect(loopback.hosts).toEqual(['127.0.0.1']);

    const wildcard = setup('0.0.0.0');
    listen(wildcard.ctx);
    expect(wildcard.hosts).toEqual(['0.0.0.0']);
  });
});
