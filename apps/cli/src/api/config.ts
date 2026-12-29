import { VERSION, createConfigStore, loadConfig, readUsage, redactConfig } from '@ocproxy/core';
import { readLogTail } from '../control/logs';
import { nodeCounts, readNodes } from '../control/nodes';
import { fetchMeshCatalog } from '../models/mesh';
import { fetchRichCatalog } from '../models/rich';
import { type ServiceName, isRunning, readService, rebindSuggested } from '../service/services';
import { tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import { type ApiHooks, controlErrorResponse } from './hooks';
import { json, readBody } from './util';

async function control(work: () => Response): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    const mapped = controlErrorResponse(e);
    if (mapped) return mapped;
    throw e;
  }
}

/**
 * Read-oriented dashboard routes (`/api/status`, `/api/config`, `/api/models`,
 * `/api/usage`, `/api/logs` tail, `/api/node-links`) plus the worker node-token
 * writes. Each write goes through `node-rotate.ts`, shared with `nodes rotate`.
 */
export async function handleConfigApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/status') {
    const proxy = readService(ctx, 'proxy');
    const proxyRunning = isRunning(ctx, proxy);
    const tunnel = readService(ctx, 'cloudflared');
    const tunnelRunning = isRunning(ctx, tunnel);
    const tunnelInfo = tunnelRunning ? tunnelState(ctx) : null;
    const tunnelUrl = tunnelInfo?.url ?? null;
    let configuredHost = '127.0.0.1';
    try {
      configuredHost = loadConfig(ctx.configFile, ctx.runtime).host ?? configuredHost;
    } catch {
      /* status still answers on a broken config */
    }
    const services = [
      {
        name: 'proxy' as const,
        running: proxyRunning,
        pid: proxyRunning ? proxy.pid : null,
        port: proxyRunning ? proxy.port : null,
        host: proxyRunning ? proxy.host : null,
        configured_host: configuredHost,
        bind_reason: proxyRunning ? (proxy.bindReason ?? null) : null,
        rebind_suggested: rebindSuggested(proxy, configuredHost, proxyRunning),
      },
      {
        name: 'cloudflared' as const,
        running: tunnelRunning,
        pid: tunnelRunning ? tunnel.pid : null,
        port: tunnelRunning ? tunnel.port : null,
        url: tunnelUrl,
        mode: tunnelInfo?.mode ?? null,
      },
    ];
    return json(200, {
      version: VERSION,
      platform: ctx.runtime.system.platform,
      paths: ctx.paths,
      services,
      tunnel: { running: tunnelRunning, url: tunnelUrl },
      nodes: nodeCounts(readNodes(ctx), ctx.runtime.system.now()),
    });
  }

  if (path === '/api/config') {
    try {
      const body = redactConfig(createConfigStore(ctx.configFile, ctx.runtime).read()) as Record<string, unknown>;
      if (hooks.reloadError) body._reload_error = hooks.reloadError;
      return json(200, body);
    } catch (e) {
      if (hooks.lastGood) {
        const body = redactConfig(hooks.lastGood) as Record<string, unknown>;
        body._reload_error = String((e as Error).message);
        return json(200, body);
      }
      return json(500, { error: String((e as Error).message) });
    }
  }

  if (path === '/api/models' && url.searchParams.has('mesh')) {
    const nodes = readNodes(ctx);
    const mesh = await fetchMeshCatalog(ctx, nodes, url.searchParams.has('refresh'));
    return json(200, {
      at: mesh.at,
      stale: mesh.stale,
      entries: mesh.entries,
      nodes: mesh.nodes.map((n) => ({
        name: n.name,
        ok: n.ok,
        error: n.error,
        at: n.at,
        stale: n.stale,
        model_count: n.models.length,
      })),
      upstreams: mesh.local,
    });
  }
  if (path === '/api/models' && url.searchParams.has('rich')) {
    return json(200, { upstreams: await fetchRichCatalog(ctx, url.searchParams.has('refresh')) });
  }
  if (path === '/api/models') {
    const dir = ctx.runtime.path.join(ctx.paths.cache, 'models');
    const models: Record<string, string[]> = {};
    if (ctx.runtime.fs.statKind(dir) === 'directory') {
      for (const entry of ctx.runtime.fs.listDir(dir)) {
        if (entry.kind !== 'file' || !entry.name.endsWith('.json')) continue;
        try {
          const parsed = JSON.parse(ctx.runtime.fs.readText(ctx.runtime.path.join(dir, entry.name))) as unknown;
          const ids = Array.isArray(parsed)
            ? parsed
            : Array.isArray((parsed as { ids?: unknown }).ids)
              ? (parsed as { ids: string[] }).ids
              : [];
          models[entry.name.replace(/\.json$/, '')] = ids as string[];
        } catch {
          /* skip broken cache */
        }
      }
    }
    return json(200, { models });
  }

  if (path === '/api/usage') {
    return json(200, readUsage(ctx.runtime, ctx.paths, 7 * 86_400_000));
  }

  if (path === '/api/logs' && req.method === 'GET') {
    const name = (url.searchParams.get('name') ?? 'proxy') as ServiceName;
    const lines = Number(url.searchParams.get('lines') ?? 200);
    return control(() => json(200, readLogTail(ctx, name, lines)));
  }

  return null;
}
