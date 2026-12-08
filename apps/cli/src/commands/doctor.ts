import { loadConfig } from '@ocproxy/core';
import { cloudflaredVersion, tailscaleIp } from '@ocproxy/expose';
import { print } from '../output';
import { ensurePathSet } from '../paths';
import { type ServiceName, isRunning, readService } from '../services';
import { header, style, symbols, table } from '../style';
import type { CliContext } from '../types';

interface Check {
  name: string;
  ok: boolean;
  optional?: boolean;
  detail: string;
}

export async function doctorCommand(ctx: CliContext): Promise<void> {
  if (ctx.flags.fix) ensurePathSet(ctx.runtime, ctx.paths);

  const checks: Check[] = [];
  const { runtime } = ctx;

  checks.push({ name: 'platform', ok: true, detail: `${runtime.system.platform}` });
  checks.push({ name: 'exec', ok: true, detail: runtime.system.execPath });

  for (const [name, dir] of Object.entries(ctx.paths)) {
    const exists = runtime.fs.statKind(dir) === 'directory';
    checks.push({ name: `path:${name}`, ok: exists, detail: exists ? dir : `${dir} (missing, run --fix)` });
  }

  try {
    loadConfig(ctx.configFile, runtime);
    checks.push({ name: 'config', ok: true, detail: ctx.configFile });
  } catch (e) {
    checks.push({ name: 'config', ok: false, detail: String((e as Error).message) });
  }

  for (const name of ['proxy', 'ui'] as ServiceName[]) {
    const record = readService(ctx, name);
    const running = isRunning(ctx, record);
    checks.push({
      name: `service:${name}`,
      ok: true,
      detail: running ? `running pid ${record.pid} on ${record.host}:${record.port}` : 'stopped',
    });
  }

  for (const [name, port] of [
    ['proxy port', 7410],
    ['ui port', 7411],
  ] as Array<[string, number]>) {
    const free = await runtime.server.isPortAvailable(port, '127.0.0.1');
    checks.push({ name, ok: true, detail: free ? `${port} free` : `${port} in use` });
  }

  const cf = await cloudflaredVersion(runtime.process);
  checks.push({ name: 'cloudflared', ok: cf !== null, optional: true, detail: cf ?? 'not found' });
  const ts = await tailscaleIp(runtime.process);
  checks.push({ name: 'tailscale', ok: ts !== null, optional: true, detail: ts ?? 'not found' });

  if (ctx.opts.json) {
    print({ checks }, ctx.opts);
    return;
  }

  const rows = checks.map((check) => {
    const mark = check.ok
      ? style.green(symbols.ok)
      : check.optional
        ? style.yellow(symbols.warn)
        : style.red(symbols.fail);
    return [mark, check.name, check.detail];
  });
  print(header('ocproxy doctor'), ctx.opts);
  print(table(['', 'check', 'detail'], rows), ctx.opts);
}
