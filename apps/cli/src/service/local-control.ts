import type { PathSet, RuntimeAdapters } from '@ocproxy/core';

interface LocalControlHost {
  runtime: RuntimeAdapters;
  paths: PathSet;
}

/** Header CLI callers send; browsers never see this file. */
export const LOCAL_CONTROL_HEADER = 'x-ocproxy-local';

export function localControlFile(ctx: LocalControlHost): string {
  return ctx.runtime.path.join(ctx.paths.runtime, 'control.secret');
}

/** Create or reuse the 0600 secret that sits next to the service record. */
export function ensureLocalControlSecret(ctx: LocalControlHost): string {
  const file = localControlFile(ctx);
  ctx.runtime.fs.mkdirp(ctx.paths.runtime);
  if (ctx.runtime.fs.statKind(file) === 'file') {
    const existing = ctx.runtime.fs.readText(file).trim();
    if (existing) {
      ctx.runtime.fs.chmod(file, 0o600);
      return existing;
    }
  }
  const secret = ctx.runtime.crypto.randomToken(32);
  ctx.runtime.fs.writeText(file, `${secret}\n`);
  ctx.runtime.fs.chmod(file, 0o600);
  return secret;
}

export function readLocalControlSecret(ctx: LocalControlHost): string | null {
  const file = localControlFile(ctx);
  if (ctx.runtime.fs.statKind(file) !== 'file') return null;
  const secret = ctx.runtime.fs.readText(file).trim();
  return secret || null;
}

export function localControlHeaders(ctx: LocalControlHost): Record<string, string> {
  const secret = readLocalControlSecret(ctx) ?? ensureLocalControlSecret(ctx);
  return { [LOCAL_CONTROL_HEADER]: secret };
}

export function presentedLocalControl(ctx: LocalControlHost, req: Request, secret: string): boolean {
  const presented = req.headers.get(LOCAL_CONTROL_HEADER) ?? '';
  return Boolean(secret) && Boolean(presented) && ctx.runtime.crypto.timingSafeEqual(presented, secret);
}
