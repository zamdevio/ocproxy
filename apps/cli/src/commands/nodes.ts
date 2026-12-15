import { fail, ok, print } from '../output';
import type { CliContext } from '../types';

export interface NodeRecord {
  name: string;
  url: string;
  token?: string;
  label?: string;
  enabled: boolean;
  softCap: number;
  usedToday: number;
  cooldownUntil: number;
  lastProbe?: { at: number; ok: boolean; detail: string };
  lastError?: string;
}

export interface NodeStore {
  nodes: NodeRecord[];
}

function storeFile(ctx: CliContext): string {
  return ctx.runtime.path.join(ctx.paths.data, 'nodes.json');
}

export function readNodeStore(ctx: CliContext): NodeStore {
  const file = storeFile(ctx);
  if (ctx.runtime.fs.statKind(file) !== 'file') return { nodes: [] };
  try {
    const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as Partial<NodeStore>;
    return { nodes: Array.isArray(parsed.nodes) ? parsed.nodes : [] };
  } catch {
    return { nodes: [] };
  }
}

export function writeNodeStore(ctx: CliContext, store: NodeStore): void {
  ctx.runtime.fs.mkdirp(ctx.paths.data);
  const file = storeFile(ctx);
  ctx.runtime.fs.writeText(file, `${JSON.stringify(store, null, 2)}\n`);
  ctx.runtime.fs.chmod(file, 0o600);
}

function findNode(store: NodeStore, name: string): NodeRecord | undefined {
  return store.nodes.find((node) => node.name === name);
}

async function probe(ctx: CliContext, node: NodeRecord): Promise<void> {
  const started = ctx.runtime.system.now();
  try {
    const res = await ctx.runtime.network.fetch(new URL('/health', node.url), {
      signal: AbortSignal.timeout(5000),
    });
    node.lastProbe = { at: started, ok: res.ok, detail: `HTTP ${res.status}` };
    if (res.ok) {
      node.cooldownUntil = 0;
      node.lastError = undefined;
    } else {
      node.cooldownUntil = started + 60_000;
      node.lastError = `HTTP ${res.status}`;
    }
  } catch (e) {
    node.lastProbe = { at: started, ok: false, detail: String((e as Error).message) };
    node.cooldownUntil = started + 60_000;
    node.lastError = String((e as Error).message);
  }
}

export async function nodesCommand(ctx: CliContext, args: string[]): Promise<void> {
  const sub = args[0] ?? 'list';
  const store = readNodeStore(ctx);
  const now = ctx.runtime.system.now();

  switch (sub) {
    case 'list':
    case 'status': {
      const rows = store.nodes.map((node) => ({
        name: node.name,
        url: node.url,
        label: node.label,
        enabled: node.enabled,
        state: !node.enabled
          ? 'disabled'
          : node.cooldownUntil > now
            ? 'cooling'
            : node.usedToday >= node.softCap
              ? 'capped'
              : 'ready',
        used: `${node.usedToday}/${node.softCap}`,
        last: node.lastProbe?.detail,
      }));
      if (ctx.opts.json) {
        print({ nodes: rows }, ctx.opts);
      } else if (rows.length === 0) {
        print('no nodes registered', ctx.opts);
      } else {
        for (const row of rows) print(`${row.name}\t${row.state}\t${row.used}\t${row.url}`, ctx.opts);
      }
      return;
    }
    case 'add': {
      const name = args[1];
      const url = args[2];
      if (!name || !url) fail('usage: ocproxy nodes add NAME URL [--token T] [--label L] [--cap N]', ctx.opts);
      if (findNode(store, name)) fail(`node '${name}' already exists`, ctx.opts);
      store.nodes.push({
        name,
        url,
        token: typeof ctx.flags.token === 'string' ? ctx.flags.token : undefined,
        label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
        enabled: true,
        softCap: Number(ctx.flags.cap ?? 150),
        usedToday: 0,
        cooldownUntil: 0,
      });
      writeNodeStore(ctx, store);
      ok(`added node ${name}`, ctx.opts);
      return;
    }
    case 'rm': {
      const name = args[1];
      if (!name) fail('usage: ocproxy nodes rm NAME', ctx.opts);
      const next = store.nodes.filter((node) => node.name !== name);
      if (next.length === store.nodes.length) fail(`node '${name}' not found`, ctx.opts);
      writeNodeStore(ctx, { nodes: next });
      ok(`removed node ${name}`, ctx.opts);
      return;
    }
    case 'enable':
    case 'disable': {
      const name = args[1];
      const node = name ? findNode(store, name) : undefined;
      if (!node) fail(`node '${name ?? ''}' not found`, ctx.opts);
      node.enabled = sub === 'enable';
      writeNodeStore(ctx, store);
      ok(`${sub}d node ${node.name}`, ctx.opts);
      return;
    }
    case 'probe':
    case 'wake': {
      const targets = args[1] ? store.nodes.filter((node) => node.name === args[1]) : store.nodes;
      if (targets.length === 0) fail('no nodes to probe', ctx.opts);
      for (const node of targets) await probe(ctx, node);
      writeNodeStore(ctx, store);
      for (const node of targets) {
        ok(`${node.name}: ${node.lastProbe?.ok ? 'ready' : (node.lastProbe?.detail ?? 'failed')}`, ctx.opts);
      }
      return;
    }
    case 'rotate': {
      const name = args[1];
      const targets = name ? store.nodes.filter((node) => node.name === name) : store.nodes;
      if (targets.length === 0) fail(`node '${name ?? ''}' not found`, ctx.opts);
      for (const node of targets) {
        node.usedToday = 0;
        node.cooldownUntil = 0;
        node.lastError = undefined;
      }
      writeNodeStore(ctx, store);
      ok(`rotated ${targets.length} node(s)`, ctx.opts);
      return;
    }
    case 'set': {
      const name = args[1];
      const node = name ? findNode(store, name) : undefined;
      if (!node) fail(`node '${name ?? ''}' not found`, ctx.opts);
      if (ctx.flags.cap !== undefined) node.softCap = Number(ctx.flags.cap);
      if (ctx.flags.url !== undefined) node.url = String(ctx.flags.url);
      if (ctx.flags.token !== undefined) node.token = String(ctx.flags.token);
      if (ctx.flags.label !== undefined) node.label = String(ctx.flags.label);
      writeNodeStore(ctx, store);
      ok(`updated node ${node.name}`, ctx.opts);
      return;
    }
    default:
      fail(`nodes ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
