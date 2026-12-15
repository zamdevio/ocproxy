import { createConfigStore, formatCliFailure, loadConfig } from '@ocproxy/core';
import { fail, print, show, showTable } from '../output';
import {
  isRunning,
  liveTunnelUrl,
  logFile,
  quickTunnelUrl,
  readService,
  rotateQuickTunnelWait,
  startService,
  stopService,
  waitForLiveTunnel,
} from '../services';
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
    const url = quickUrl(ctx) ?? cfg.hostname ?? quickTunnelUrl(ctx) ?? null;
    show(
      'tunnel status',
      [
        ['running', running ? 'yes' : 'no'],
        ['pid', running && record ? String(record.pid) : '-'],
        ['port', String(record?.port ?? readService(ctx, 'proxy')?.port ?? 7410)],
        ['tunnel', cfg.tunnel ?? '(quick)'],
        ['hostname', cfg.hostname ?? '-'],
        ['url', url ?? '-'],
        ['log', logFile(ctx, 'cloudflared')],
        ['next', running ? 'ocproxy tunnel url' : 'ocproxy tunnel start'],
      ],
      ctx.opts,
      {
        running,
        pid: running && record ? record.pid : null,
        port: record?.port ?? readService(ctx, 'proxy')?.port ?? 7410,
        tunnel: cfg.tunnel ?? null,
        hostname: cfg.hostname ?? null,
        url,
        log: logFile(ctx, 'cloudflared'),
      },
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
    const saved = current();
    show(
      sub === 'set' ? 'tunnel set' : 'tunnel use',
      [
        ['tunnel', saved.tunnel ?? name],
        ['hostname', saved.hostname ?? '-'],
        ['id', saved.id ?? '-'],
      ],
      ctx.opts,
      { tunnel: saved.tunnel ?? name, hostname: saved.hostname ?? null, id: saved.id ?? null },
    );
    return;
  }

  if (sub === 'clear') {
    store.update((draft) => {
      draft.cloudflared = undefined;
    });
    show(
      'tunnel clear',
      [
        ['selection', 'cleared'],
        ['mode', 'quick tunnels'],
        ['next', 'ocproxy tunnel start --quick'],
      ],
      ctx.opts,
      { cleared: true, mode: 'quick' },
    );
    return;
  }

  if (sub === 'login') {
    if (!ctx.opts.json) print('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      const explained = formatCliFailure('cloudflared', probe);
      fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    show(
      'tunnel login',
      [
        ['result', 'logged in'],
        ['next', 'ocproxy tunnel check'],
      ],
      ctx.opts,
      { result: 'logged in' },
    );
    return;
  }

  if (sub === 'list') {
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list']);
    if (result.exitCode !== 0) fail(formatCliFailure('cloudflared', result) ?? 'could not list tunnels', ctx.opts);
    const lines = result.stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
    const body = lines.slice(1).map((line) => line.split(/\s+/));
    showTable(
      'tunnels',
      ['id', 'name', 'created'],
      body.map((parts) => [parts[0] ?? '-', parts[1] ?? '-', parts.slice(2).join(' ') || '-']),
      ctx.opts,
      {
        tunnels: body.map((parts) => ({
          id: parts[0] ?? null,
          name: parts[1] ?? null,
          created: parts.slice(2).join(' ') || null,
        })),
      },
      'no tunnels. create one with: ocproxy tunnel create NAME',
    );
    return;
  }

  if (sub === 'check') {
    const cert = ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
    const loggedIn = ctx.runtime.fs.statKind(cert) === 'file';
    const cfg = current();
    show(
      'tunnel check',
      [
        ['logged in', loggedIn ? 'yes' : 'no'],
        ['configured', cfg.tunnel ?? '(quick)'],
        ['hostname', cfg.hostname ?? '-'],
        ['next', loggedIn ? 'ocproxy tunnel list' : 'ocproxy tunnel login'],
      ],
      ctx.opts,
      { logged_in: loggedIn, tunnel: cfg.tunnel ?? null, hostname: cfg.hostname ?? null },
    );
    if (!loggedIn) fail('not logged in to Cloudflare', ctx.opts);
    return;
  }

  if (sub === 'create') {
    const name = args[1];
    if (!name) fail('usage: ocproxy tunnel create NAME', ctx.opts);
    const result = await ctx.runtime.process.run('cloudflared', ['tunnel', 'create', name]);
    if (result.exitCode !== 0) fail(result.stderr.trim() || 'create failed', ctx.opts);
    const created = result.stdout.trim();
    const id = created.match(/[0-9a-f-]{36}/i)?.[0] ?? null;
    show(
      'tunnel create',
      [
        ['name', name],
        ['id', id ?? '-'],
        ['detail', created || '-'],
      ],
      ctx.opts,
      { name, id, detail: created },
    );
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
    show(
      sub === 'dns' ? 'tunnel dns' : 'tunnel route',
      [
        ['hostname', host as string],
        ['tunnel', cfg.tunnel as string],
        ['routed', 'yes'],
      ],
      ctx.opts,
      { hostname: host, tunnel: cfg.tunnel, routed: true },
    );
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
      const waited = await waitForLiveTunnel(ctx);
      const record = readService(ctx, 'cloudflared');
      const url = waited.url || liveTunnelUrl(ctx);
      show(
        'tunnel start',
        [
          ['mode', 'quick'],
          ['pid', record ? String(record.pid) : '-'],
          ['port', String(proxyPort)],
          ['url', url ?? 'not ready yet'],
          ['ready in', waited.elapsed_ms ? `${Math.max(1, Math.round(waited.elapsed_ms / 1000))}s` : 'already live'],
          ['next', url ? 'ocproxy tunnel url' : 'ocproxy tunnel url'],
        ],
        ctx.opts,
        {
          mode: 'quick',
          pid: record?.pid ?? null,
          port: proxyPort,
          url,
          elapsed_ms: waited.elapsed_ms,
          typical_ms: waited.typical_ms,
        },
      );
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
    const record = readService(ctx, 'cloudflared');
    show(
      'tunnel start',
      [
        ['mode', 'named'],
        ['pid', record ? String(record.pid) : '-'],
        ['port', String(proxyPort)],
        ['hostname', host],
        ['url', cfg.hostname ?? host],
      ],
      ctx.opts,
      { mode: 'named', pid: record?.pid ?? null, port: proxyPort, hostname: host, url: cfg.hostname ?? host },
    );
    return;
  }

  if (sub === 'stop') {
    await stopService(ctx, 'cloudflared');
    return;
  }

  if (sub === 'url') {
    const url = quickUrl(ctx) ?? current().hostname ?? null;
    show(
      'tunnel url',
      [
        ['url', url ?? 'none live'],
        ['next', url ? 'ocproxy pair rotate' : 'ocproxy tunnel start'],
      ],
      ctx.opts,
      { url },
    );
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
    const waited = await rotateQuickTunnelWait(ctx, proxyPort);
    show(
      'tunnel rotate',
      [
        ['url', waited.url ?? '-'],
        ['port', String(proxyPort)],
        ['ready in', `${Math.max(1, Math.round(waited.elapsed_ms / 1000))}s`],
      ],
      ctx.opts,
      { url: waited.url, port: proxyPort, elapsed_ms: waited.elapsed_ms, typical_ms: waited.typical_ms },
    );
    return;
  }

  fail(`tunnel ${sub}: unknown subcommand`, ctx.opts);
}
