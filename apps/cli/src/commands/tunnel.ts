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
  stopServiceQuiet,
  waitForLiveTunnel,
} from '../services';
import type { CliContext } from '../types';

interface CloudflaredConfig {
  tunnel?: string;
  hostname?: string;
  id?: string;
  route?: string;
}

async function resolveTunnelId(ctx: CliContext, name: string): Promise<string | null> {
  try {
    const info = await ctx.runtime.process.run('cloudflared', ['tunnel', 'info', name]);
    const m = info.stdout.match(/ID:\s*([0-9a-f-]{36})/i);
    if (m?.[1]) return m[1];
  } catch {
    /* fall through */
  }
  try {
    const list = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list']);
    for (const line of list.stdout.split('\n')) {
      const parts = line.trim().split(/\s+/);
      const candidate = parts[0];
      if (parts.length >= 2 && parts[1] === name && candidate && /^[0-9a-f-]{36}$/i.test(candidate)) {
        return candidate;
      }
    }
  } catch {
    /* ignore */
  }
  return null;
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
    const proxyPort = readService(ctx, 'proxy')?.port ?? loadConfig(ctx.configFile, ctx.runtime).port ?? 7410;
    const port =
      running && record?.mode === 'quick'
        ? (record?.port ?? proxyPort)
        : cfg.tunnel
          ? proxyPort
          : (record?.port ?? proxyPort);
    let url: string | null = null;
    if (running) url = liveTunnelUrl(ctx);
    else if (cfg.tunnel) url = cfg.hostname ?? null;
    else url = quickTunnelUrl(ctx);
    show(
      'tunnel status',
      [
        ['running', running ? 'yes' : 'no'],
        ['pid', running && record ? String(record.pid) : '-'],
        ['port', String(port)],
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
        port,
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
    const positionalHost = args[2];
    const hostFlag =
      typeof ctx.flags.hostname === 'string'
        ? ctx.flags.hostname
        : positionalHost?.includes('.')
          ? positionalHost
          : undefined;
    // Resolve the tunnel id from cloudflared so the named-tunnel config and
    // credentials file can be written reliably.
    const id = await resolveTunnelId(ctx, name);
    save({
      tunnel: name,
      ...(id ? { id } : {}),
      ...(hostFlag ? { hostname: hostFlag, route: hostnameOf(hostFlag) } : {}),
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
    const cert = ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
    let backup: string | null = null;
    if (ctx.runtime.fs.statKind(cert) === 'file') {
      backup = `${cert}.bak`;
      if (ctx.runtime.fs.statKind(backup) === 'file') {
        backup = `${cert}.bak.${Date.now()}`;
      }
      ctx.runtime.fs.rename(cert, backup);
    }
    if (!ctx.opts.json) print('starting cloudflared login: pick your zone in the browser (Ctrl-C to abort)…', ctx.opts);
    const code = await ctx.runtime.process.runInherit('cloudflared', ['tunnel', 'login']);
    if (code !== 0) {
      if (backup) {
        try {
          ctx.runtime.fs.rename(backup, cert);
        } catch {
          /* best effort */
        }
      }
      const probe = await ctx.runtime.process.run('cloudflared', ['tunnel', 'list'], { timeoutMs: 8000 });
      const explained = formatCliFailure('cloudflared', probe);
      fail(explained ?? `cloudflared tunnel login exited ${code}`, ctx.opts);
    }
    show(
      'tunnel login',
      [
        ['result', 'logged in'],
        ['backup', backup ? backup : '-'],
        ['next', 'ocproxy tunnel check'],
      ],
      ctx.opts,
      { result: 'logged in', backup },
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
    const force = ctx.flags.force === true || ctx.flags.f === true || ctx.flags.force === 'true';
    const runRoute = async (overwrite: boolean) => {
      const args = ['tunnel', 'route', 'dns'];
      if (overwrite) args.push('--overwrite-dns');
      args.push(cfg.tunnel as string, host as string);
      return ctx.runtime.process.run('cloudflared', args);
    };
    let result = await runRoute(force);
    if (result.exitCode !== 0 && !force && /already exists|A, AAAA, or CNAME/i.test(result.stderr)) {
      result = await runRoute(true);
    }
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
    const cfgNow = current();
    const quick = Boolean(ctx.flags.quick) || !cfgNow.tunnel;
    const foreground = Boolean(ctx.flags.fg ?? ctx.flags.foreground);
    const desiredMode: 'quick' | 'named' = quick ? 'quick' : 'named';
    // Switching modes: stop a running tunnel of the other mode first.
    const existing = readService(ctx, 'cloudflared');
    if (isRunning(ctx, existing) && existing?.mode && existing.mode !== desiredMode) {
      await stopServiceQuiet(ctx, 'cloudflared');
    }
    if (quick) {
      // Clear stale trycloudflare URLs from a previous run.
      if (!isRunning(ctx, readService(ctx, 'cloudflared'))) {
        ctx.runtime.fs.mkdirp(ctx.paths.logs);
        ctx.runtime.fs.writeText(logFile(ctx, 'cloudflared'), '');
      }
      const target = `http://127.0.0.1:${proxyPort}`;
      await startService(ctx, 'cloudflared', {
        entryArgs: [],
        preferredPort: proxyPort,
        host: '127.0.0.1',
        foreground,
        mode: 'quick',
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
    let cfg = current();
    if (cfg.tunnel && !cfg.id) {
      const resolved = await resolveTunnelId(ctx, cfg.tunnel);
      if (resolved) {
        save({ id: resolved });
        cfg = current();
      }
    }
    const host = hostnameOf(cfg.hostname);
    if (!host) fail('hostname missing: ocproxy tunnel use NAME --hostname https://…', ctx.opts);
    const cert = ctx.runtime.path.join(ctx.runtime.system.homedir(), '.cloudflared', 'cert.pem');
    if (ctx.runtime.fs.statKind(cert) !== 'file') {
      fail('not logged in to Cloudflare: run `ocproxy tunnel login` (or `ocproxy cloudflare login`)', ctx.opts);
    }
    if (!isRunning(ctx, readService(ctx, 'cloudflared'))) {
      ctx.runtime.fs.mkdirp(ctx.paths.logs);
      ctx.runtime.fs.writeText(logFile(ctx, 'cloudflared'), '');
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
      mode: 'named',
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
    const cfg = current();
    const record = readService(ctx, 'cloudflared');
    let url: string | null = null;
    if (isRunning(ctx, record)) url = liveTunnelUrl(ctx);
    else if (cfg.tunnel) url = cfg.hostname ?? null;
    else url = quickTunnelUrl(ctx);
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
