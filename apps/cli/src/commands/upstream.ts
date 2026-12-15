import {
  UpstreamError,
  type UpstreamFlags,
  type UpstreamType,
  createConfigStore,
  createUpstreamAccessor,
} from '@ocproxy/core';
import { getUpstreamAdapter } from '@ocproxy/proxy';
import { fail, show, showTable } from '../output';
import type { CliContext } from '../types';

const TYPES: UpstreamType[] = [
  'opencode-free',
  'opencode-go',
  'opencode-console',
  'openai',
  'anthropic',
  'google',
  'openai-compatible',
];

/** Typed flags: raw argv strings parsed once, then handed to the accessor. */
function parseFlags(ctx: CliContext): UpstreamFlags {
  const flags: UpstreamFlags = {};
  if (ctx.flags.type !== undefined) {
    const type = String(ctx.flags.type) as UpstreamType;
    if (!TYPES.includes(type)) fail(`--type must be one of ${TYPES.join(', ')}`, ctx.opts);
    flags.type = type;
  }
  if (ctx.flags['base-url'] !== undefined) flags.baseUrl = String(ctx.flags['base-url']);
  if (ctx.flags['api-key'] !== undefined) flags.apiKey = String(ctx.flags['api-key']);
  if (ctx.flags.session !== undefined) flags.session = String(ctx.flags.session);
  if (ctx.flags['requires-session'] !== undefined)
    flags.requiresSession = ctx.flags['requires-session'] === true || ctx.flags['requires-session'] === 'true';
  if (ctx.flags['context-window'] !== undefined) flags.contextWindow = Number(ctx.flags['context-window']);
  if (ctx.flags.rpm !== undefined) flags.requestsPerMinute = Number(ctx.flags.rpm);
  if (ctx.flags.concurrency !== undefined) flags.concurrency = Number(ctx.flags.concurrency);
  if (ctx.flags.weight !== undefined) flags.weight = Number(ctx.flags.weight);
  if (ctx.flags.header !== undefined) {
    const headers: Record<string, string> = {};
    for (const line of String(ctx.flags.header).split('\n')) {
      const split = line.indexOf(':');
      if (split <= 0) fail('usage: --header Name: value', ctx.opts);
      headers[line.slice(0, split).trim()] = line.slice(split + 1).trim();
    }
    flags.headers = headers;
  }
  return flags;
}

/** Runs one accessor operation and turns domain errors into CLI failures. */
async function run(ctx: CliContext, op: (accessor: ReturnType<typeof createUpstreamAccessor>) => Promise<void> | void) {
  try {
    await op(createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime));
  } catch (e) {
    if (e instanceof UpstreamError) fail(e.message, ctx.opts);
    throw e;
  }
}

export async function upstreamCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const name = args[1];

  if (sub === 'list') {
    await run(ctx, (accessor) => {
      const cfg = createConfigStore(ctx.configFile, ctx.runtime).read();
      const rows = accessor.list().map((view) => ({
        name: view.name,
        type: view.type,
        base: view.baseUrl ?? '(adapter default)',
        enabled: view.enabled ? 'yes' : 'no',
        builtin: view.builtin ? 'yes' : '',
        default: cfg.defaults?.upstream === view.name ? 'yes' : '',
      }));
      showTable(
        'upstreams',
        ['name', 'type', 'enabled', 'default', 'base'],
        rows.map((r) => [r.name, r.type, r.enabled, r.default || '-', r.base]),
        ctx.opts,
        { upstreams: rows },
        'no upstreams. add one with: ocproxy upstream add NAME --type TYPE',
      );
    });
    return;
  }

  if (sub === 'add') {
    if (!name) fail('usage: ocproxy upstream add NAME --type TYPE [--base-url URL] [--api-key KEY]', ctx.opts);
    const flags = parseFlags(ctx);
    await run(ctx, (accessor) => accessor.create(name, flags));
    const view = createUpstreamAccessor(createConfigStore(ctx.configFile, ctx.runtime), ctx.runtime).get(name);
    show(
      'upstream add',
      [
        ['name', name],
        ['type', view?.type ?? String(flags.type ?? '-')],
        ['base', view?.baseUrl ?? '(adapter default)'],
        ['enabled', view?.enabled === false ? 'no' : 'yes'],
      ],
      ctx.opts,
      {
        name,
        type: view?.type ?? flags.type ?? null,
        base_url: view?.baseUrl ?? null,
        enabled: view?.enabled !== false,
      },
    );
    return;
  }

  if (sub === 'set') {
    if (!name) fail('usage: ocproxy upstream set NAME [flags]', ctx.opts);
    const flags = parseFlags(ctx);
    await run(ctx, (accessor) => accessor.update(name, flags));
    const changed = Object.entries(flags)
      .filter(([, value]) => value !== undefined)
      .map(([key]) => key);
    show(
      'upstream set',
      [
        ['name', name],
        ['changed', changed.join(', ') || '-'],
      ],
      ctx.opts,
      { name, changed },
    );
    return;
  }

  if (sub === 'remove') {
    if (!name) fail('usage: ocproxy upstream remove NAME', ctx.opts);
    await run(ctx, (accessor) => accessor.remove(name));
    show(
      'upstream remove',
      [
        ['name', name],
        ['next', 'ocproxy upstream list'],
      ],
      ctx.opts,
      { name, removed: true },
    );
    return;
  }

  if (sub === 'enable' || sub === 'disable') {
    if (!name) fail(`usage: ocproxy upstream ${sub} NAME`, ctx.opts);
    await run(ctx, (accessor) => accessor.setEnabled(name, sub === 'enable'));
    show(
      `upstream ${sub}`,
      [
        ['name', name],
        ['enabled', sub === 'enable' ? 'yes' : 'no'],
        ...(sub === 'disable' ? ([['requests', '403 while disabled']] as Array<[string, string]>) : []),
      ],
      ctx.opts,
      { name, enabled: sub === 'enable', ...(sub === 'disable' ? { requests: 403 } : {}) },
    );
    return;
  }

  if (sub === 'default') {
    if (!name) fail('usage: ocproxy upstream default NAME', ctx.opts);
    const previous = createConfigStore(ctx.configFile, ctx.runtime).read().defaults?.upstream ?? null;
    await run(ctx, (accessor) => accessor.setDefault(name));
    show(
      'upstream default',
      [
        ['previous', previous ?? '-'],
        ['default', name],
      ],
      ctx.opts,
      { previous, default: name },
    );
    return;
  }

  if (sub === 'test') {
    if (!name) fail('usage: ocproxy upstream test NAME', ctx.opts);
    await run(ctx, async (accessor) => {
      const view = accessor.get(name);
      if (!view) fail(`upstream '${name}' not found`, ctx.opts);
      const store = createConfigStore(ctx.configFile, ctx.runtime);
      const config = store.read();
      const adapter = getUpstreamAdapter(view.type);
      const adapterCtx = { cfg: view.cfg, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
      const endpoint = adapter.modelsUrl(adapterCtx);
      if (!endpoint) fail('this upstream has no models endpoint', ctx.opts);
      const health = await accessor.health(name, async () => {
        const started = ctx.runtime.system.now();
        try {
          const res = await ctx.runtime.network.fetch(endpoint, {
            headers: adapter.modelsHeaders(adapterCtx),
            signal: AbortSignal.timeout(15_000),
          });
          const ms = ctx.runtime.system.now() - started;
          return { ok: res.ok, status: res.status, ms, error: res.ok ? undefined : `HTTP ${res.status}` };
        } catch (e) {
          return {
            ok: false,
            status: null,
            ms: ctx.runtime.system.now() - started,
            error: String((e as Error).message),
          };
        }
      });
      if (!health.ok) fail(`${name}: ${health.error ?? 'unhealthy'} in ${health.ms}ms`, ctx.opts);
      show(
        'upstream test',
        [
          ['name', name],
          ['reachable', 'yes'],
          ['status', `HTTP ${health.status}`],
          ['latency', `${health.ms}ms`],
          ['cache', '60s'],
        ],
        ctx.opts,
        { name, reachable: true, status: health.status, latency_ms: health.ms },
      );
    });
    return;
  }

  fail(`upstream ${sub}: unknown subcommand`, ctx.opts);
}
