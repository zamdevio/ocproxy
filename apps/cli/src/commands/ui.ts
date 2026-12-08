import { fail, ok } from '../output';
import { isRunning, readService, serviceStatus, startService, stopService } from '../services';
import type { CliContext } from '../types';

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json',
  '.woff2': 'font/woff2',
  '.png': 'image/png',
};

function webDist(ctx: CliContext): string | null {
  const candidates = [
    ctx.runtime.path.resolve(import.meta.dir, '..', 'dist', 'web'),
    ctx.runtime.path.resolve(import.meta.dir, '..', '..', '..', 'web', 'dist'),
    ctx.runtime.path.join(ctx.runtime.system.cwd(), 'apps', 'web', 'dist'),
  ];
  for (const candidate of candidates) {
    if (ctx.runtime.fs.statKind(ctx.runtime.path.join(candidate, 'index.html')) === 'file') return candidate;
  }
  return null;
}

export async function uiServeCommand(ctx: CliContext): Promise<void> {
  const root = webDist(ctx);
  if (!root) fail('web assets missing: run `pnpm web:build`', ctx.opts);
  const port = Number(ctx.flags.port ?? 7411);
  const host = String(ctx.flags.host ?? '127.0.0.1');
  ctx.runtime.server.serve({
    port,
    host,
    fetch(req) {
      const url = new URL(req.url);
      const rel = url.pathname === '/' ? 'index.html' : url.pathname.replace(/^\/+/, '');
      let file = ctx.runtime.path.join(root as string, rel);
      if (ctx.runtime.fs.statKind(file) !== 'file') file = ctx.runtime.path.join(root as string, 'index.html');
      const ext = ctx.runtime.path.extname(file);
      return new Response(ctx.runtime.fs.readText(file), {
        headers: { 'content-type': CONTENT_TYPES[ext] ?? 'application/octet-stream' },
      });
    },
  });
  ok(`dashboard on http://${host}:${port}`, ctx.opts);
}

export async function uiCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub === 'start') {
    await startService(ctx, 'ui', {
      entryArgs: ['__ui-serve'],
      preferredPort: Number(ctx.flags.port ?? 7411),
      host: String(ctx.flags.host ?? '127.0.0.1'),
      foreground: Boolean(ctx.flags.fg ?? ctx.flags.foreground),
      foregroundRun: () => uiServeCommand(ctx),
    });
    return;
  }
  if (sub === 'status') return serviceStatus(ctx, 'ui');
  if (sub === 'stop') return stopService(ctx, 'ui');
  if (sub === 'attach') {
    const record = readService(ctx, 'ui');
    if (!isRunning(ctx, record)) fail('ui is not running', ctx.opts);
    ok(`ui running (pid ${record.pid}) on http://${record.host}:${record.port}`, ctx.opts);
    return;
  }
  fail(`ui ${sub}: planned, not implemented yet`, ctx.opts);
}
