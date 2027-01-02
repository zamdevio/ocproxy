import os from 'node:os';
import { VERSION, loadConfig, readUsage } from '@ocproxy/core';
import { readLogTail } from '../control/logs';
import { nodeCounts, readNodes } from '../control/nodes';
import { fetchMeshCatalog } from '../models/mesh';
import { fetchRichCatalog } from '../models/rich';
import { detectHostOs } from '../service/hostOs';
import { type ServiceName, isRunning, readService, rebindSuggested } from '../service/services';
import { currentTailnetIp, isTailnetAddress, isWildcardHost } from '../tailnet';
import { tunnelState } from '../tunnel/control';
import type { CliContext } from '../types';
import { type ApiHooks, controlErrorResponse } from './hooks';
import { json } from './util';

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
 * Read-oriented dashboard routes (`/api/status`, `/api/models`,
 * `/api/usage`, `/api/logs` tail, `/api/node-links`) plus the worker node-token
 * writes. Each write goes through `node-rotate.ts`, shared with `nodes rotate`.
 * `/api/config` lives in `data.ts` so the local-only rule is not skipped.
 */
export async function handleConfigApi(
  ctx: CliContext,
  req: Request,
  url: URL,
  hooks: ApiHooks,
): Promise<Response | null> {
  const path = url.pathname;

  if (path === '/api/status') {
    if (req.method !== 'GET') return json(405, { error: 'method not allowed' });
    const proxy = readService(ctx, 'proxy');
    const proxyRunning = isRunning(ctx, proxy);
    const tunnel = readService(ctx, 'cloudflared');
    const tunnelRunning = isRunning(ctx, tunnel);
    const tunnelInfo = tunnelRunning ? tunnelState(ctx) : null;
    const tunnelUrl = tunnelInfo?.url ?? null;
    let configuredHost = '127.0.0.1';
    let configuredPort = 7410;
    try {
      const cfg = loadConfig(ctx.configFile, ctx.runtime);
      configuredHost = cfg.host ?? configuredHost;
      configuredPort = cfg.port ?? configuredPort;
    } catch {
      /* status still answers on a broken config */
    }
    const requestPort = Number(url.port) || configuredPort;
    const servingPid = ctx.runtime.system.pid;
    let tailnetIp: string | null = null;
    if (proxyRunning || isTailnetAddress(configuredHost)) {
      try {
        tailnetIp = await currentTailnetIp(ctx.runtime.process);
      } catch {
        tailnetIp = null;
      }
    }
    const tailnetStale = isTailnetAddress(configuredHost) && tailnetIp !== null && tailnetIp !== configuredHost;
    const directTailnet =
      isTailnetAddress(configuredHost) ||
      isWildcardHost(configuredHost) ||
      (proxyRunning ? isTailnetAddress(proxy.host) || isWildcardHost(proxy.host) : false);
    const services = [
      {
        name: 'proxy' as const,
        running: true,
        pid: proxyRunning ? proxy.pid : servingPid,
        port: proxyRunning ? proxy.port : requestPort,
        host: proxyRunning ? proxy.host : configuredHost,
        configured_host: configuredHost,
        bind_reason: proxyRunning ? (proxy.bindReason ?? null) : null,
        rebind_suggested: rebindSuggested(proxy, configuredHost, proxyRunning) || tailnetStale,
        direct_tailnet: directTailnet,
        tailnet_stale: tailnetStale,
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
    const port = proxyRunning ? proxy.port : requestPort;
    return json(200, {
      version: VERSION,
      hostname: os.hostname(),
      platform: ctx.runtime.system.platform,
      os: detectHostOs({ platform: ctx.runtime.system.platform }),
      paths: ctx.paths,
      port,
      reload_error: hooks.reloadError ?? null,
      services,
      tunnel: { running: tunnelRunning, url: tunnelUrl },
      nodes: nodeCounts(readNodes(ctx), ctx.runtime.system.now()),
    });
  }

  if (path === '/api/models' && req.method !== 'GET') return json(405, { error: 'method not allowed' });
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
    let names: string[] = [];
    try {
      names = Object.keys(loadConfig(ctx.configFile, ctx.runtime).upstreams);
    } catch {
      names = [];
    }
    for (const name of names) {
      const file = ctx.runtime.path.join(dir, `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
      try {
        if (ctx.runtime.fs.statKind(file) !== 'file') continue;
        const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as unknown;
        const ids = Array.isArray(parsed)
          ? parsed
          : Array.isArray((parsed as { ids?: unknown }).ids)
            ? (parsed as { ids: string[] }).ids
            : [];
        models[name] = ids as string[];
      } catch {
        /* skip broken cache */
      }
    }
    return json(200, { models });
  }

  if (path === '/api/usage') {
    if (req.method !== 'GET') return json(405, { error: 'method not allowed' });
    return json(200, readUsage(ctx.runtime, ctx.paths, 7 * 86_400_000));
  }

  if (path === '/api/logs' && req.method === 'GET') {
    const name = (url.searchParams.get('name') ?? 'proxy') as ServiceName;
    const lines = Number(url.searchParams.get('lines') ?? 200);
    return control(() => json(200, readLogTail(ctx, name, lines)));
  }

  return null;
}
