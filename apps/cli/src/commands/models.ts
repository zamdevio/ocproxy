import { loadConfig } from '@ocproxy/core';
import { getUpstreamAdapter, idsFromCatalogPayload, isFreeLaneId } from '@ocproxy/proxy';
import { fail, print, showTable } from '../output';
import type { CliContext } from '../types';

function readIds(ctx: CliContext, file: string): string[] {
  if (ctx.runtime.fs.statKind(file) !== 'file') return [];
  try {
    const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as unknown;
    if (Array.isArray(parsed)) return parsed as string[];
    if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { ids?: unknown }).ids)) {
      return (parsed as { ids: string[] }).ids;
    }
  } catch {
    return [];
  }
  return [];
}

function keepFree(ids: string[], free: boolean): string[] {
  return free ? ids.filter((id) => isFreeLaneId(id)) : ids;
}

export async function modelsCommand(ctx: CliContext): Promise<void> {
  const config = loadConfig(ctx.configFile, ctx.runtime);
  const names = Object.keys(config.upstreams);
  if (names.length === 0) fail('no providers configured: ocproxy provider add …', ctx.opts);

  const cacheDir = ctx.runtime.path.join(ctx.paths.cache, 'models');
  const rows: Array<{
    upstream: string;
    count: number;
    sample: string;
    enabled: boolean;
    error?: string;
    stale?: boolean;
  }> = [];

  for (const name of names) {
    const cfg = config.upstreams[name];
    if (!cfg) continue;
    const enabled = cfg.enabled !== false;
    const free = cfg.type === 'opencode-free' || name === 'opencode-free';
    if (!enabled && !ctx.opts.json) {
      rows.push({ upstream: name, count: 0, sample: '', enabled: false });
      continue;
    }
    const file = ctx.runtime.path.join(cacheDir, `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
    let ids: string[] = [];
    if (!ctx.flags.refresh && ctx.runtime.fs.statKind(file) === 'file') {
      ids = keepFree(readIds(ctx, file), free);
    } else {
      const previous = keepFree(readIds(ctx, file), free);
      const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
      const adapterCtx = { cfg, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
      const endpoint = adapter.modelsUrl(adapterCtx);
      try {
        if (!endpoint) throw new Error('no models endpoint');
        const res = await ctx.runtime.network.fetch(endpoint, {
          headers: { ...adapter.modelsHeaders(adapterCtx), ...(cfg.headers ?? {}) },
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        ids = idsFromCatalogPayload(await res.json(), free);
        ctx.runtime.fs.mkdirp(cacheDir);
        ctx.runtime.fs.writeText(file, JSON.stringify({ v: 2, at: ctx.runtime.system.now(), ids }));
      } catch (e) {
        const message = String((e as Error).message);
        if (previous.length > 0) {
          rows.push({
            upstream: name,
            count: previous.length,
            sample: previous.slice(0, 4).join(', '),
            enabled,
            error: `refresh failed, kept last models: ${message}`,
            stale: true,
          });
          continue;
        }
        rows.push({ upstream: name, count: 0, sample: '', enabled, error: message });
        continue;
      }
    }
    rows.push({ upstream: name, count: ids.length, sample: ids.slice(0, 4).join(', '), enabled });
  }

  showTable(
    'models',
    ['provider', 'enabled', 'models', 'sample'],
    rows.map((row) => [
      row.upstream,
      row.enabled ? 'yes' : 'no',
      row.error && !row.stale ? 'error' : String(row.count),
      row.error ?? row.sample,
    ]),
    ctx.opts,
    { models: rows, count: rows.reduce((sum, row) => sum + row.count, 0) },
    'no models. refresh with: ocproxy models --refresh',
  );
  if (ctx.opts.json) return;
  const disabled = rows.filter((row) => !row.enabled);
  if (disabled.length > 0) {
    print(
      `\ndisabled: ${disabled.map((row) => row.upstream).join(', ')} — enable with ocproxy provider enable <name>`,
      ctx.opts,
    );
  }
}
