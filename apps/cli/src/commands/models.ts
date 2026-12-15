import { loadConfig } from '@ocproxy/core';
import { getUpstreamAdapter } from '@ocproxy/proxy';
import { fail, print, showTable } from '../output';
import type { CliContext } from '../types';

export async function modelsCommand(ctx: CliContext): Promise<void> {
  const config = loadConfig(ctx.configFile, ctx.runtime);
  const names = Object.keys(config.upstreams);
  if (names.length === 0) fail('no upstreams configured: ocproxy upstream add …', ctx.opts);

  const cacheDir = ctx.runtime.path.join(ctx.paths.cache, 'models');
  const rows: Array<{ upstream: string; count: number; sample: string; enabled: boolean; error?: string }> = [];

  for (const name of names) {
    const cfg = config.upstreams[name];
    if (!cfg) continue;
    const enabled = cfg.enabled !== false;
    if (!enabled && !ctx.opts.json) {
      // Disabled upstreams serve nothing; show the state instead of fetching.
      rows.push({ upstream: name, count: 0, sample: '', enabled: false });
      continue;
    }
    const file = ctx.runtime.path.join(cacheDir, `${name.replace(/[^a-zA-Z0-9._-]/g, '_')}.json`);
    let ids: string[] = [];
    if (!ctx.flags.refresh && ctx.runtime.fs.statKind(file) === 'file') {
      try {
        const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as unknown;
        // Cache shape differs by writer: `[id…]` (this command) or
        // `{ v, at, ids: [id…] }` (the proxy's shared catalog cache).
        if (Array.isArray(parsed)) ids = parsed as string[];
        else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { ids?: unknown }).ids)) {
          ids = (parsed as { ids: string[] }).ids;
        } else ids = [];
      } catch {
        ids = [];
      }
    } else {
      const adapter = getUpstreamAdapter(cfg.type ?? 'openai-compatible');
      const adapterCtx = { cfg, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
      const endpoint = adapter.modelsUrl(adapterCtx);
      try {
        if (!endpoint) throw new Error('no models endpoint');
        const res = await ctx.runtime.network.fetch(endpoint, {
          headers: adapter.modelsHeaders(adapterCtx),
          signal: AbortSignal.timeout(15000),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = (await res.json()) as { data?: Array<{ id?: string }> };
        ids = (data.data ?? []).map((model) => model.id).filter((id): id is string => Boolean(id));
        ctx.runtime.fs.mkdirp(cacheDir);
        ctx.runtime.fs.writeText(file, JSON.stringify(ids));
      } catch (e) {
        rows.push({ upstream: name, count: 0, sample: '', enabled, error: String((e as Error).message) });
        continue;
      }
    }
    rows.push({ upstream: name, count: ids.length, sample: ids.slice(0, 4).join(', '), enabled });
  }

  showTable(
    'models',
    ['upstream', 'enabled', 'models', 'sample'],
    rows.map((row) => [
      row.upstream,
      row.enabled ? 'yes' : 'no',
      row.error ? 'error' : String(row.count),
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
      `\ndisabled: ${disabled.map((row) => row.upstream).join(', ')} — enable with ocproxy upstream enable <name>`,
      ctx.opts,
    );
  }
}
