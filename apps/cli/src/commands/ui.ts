import { fail, ok } from '../output';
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

export async function uiCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'start';
  if (sub !== 'start') fail(`ui ${sub}: planned, not implemented yet`, ctx.opts);

  const root = webDist(ctx);
  if (!root) fail('web assets missing: run `pnpm web:build`', ctx.opts);

  const port = Number(ctx.flags.port ?? 8787);
  const server = ctx.runtime.server.serve({
    port,
    host: '127.0.0.1',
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
  ok(`dashboard on ${server.url}`, ctx.opts);
}
