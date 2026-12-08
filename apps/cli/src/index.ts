#!/usr/bin/env bun
import path from 'node:path';
import { loadConfig } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/expose';
import { startServer } from '@ocproxy/proxy';
import { parseArgs } from './args';
import { fail, ok, print, verbose } from './output';

const { flags, positional } = parseArgs(process.argv.slice(2));
const opts = { json: !!flags.json, verbose: !!flags.verbose };
const cmd = (positional[0] as string) || 'start';

function dataPath(): string {
  const base = process.env.OC_PROXY_DATA ? process.env.OC_PROXY_DATA : path.join(process.cwd(), 'data');
  return path.join(base, 'config.json');
}

function webDistPath(): string {
  // Prefer built dist next to CLI, then source tree.
  const candidates = [
    path.join(path.dirname(process.argv[1] || ''), '..', 'web', 'dist'),
    path.join(process.cwd(), 'apps', 'web', 'dist'),
    path.join(process.cwd(), 'web', 'dist'),
  ];
  for (const c of candidates) {
    try {
      if (require('node:fs').existsSync(path.join(c, 'index.html'))) return c;
    } catch {
      /* ignore */
    }
  }
  return candidates[1] as string;
}

async function main(): Promise<void> {
  switch (cmd) {
    case 'start': {
      const cfg: any = loadConfig(dataPath());
      const port = Number(flags.port || process.env.PORT || cfg.port || 8788);
      const host = String(flags.host || process.env.HOST || cfg.host || '127.0.0.1');
      verbose(`config: ${dataPath()}`, opts);
      startServer({ port, host, configPath: dataPath() });
      ok(`listening on http://${host}:${port}`, opts);
      break;
    }
    case 'version':
      print('ocproxy 0.1.0', opts);
      break;
    case 'health':
      print({ ok: true }, opts);
      break;
    case 'tailscale': {
      const sub = positional[1] || 'status';
      if (sub === 'ip' || sub === 'status') {
        const ip = tailscaleIp();
        if (!ip) fail('tailscale not available', opts);
        print(opts.json ? { ip } : (ip as string), opts);
      } else {
        fail(`unknown tailscale subcommand: ${sub}`, opts);
      }
      break;
    }
    case 'ui': {
      const port = Number(flags.port || 8787);
      const dist = webDistPath();
      verbose(`web dist: ${dist}`, opts);
      print(opts.json ? { port, dist } : `ui would serve ${dist} on :${port}`, opts);
      break;
    }
    case 'nodes': {
      const sub = positional[1] || 'list';
      print(opts.json ? { subcommand: sub, nodes: [] } : `nodes ${sub} (not yet ported)`, opts);
      break;
    }
    case 'egress': {
      const sub = positional[1] || 'list';
      print(opts.json ? { subcommand: sub } : `egress ${sub} (not yet ported)`, opts);
      break;
    }
    default:
      fail(`unknown command: ${cmd}`, opts);
  }
}

main().catch((e) => fail(String(e?.message || e), opts));
