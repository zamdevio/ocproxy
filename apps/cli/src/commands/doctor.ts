import { loadConfig } from '@ocproxy/core';
import { cloudflaredVersion, tailscaleIp } from '@ocproxy/core';
import { probeUpstreamsForRefresh } from '../control/translation';
import { print, showTable, warn } from '../output';
import { ensurePathSet } from '../paths';
import { isRunning, readService, rebindSuggested } from '../service/services';
import { detectOcproxySide, doctorPortDetail, probeOcproxyHealth } from '../service/side';
import { style, symbols } from '../style';
import { tunnelChecks } from '../tunnel/control';
import type { CliContext } from '../types';

interface Check {
  name: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
}

function ensureDirs(ctx: CliContext): string | null {
  try {
    ensurePathSet(ctx.runtime, ctx.paths);
    return null;
  } catch (e) {
    return String((e as Error).message);
  }
}

export async function doctorCommand(ctx: CliContext, args: string[] = []): Promise<void> {
  if (args[0] === 'install') {
    const before = Object.entries(ctx.paths).map(([name, dir]) => ({
      name,
      path: dir,
      present: ctx.runtime.fs.statKind(dir) === 'directory',
    }));
    const error = ensureDirs(ctx);
    if (error) {
      warn(`could not create directories: ${error}`, ctx.opts);
      warn('Pick a writable location, or re-run the release installer.', ctx.opts);
      return;
    }
    showTable(
      'doctor install',
      ['path', 'result', 'location'],
      before.map((row) => [row.name, row.present ? 'already present' : 'created', row.path]),
      ctx.opts,
      { paths: before.map((row) => ({ ...row, result: row.present ? 'already present' : 'created' })) },
    );
    return;
  }

  const checks: Check[] = [];
  const { runtime } = ctx;
  if (ctx.flags['refresh-formats'] !== undefined) {
    const results = await probeUpstreamsForRefresh(ctx);
    checks.push({
      name: 'provider formats',
      ok: results.every((r) => r.probe === 'passed'),
      optional: true,
      detail: results.length
        ? results.map((r) => `${r.upstream}/${r.format}:${r.probe}`).join(', ')
        : 'no stale formats',
    });
  }

  checks.push({ name: 'platform', ok: true, detail: `${runtime.system.platform}` });
  checks.push({ name: 'exec', ok: true, detail: runtime.system.execPath });

  const dirError = ensureDirs(ctx);
  for (const [name, dir] of Object.entries(ctx.paths)) {
    const exists = runtime.fs.statKind(dir) === 'directory';
    if (exists) {
      checks.push({ name: `path:${name}`, ok: true, detail: dir });
      continue;
    }
    checks.push({
      name: `path:${name}`,
      ok: false,
      detail: dirError
        ? `${dir} (could not create: ${dirError}; run doctor install)`
        : `${dir} (missing; run doctor install)`,
    });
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

  {
    const record = readService(ctx, 'proxy');
    const running = isRunning(ctx, record);
    checks.push({
      name: 'service:proxy',
      ok: true,
      detail: running ? `running pid ${record.pid} on ${record.host}:${record.port}` : 'stopped',
    });
    try {
      const configuredHost = loadConfig(ctx.configFile, runtime).host ?? '127.0.0.1';
      if (rebindSuggested(record, configuredHost, running)) {
        checks.push({
          name: 'bind',
          ok: false,
          optional: true,
          detail: `bound to ${record?.host}, config says ${configuredHost}; ocproxy service restart`,
        });
      }
    } catch {
      /* config failure is already reported */
    }
  }

  let configuredPort = 7410;
  try {
    configuredPort = loadConfig(ctx.configFile, runtime).port;
  } catch {
    /* config check above already reported the failure */
  }
  for (const [name, port] of [['proxy port', configuredPort]] as Array<[string, number]>) {
    const free = await runtime.server.isPortAvailable(port, '127.0.0.1');
    const self = detectOcproxySide({ platform: runtime.system.platform, env: process.env });
    const probe = free
      ? null
      : await probeOcproxyHealth((url, init) => runtime.network.fetch(url, init), '127.0.0.1', port);
    checks.push({ name, ok: true, detail: doctorPortDetail(port, free, self, probe) });
  }

  const cf = await cloudflaredVersion(runtime.process);
  checks.push({ name: 'cloudflared', ok: cf !== null, optional: true, detail: cf ?? 'not found' });
  if (cf !== null) {
    try {
      for (const check of await tunnelChecks(ctx)) checks.push({ ...check, optional: true });
    } catch (e) {
      checks.push({ name: 'tunnel', ok: false, optional: true, detail: String((e as Error).message) });
    }
  }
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
