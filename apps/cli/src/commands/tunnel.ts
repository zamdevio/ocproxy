import { createConfigStore, formatCliFailure, loadConfig } from '@ocproxy/core';
import { fail, ok, print } from '../output';
import {
  isRunning,
  liveTunnelUrl,
  logFile,
  quickTunnelUrl,
  readService,
  rotateQuickTunnel,
  startService,
  stopService,
} from '../services';
import { kv } from '../style';
import type { CliContext } from '../types';

interface CloudflaredConfig {
  tunnel?: string;
  hostname?: string;
  id?: string;
  route?: string;
}

function hostnameOf(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    return new URL(value.includes('://') ? value : `https://${value}`).host;
  } catch {
    return undefined;
  }
}

function quickUrl(ctx: CliContext): string | null {
  return liveTunnelUrl(ctx);
}

export async function tunnelCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'status';
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  const current = (): CloudflaredConfig => (store.read().cloudflared ?? {}) as CloudflaredConfig;
  const save = (value: CloudflaredConfig) =>
    store.update((draft) => {
      draft.cloudflared = { ...draft.cloudflared, ...value };
    });

  if (sub === 'status' || sub === 'get') {
    const cfg = current();
    const record = readService(ctx, 'cloudflared');
    const running = isRunning(ctx, record);
    print(
      kv([
        ['tunnel', cfg.tunnel ?? '(quick)'],
        ['hostname', cfg.hostname ?? '-'],
        ['id', cfg.id ?? '-'],
        ['service', running ? `running pid ${record.pid}` : 'stopped'],
        ['url', quickUrl(ctx) ?? cfg.hostname ?? quickTunnelUrl(ctx) ?? '-'],
        ['log', logFile(ctx, 'cloudflared')],
      ]),
      ctx.opts,
    );
    return;
  }

  if (sub === 'use' || sub === 'set') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel use NAME [--hostname URL]', ctx.opts);
    save({
      tunnel: name,
      ...(typeof ctx.flags.hostname === 'string'
        ? { hostname: ctx.flags.hostname, route: hostnameOf(ctx.flags.hostname) }
        : {}),
    });
    ok(`using tunnel ${name}`, ctx.opts);
    return;
  }

  if (sub === 'clear') {
    store.update((draft) => {
      draft.cloudflared = undefined;
    });
    ok('tunnel settings cleared (quick tunnels)', ctx.opts);
    return;
  }

  if (sub === 'login') {
    ok('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      const explained = formatCliFailure('cloudflared', probe);
      fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    ok('cloudflared logged in', ctx.opts);
    return;
  }

  if (sub === 'list') {
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list']);
    print(result.stdout.trim() || result.stderr.trim(), ctx.opts);
    if (result.exitCode !== 0) fail(formatCliFailure('cloudflared', result) ?? 'could not list tunnels', ctx.opts);
    return;
  }

  if (sub === 'check') {
    const cert = ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
    const loggedIn = ctx.runtime.fs.statKind(cert) === 'file';
    const cfg = current();
    print(
      kv([
        ['logged in', loggedIn ? 'yes' : 'no (run: ocproxy tunnel login)'],
        ['configured', cfg.tunnel ?? '(quick)'],
        ['hostname', cfg.hostname ?? '-'],
      ]),
      ctx.opts,
    );
    if (!loggedIn) fail('not logged in to Cloudflare', ctx.opts);
    ok('cloudflared ready', ctx.opts);
    return;
  }

  if (sub === 'create') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel create NAME', ctx.opts);
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', name]);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'create failed', ctx.opts);
    ok(`created tunnel ${name}`, ctx.opts);
    print(result.stdout.trim(), ctx.opts);
    return;
  }

  if (sub === 'dns' || sub === 'route') {
    const cfg = current();
    const host = hostnameOf(cfg.hostname);
    if (!cfg.tunnel || !host)
      fail('set a tunnel and hostname first: ocproxy tunnel use NAME --hostname https://…', ctx.opts);
    const result = await ctx.runtime.process.run('cloudflared', [
      'tunnel',
      'route',
      'dns',
      cfg.tunnel as string,
      host as string,
    ]);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'DNS route failed', ctx.opts);
    ok(`routed ${host} -> ${cfg.tunnel}`, ctx.opts);
    return;
  }

  if (sub === 'start') {
    const proxyPort = Number(
      ctx.flags['proxy-port'] ??
        readService(ctx, 'proxy')?.port ??
        loadConfig(ctx.configFile, ctx.runtime).port ??
        7410,
    );
    const quick = Boolean(ctx.flags.quick) || !current().tunnel;
    const foreground = Boolean(ctx.flags.fg ?? ctx.flags.foreground);
    if (quick) {
      const target = `http://127.0.0.1:${proxyPort}`;
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: proxyPort,
        host: '127.0.0.1',
        foreground,
        command: { exec: 'cloudflared', args: ['tunnel', '--url', target] },
        foregroundRun: async () => {
          await ctx.runtime.process.run('cloudflared', ['tunnel', '--url', target]);
        },
      });
      ok('quick tunnel starting; URL appears in the log', ctx.opts);
      return;
    }
    const cfg = current();
    const host = hostnameOf(cfg.hostname);
    if (!host) fail('hostname missing: ocproxy tunnel use NAME --hostname https://…', ctx.opts);
    const cert = ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
    if (ctx.runtime.fs.statKind(cert) !== 'file') {
      fail('not logged in to Cloudflare: run `ocproxy tunnel login` (or `ocproxy cloudflare login`)', ctx.opts);
    }
    const ymlPath = ctx.runtime.path.join(ctx.paths.runtime, 'cloudflared.yml');
    const credentials = cfg.id
      ? ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', `${cfg.id}.json`)
      : null;
    const yml = [
      `tunnel: ${cfg.id ?? cfg.tunnel}`,
      ...(credentials ? [`credentials-file: ${credentials}`] : []),
      'ingress:',
      `  - hostname: ${host}`,
      `    service: http://127.0.0.1:${proxyPort}`,
      '  - service: http_status:404',
      '',
    ].join('\n');
    ctx.runtime.fs.mkdirp(ctx.paths.runtime);
    ctx.runtime.fs.writeText(ymlPath, yml);
    await startService(ctx, 'cloudflared', {
      entryArgs: [],
      preferredPort: proxyPort,
      host: '127.0.0.1',
      foreground,
      command: { exec: 'cloudflared', args: ['tunnel', '--config', ymlPath, 'run'] },
      foregroundRun: async () => {
        await ctx.runtime.process.run('cloudflared', ['tunnel', '--config', ymlPath, 'run']);
      },
    });
    return;
  }

  if (sub === 'stop') {
    await stopService(ctx, 'cloudflared');
    return;
  }

  if (sub === 'url') {
    print(quickUrl(ctx) ?? current().hostname ?? '-', ctx.opts);
    return;
  }

  if (sub === 'rotate') {
    if (current().tunnel) {
      fail('named tunnels keep their hostname; rotate applies to quick tunnels (ocproxy tunnel clear)', ctx.opts);
    }
    const proxyPort = Number(
      ctx.flags['proxy-port'] ??
        readService(ctx, 'proxy')?.port ??
        loadConfig(ctx.configFile, ctx.runtime).port ??
        7410,
    );
    const url = await rotateQuickTunnel(ctx, proxyPort);
    if (ctx.opts.json) print({ url }, ctx.opts);
    else {
      ok('tunnel rotated', ctx.opts);
      print(url, ctx.opts);
    }
    return;
  }

  fail(`tunnel ${sub}: unknown subcommand`, ctx.opts);
}
