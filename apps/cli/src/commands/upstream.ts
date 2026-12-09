import {
  type UpstreamConfig,
  builtinDefaults,
  createConfigStore,
  isBuiltinUpstream,
  stripBuiltinDefaultFields,
} from '@ocproxy/core';
import { getUpstreamAdapter } from '@ocproxy/proxy';
import { fail, ok, print } from '../output';
import { kv, table } from '../style';
import type { CliContext } from '../types';

const TYPES = [
  'opencode-free',
  'opencode-go',
  'opencode-console',
  'openai',
  'anthropic',
  'google',
  'openai-compatible',
];

function applyFlags(cfg: UpstreamConfig, ctx: CliContext): void {
  if (ctx.flags.type !== undefined) {
    const type = String(ctx.flags.type);
    if (!TYPES.includes(type)) fail(`--type must be one of ${TYPES.join(', ')}`, ctx.opts);
    cfg.type = type as UpstreamConfig['type'];
  }
  if (ctx.flags['base-url'] !== undefined) cfg.base_url = String(ctx.flags['base-url']);
  if (ctx.flags['api-key'] !== undefined) cfg.api_key = String(ctx.flags['api-key']);
  if (ctx.flags.session !== undefined) cfg.session = String(ctx.flags.session);
  if (ctx.flags['requires-session'] !== undefined)
    cfg.requires_session = ctx.flags['requires-session'] === true || ctx.flags['requires-session'] === 'true';
  if (ctx.flags['context-window'] !== undefined) cfg.context_window = Number(ctx.flags['context-window']);
  if (ctx.flags.rpm !== undefined) cfg.rate_limit = { ...cfg.rate_limit, requests_per_minute: Number(ctx.flags.rpm) };
  if (ctx.flags.concurrency !== undefined) cfg.concurrency = Number(ctx.flags.concurrency);
  if (ctx.flags.weight !== undefined) cfg.weight = Number(ctx.flags.weight);
}

/**
 * For built-in upstreams the config store only ever holds the user delta, so
 * updates apply to the delta, never to the compiled defaults.
 */
function updateUserUpstream(ctx: CliContext, name: string, mutate: (delta: UpstreamConfig) => void): void {
  const store = createConfigStore(ctx.configFile, ctx.runtime);
  store.update((draft) => {
    const defaults = builtinDefaults(name);
    const existing = draft.upstreams[name];
    if (defaults && existing && existing.type !== defaults.type) {
      fail(`upstream '${name}' is built in as type '${defaults.type}'; the type cannot be overridden`, ctx.opts);
    }
    const delta = stripBuiltinDefaultFields(name, existing ?? { type: defaults?.type ?? 'openai-compatible' });
    mutate(delta);
    draft.upstreams[name] = delta;
  });
}

export async function upstreamCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const name = args[1];
  const store = createConfigStore(ctx.configFile, ctx.runtime);

  if (sub === 'list') {
    const cfg = store.read();
    const rows = Object.entries(cfg.upstreams).map(([key, upstream]) => ({
      name: key,
      type: upstream.type,
      base: upstream.base_url ?? '(adapter default)',
      enabled: upstream.enabled === false ? 'no' : 'yes',
      builtin: isBuiltinUpstream(key) ? 'yes' : '',
      default: cfg.defaults?.upstream === key ? 'yes' : '',
    }));
    if (ctx.opts.json) print({ upstreams: rows }, ctx.opts);
    else
      print(
        table(
          ['name', 'type', 'base', 'enabled', 'builtin', 'default'],
          rows.map((r) => [r.name, r.type, r.base, r.enabled, r.builtin, r.default]),
        ),
        ctx.opts,
      );
    return;
  }

  if (sub === 'add') {
    if (!name) fail('usage: ocproxy upstream add NAME --type TYPE [--base-url URL] [--api-key KEY]', ctx.opts);
    if (isBuiltinUpstream(name)) {
      fail(`'${name}' is built in and always present; override it with 'ocproxy upstream set'`, ctx.opts);
    }
    const cfg = store.read();
    if (cfg.upstreams[name]) fail(`upstream '${name}' already exists`, ctx.opts);
    if (ctx.flags.type === undefined) fail('--type is required', ctx.opts);
    const next: UpstreamConfig = { type: 'openai-compatible' };
    applyFlags(next, ctx);
    store.update((draft) => {
      draft.upstreams[name] = next;
    });
    ok(`added upstream ${name}`, ctx.opts);
    return;
  }

  if (sub === 'set') {
    if (!name) fail('usage: ocproxy upstream set NAME [flags]', ctx.opts);
    if (!store.read().upstreams[name]) fail(`upstream '${name}' not found`, ctx.opts);
    if (isBuiltinUpstream(name)) {
      updateUserUpstream(ctx, name, (delta) => applyFlags(delta, ctx));
    } else {
      store.update((draft) => {
        const upstream = draft.upstreams[name];
        if (upstream) applyFlags(upstream, ctx);
      });
    }
    ok(`updated upstream ${name}`, ctx.opts);
    return;
  }

  if (sub === 'remove') {
    if (!name) fail('usage: ocproxy upstream remove NAME', ctx.opts);
    if (isBuiltinUpstream(name)) {
      fail(`'${name}' is built in and cannot be removed; hide it with 'ocproxy upstream disable ${name}'`, ctx.opts);
    }
    store.update((draft) => {
      delete draft.upstreams[name];
      if (draft.defaults?.upstream === name && draft.defaults) draft.defaults.upstream = undefined;
    });
    ok(`removed upstream ${name}`, ctx.opts);
    return;
  }

  if (sub === 'enable' || sub === 'disable') {
    if (!name) fail(`usage: ocproxy upstream ${sub} NAME`, ctx.opts);
    if (!store.read().upstreams[name]) fail(`upstream '${name}' not found`, ctx.opts);
    const enabled = sub === 'enable';
    if (isBuiltinUpstream(name)) {
      updateUserUpstream(ctx, name, (delta) => {
        delta.enabled = enabled;
      });
    } else {
      store.update((draft) => {
        const upstream = draft.upstreams[name];
        if (upstream) upstream.enabled = enabled;
      });
    }
    ok(`${enabled ? 'enabled' : 'disabled'} upstream ${name}`, ctx.opts);
    return;
  }

  if (sub === 'default') {
    if (!name) fail('usage: ocproxy upstream default NAME', ctx.opts);
    if (!store.read().upstreams[name]) fail(`upstream '${name}' not found`, ctx.opts);
    if (name === 'opencode-free') {
      fail('the free lane is never a default; point clients at it explicitly', ctx.opts);
    }
    store.update((draft) => {
      draft.defaults = { ...draft.defaults, upstream: name };
    });
    ok(`default upstream is ${name}`, ctx.opts);
    return;
  }

  if (sub === 'test') {
    if (!name) fail('usage: ocproxy upstream test NAME', ctx.opts);
    const config = store.read();
    const upstream = config.upstreams[name];
    if (!upstream) fail(`upstream '${name}' not found`, ctx.opts);
    const adapter = getUpstreamAdapter(upstream.type);
    const adapterCtx = { cfg: upstream, config, protocol: 'openai', incomingPath: '', now: ctx.runtime.system.now() };
    const endpoint = adapter.modelsUrl(adapterCtx);
    if (!endpoint) fail('this upstream has no models endpoint', ctx.opts);
    try {
      const started = ctx.runtime.system.now();
      const res = await ctx.runtime.network.fetch(endpoint, {
        headers: adapter.modelsHeaders(adapterCtx),
        signal: AbortSignal.timeout(15_000),
      });
      const ms = ctx.runtime.system.now() - started;
      if (!res.ok) fail(`${name}: HTTP ${res.status} in ${ms}ms`, ctx.opts);
      const data = (await res.json()) as { data?: unknown[] };
      ok(`${name}: HTTP ${res.status}, ${data.data?.length ?? 0} models in ${ms}ms`, ctx.opts);
    } catch (e) {
      fail(`${name}: ${String((e as Error).message)}`, ctx.opts);
    }
    return;
  }

  fail(`upstream ${sub}: unknown subcommand`, ctx.opts);
}
