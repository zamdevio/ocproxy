import { VERSION, createConfigStore, nodesFile, readUsage, redactConfig } from '@ocproxy/core';
import { type ServiceName, isRunning, readService } from '../services';
import type { CliContext } from '../types';

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export async function handleApi(ctx: CliContext, req: Request, url: URL): Promise<Response> {
  if (url.pathname === '/api/status') {
    const services = (['proxy', 'ui', 'gateway', 'cloudflared'] as ServiceName[]).map((name) => {
      const record = readService(ctx, name);
      const running = isRunning(ctx, record);
      return { name, running, pid: running ? record.pid : null, port: running ? record.port : null };
    });
    return json(200, {
      version: VERSION,
      platform: ctx.runtime.system.platform,
      paths: ctx.paths,
      services,
    });
  }

  if (url.pathname === '/api/config') {
    try {
      return json(200, redactConfig(createConfigStore(ctx.configFile, ctx.runtime).read()));
    } catch (e) {
      return json(500, { error: String((e as Error).message) });
    }
  }

  if (url.pathname === '/api/nodes') {
    const file = nodesFile(ctx.runtime, ctx.paths);
    if (ctx.runtime.fs.statKind(file) !== 'file') return json(200, { nodes: [] });
    try {
      return json(200, JSON.parse(ctx.runtime.fs.readText(file)));
    } catch {
      return json(200, { nodes: [] });
    }
  }

  if (url.pathname === '/api/usage') {
    return json(200, readUsage(ctx.runtime, ctx.paths, 7 * 86_400_000));
  }

  if (url.pathname === '/api/logs') {
    const name = (url.searchParams.get('name') ?? 'proxy') as ServiceName;
    const lines = Number(url.searchParams.get('lines') ?? 200);
    const file = ctx.runtime.path.join(ctx.paths.logs, `${name}.log`);
    if (ctx.runtime.fs.statKind(file) !== 'file') return json(200, { name, lines: [] });
    const all = ctx.runtime.fs.readText(file).split('\n');
    return json(200, { name, lines: all.slice(-lines) });
  }

  if (url.pathname === '/api/service' && req.method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as { name?: string; action?: string };
    const name = body.name;
    const action = body.action;
    if (name !== 'proxy' && name !== 'gateway') return json(400, { error: 'name must be proxy or gateway' });
    if (action !== 'start' && action !== 'stop' && action !== 'restart') {
      return json(400, { error: 'action must be start, stop, or restart' });
    }
    const entry = ctx.runtime.system.argv[1] ?? 'ocproxy';
    const exec = ctx.runtime.system.execPath;
    if (action === 'restart' && name === 'gateway') {
      await ctx.runtime.process.run(exec, [entry, 'gateway', 'stop'], { timeoutMs: 30_000 });
      const result = await ctx.runtime.process.run(exec, [entry, 'gateway', 'start'], { timeoutMs: 30_000 });
      return json(200, result);
    }
    const args = name === 'proxy' ? [action] : ['gateway', action];
    const result = await ctx.runtime.process.run(exec, [entry, ...args], { timeoutMs: 30_000 });
    return json(200, result);
  }

  return json(404, { error: 'not found' });
}
