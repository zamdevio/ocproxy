import { loadConfig } from '@ocproxy/core';
import { cloudflaredVersion, tailscaleIp } from '@ocproxy/core';
import { print, showTable, warn } from '../output';
import { ensurePathSet } from '../paths';
import { type ServiceName, isRunning, readService } from '../services';
import { style, symbols } from '../style';
import type { CliContext } from '../types';

interface Check {
  name: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
}

export async function doctorCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  if (args[0] === 'install' || ctx.flags.fix) {
    const before = Object.entries(ctx.paths).map(([name, dir]) => ({
      name,
      path: dir,
      present: ctx.runtime.fs.statKind(dir) === 'directory',
    }));
    ensurePathSet(ctx.runtime, ctx.paths);
    if (args[0] === 'install') {
      showTable(
        'doctor install',
        ['path', 'result', 'location'],
        before.map((row) => [row.name, row.present ? 'already present' : 'created', row.path]),
        ctx.opts,
        { paths: before.map((row) => ({ ...row, result: row.present ? 'already present' : 'created' })) },
      );
      return;
    }
  }

  const checks: Check[] = [];
  const { runtime } = ctx;

  checks.push({ name: 'platform', ok: true, detail: `${runtime.system.platform}` });
  checks.push({ name: 'exec', ok: true, detail: runtime.system.execPath });

  for (const [name, dir] of Object.entries(ctx.paths)) {
    const exists = runtime.fs.statKind(dir) === 'directory';
    checks.push({ name: `path:${name}`, ok: exists, detail: exists ? dir : `${dir} (missing, run --fix)` });
  }

  try {
    const cfg = loadConfig(ctx.configFile, runtime);
    checks.push({ name: 'config', ok: true, detail: ctx.configFile });
    const origins = cfg.cors_origins ?? [];
    const open = origins.length === 0;
    const exposed = cfg.host !== '127.0.0.1' && cfg.host !== 'localhost' && cfg.host !== '::1';
    const tunnel = isRunning(ctx, readService(ctx, 'cloudflared'));
    checks.push({
      name: 'cors',
      ok: !(open && (exposed || tunnel)),
      optional: true,
      detail: open
        ? exposed || tunnel
          ? 'allows any origin while reachable beyond loopback; set cors_origins'
          : 'allows any origin (local default)'
        : `${origins.length} origin(s)`,
    });
    checks.push({
      name: 'permissions',
      ok: true,
      detail: runtime.system.platform === 'win32' ? 'windows acl' : 'config and secrets are private',
    });
  } catch (e) {
    checks.push({ name: 'config', ok: false, detail: String((e as Error).message) });
  }

  for (const name of ['proxy', 'gateway'] as ServiceName[]) {
    const record = readService(ctx, name);
    const running = isRunning(ctx, record);
    checks.push({
      name: `service:${name}`,
      ok: true,
      detail: running ? `running pid ${record.pid} on ${record.host}:${record.port}` : 'stopped',
    });
  }

  const configuredPort = loadConfig(ctx.configFile, runtime).port;
  for (const [name, port] of [['proxy port', configuredPort]] as Array<[string, number]>) {
    const free = await runtime.server.isPortAvailable(port, '127.0.0.1');
    checks.push({ name, ok: true, detail: free ? `${port} free` : `${port} in use` });
  }

  const cf = await cloudflaredVersion(runtime.process);
  checks.push({ name: 'cloudflared', ok: cf !== null, optional: true, detail: cf ?? 'not found' });
  const ts = await tailscaleIp(runtime.process);
  checks.push({ name: 'tailscale', ok: ts !== null, optional: true, detail: ts ?? 'not found' });

  if (ctx.opts.json) {
    print(
      {
        checks: checks.map((check) => ({
          name: check.name,
          result: check.ok ? 'ok' : check.optional ? 'warn' : 'fail',
          detail: check.detail,
        })),
        warnings: checks.filter((check) => !check.ok && check.optional).map((check) => check.name),
      },
      ctx.opts,
    );
    if (checks.some((check) => check.name === 'cors' && !check.ok)) {
      warn('CORS allows any origin on a reachable surface; set cors_origins', ctx.opts);
    }
    return;
  }

  const rows = checks.map((check) => {
    const mark = check.ok
      ? style.green(symbols.ok)
      : check.optional
        ? style.yellow(symbols.warn)
        : style.red(symbols.fail);
    return [mark, check.name, check.ok ? 'ok' : check.optional ? 'warn' : 'fail', check.detail];
  });
  showTable('ocproxy doctor', ['', 'check', 'result', 'detail'], rows, ctx.opts);
  if (checks.some((check) => check.name === 'cors' && !check.ok)) {
    warn('CORS allows any origin on a reachable surface; set cors_origins', ctx.opts);
  }
}
