import { parseNodeLinkEnrollment } from '@ocproxy/core';
import { probeNodeModels } from '../models-mesh';
import { type NodeFingerprint, parseNodeFingerprint } from '../node-info';
import { mintNodeLinkCredential } from '../node-link-mint';
import { fail, print, show, showTable } from '../output';
import { renderQrTerminal } from '../qrterm';
import { progress, readService } from '../services';
import type { CliContext } from '../types';

function csvFlag(value: string | boolean | undefined): string[] | undefined {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);
}

function defaultAdvertiseUrl(ctx: CliContext): string {
  if (typeof ctx.flags.url === 'string' && ctx.flags.url.trim()) return ctx.flags.url.trim().replace(/\/$/, '');
  const proxy = readService(ctx, 'proxy');
  const port = proxy?.port ?? 7410;
  return `http://127.0.0.1:${port}`;
}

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
  /** Compact host fingerprint from worker `GET /api/node-info`. */
  fingerprint?: NodeFingerprint;
  /** Optional provenance when a worker's children are imported later. */
  parent?: string;
  via?: string;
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

export async function probeNode(ctx: CliContext, node: NodeRecord): Promise<void> {
  const started = ctx.runtime.system.now();
  try {
    const res = await ctx.runtime.network.fetch(new URL('/health', node.url), {
      signal: AbortSignal.timeout(5000),
    });
    node.lastProbe = { at: started, ok: res.ok, detail: `HTTP ${res.status}` };
    if (res.ok) {
      node.cooldownUntil = 0;
      node.lastError = undefined;
      try {
        const infoRes = await ctx.runtime.network.fetch(new URL('/api/node-info', node.url), {
          signal: AbortSignal.timeout(5000),
        });
        if (infoRes.ok) {
          const parsed = parseNodeFingerprint(await infoRes.json().catch(() => null));
          if (parsed) node.fingerprint = parsed;
        }
      } catch {
        /* fingerprint is best-effort; health already succeeded */
      }
      // Refresh mesh model cache under the stored node token (stale ≠ wipe).
      if (node.token) {
        try {
          await probeNodeModels(ctx, node, true);
        } catch {
          /* models probe is best-effort after health */
        }
      }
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

function fingerprintLabel(node: NodeRecord): string {
  const fp = node.fingerprint;
  if (!fp) return '-';
  const host = fp.hostname || '-';
  const machine = [fp.os, fp.arch].filter(Boolean).join('/') || '-';
  const user = fp.user || '-';
  return `${host} ${machine} ${user}`;
}

export function nodeCounts(
  store: NodeStore,
  now: number = Date.now(),
): {
  total: number;
  ready: number;
  cooling: number;
  capped: number;
  disabled: number;
} {
  let ready = 0;
  let cooling = 0;
  let capped = 0;
  let disabled = 0;
  for (const node of store.nodes) {
    if (!node.enabled) {
      disabled++;
      continue;
    }
    if (node.cooldownUntil > now) {
      cooling++;
      continue;
    }
    if (node.usedToday >= node.softCap) {
      capped++;
      continue;
    }
    ready++;
  }
  return { total: store.nodes.length, ready, cooling, capped, disabled };
}

export function redactNode(node: NodeRecord): Omit<NodeRecord, 'token'> & { has_token: boolean } {
  const { token, ...rest } = node;
  return { ...rest, has_token: Boolean(token) };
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
        fingerprint: node.fingerprint,
        host: fingerprintLabel(node),
      }));
      const ready = rows.filter((row) => row.state === 'ready').length;
      const cooling = rows.filter((row) => row.state === 'cooling').length;
      const capped = rows.filter((row) => row.state === 'capped').length;
      if (sub === 'status' && !ctx.opts.json && !ctx.opts.quiet) {
        show(
          'nodes status',
          [
            ['ready', String(ready)],
            ['cooling', String(cooling)],
            ['capped', String(capped)],
            ['total', String(rows.length)],
          ],
          ctx.opts,
        );
      }
      showTable(
        sub === 'status' ? 'nodes' : 'nodes list',
        ['name', 'enabled', 'state', 'used', 'host', 'address'],
        rows.map((row) => [row.name, row.enabled ? 'yes' : 'no', row.state, row.used, row.host, row.url]),
        ctx.opts,
        sub === 'status' ? { ready, cooling, capped, nodes: rows } : { nodes: rows },
        'no nodes registered. add one with: ocproxy nodes add NAME URL',
      );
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
      show(
        'nodes add',
        [
          ['name', name],
          ['address', url],
          ['enabled', 'yes'],
        ],
        ctx.opts,
        { name, url, enabled: true },
      );
      return;
    }
    case 'remove':
    case 'rm': {
      const name = args[1];
      if (!name) fail('usage: ocproxy nodes remove NAME', ctx.opts);
      const next = store.nodes.filter((node) => node.name !== name);
      if (next.length === store.nodes.length) fail(`node '${name}' not found`, ctx.opts);
      writeNodeStore(ctx, { nodes: next });
      show(
        'nodes remove',
        [
          ['name', name],
          ['remaining', String(next.length)],
        ],
        ctx.opts,
        { name, remaining: next.length },
      );
      return;
    }
    case 'enable':
    case 'disable': {
      const name = args[1];
      const node = name ? findNode(store, name) : undefined;
      if (!node) fail(`node '${name ?? ''}' not found`, ctx.opts);
      node.enabled = sub === 'enable';
      writeNodeStore(ctx, store);
      show(
        `nodes ${sub}`,
        [
          ['name', node.name],
          ['enabled', node.enabled ? 'yes' : 'no'],
        ],
        ctx.opts,
        { name: node.name, enabled: node.enabled },
      );
      return;
    }
    case 'probe':
    case 'wake': {
      const targets = args[1] ? store.nodes.filter((node) => node.name === args[1]) : store.nodes;
      if (targets.length === 0) fail('no nodes to probe', ctx.opts);
      const verb = sub === 'wake' ? 'waking' : 'probing';
      if (targets.length > 1) progress(ctx, `${verb} ${targets.length} nodes`);
      for (const node of targets) {
        if (targets.length > 1) progress(ctx, `${verb} ${node.name}`);
        await probeNode(ctx, node);
      }
      writeNodeStore(ctx, store);
      const probed = targets.map((node) => ({
        name: node.name,
        reachable: Boolean(node.lastProbe?.ok),
        detail: node.lastProbe?.detail ?? 'failed',
        latency_ms: node.lastProbe ? Math.max(0, ctx.runtime.system.now() - node.lastProbe.at) : null,
        fingerprint: node.fingerprint,
        host: fingerprintLabel(node),
      }));
      showTable(
        sub === 'wake' ? 'nodes wake' : 'nodes probe',
        ['name', 'reachable', 'host', 'detail', 'latency'],
        probed.map((row) => [
          row.name,
          row.reachable ? 'yes' : 'no',
          row.host,
          row.detail,
          row.latency_ms === null ? '-' : `${row.latency_ms}ms`,
        ]),
        ctx.opts,
        { nodes: probed },
      );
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
      show(
        'nodes rotate',
        [
          ['nodes', String(targets.length)],
          ['counters', 'reset'],
          ['cooldown', 'cleared'],
        ],
        ctx.opts,
        { rotated: targets.length, counters: 'reset', cooldown: 'cleared' },
      );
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
      const changed = ['cap', 'url', 'token', 'label'].filter((key) => ctx.flags[key] !== undefined);
      show(
        'nodes set',
        [
          ['name', node.name],
          ['changed', changed.join(', ') || '-'],
          ['address', node.url],
          ['cap', String(node.softCap)],
        ],
        ctx.opts,
        { name: node.name, changed, url: node.url, softCap: node.softCap, label: node.label ?? null },
      );
      return;
    }
    case 'link': {
      // Worker-side: mint/rotate a dedicated node-link client token and print enrollment + QR.
      const name = args[1] ?? (typeof ctx.flags.name === 'string' ? ctx.flags.name : 'node-link');
      const rotate = Boolean(ctx.flags.rotate);
      const upstreams = csvFlag(ctx.flags.upstreams) ?? csvFlag(ctx.flags.upstream);
      try {
        const result = mintNodeLinkCredential(ctx, {
          name,
          url: defaultAdvertiseUrl(ctx),
          upstreams,
          label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
          rotate,
          actor: 'cli',
        });
        if (ctx.opts.json) {
          print(
            {
              name: result.name,
              prefix: result.prefix,
              url: result.payload.url,
              token: result.token,
              enrollment: result.enrollment,
            },
            ctx.opts,
          );
          return;
        }
        show(
          rotate ? 'nodes link rotate' : 'nodes link',
          [
            ['name', result.name],
            ['prefix', result.prefix],
            ['url', result.payload.url],
            ['token', result.token],
          ],
          ctx.opts,
        );
        if (!ctx.opts.quiet) {
          print('', ctx.opts);
          print('enrollment (paste on primary Nodes → Scan):', ctx.opts);
          print(result.enrollment, ctx.opts);
          print('', ctx.opts);
          print(renderQrTerminal(result.enrollment), ctx.opts);
        }
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'enroll': {
      // Primary-side: accept enrollment JSON (arg or --enrollment).
      const raw = typeof ctx.flags.enrollment === 'string' ? ctx.flags.enrollment : args[1];
      if (!raw || typeof raw !== 'string') {
        fail("usage: ocproxy nodes enroll '<enrollment-json>' [--name NAME] [--cap N]", ctx.opts);
      }
      const parsed = parseNodeLinkEnrollment(raw);
      if (!parsed) fail('invalid node-link enrollment', ctx.opts);
      const name =
        (typeof ctx.flags.name === 'string' && ctx.flags.name.trim() ? ctx.flags.name.trim() : parsed.name) as string;
      const existing = findNode(store, name);
      if (existing) {
        existing.url = parsed.url;
        existing.token = parsed.token;
        if (parsed.label) existing.label = parsed.label;
        if (ctx.flags.cap !== undefined) existing.softCap = Number(ctx.flags.cap);
        writeNodeStore(ctx, store);
        show(
          'nodes enroll',
          [
            ['name', existing.name],
            ['address', existing.url],
            ['updated', 'yes'],
            ['token', 'set'],
          ],
          ctx.opts,
          { name: existing.name, url: existing.url, updated: true },
        );
        return;
      }
      store.nodes.push({
        name,
        url: parsed.url,
        token: parsed.token,
        label: parsed.label,
        enabled: true,
        softCap: Number(ctx.flags.cap ?? 150),
        usedToday: 0,
        cooldownUntil: 0,
      });
      writeNodeStore(ctx, store);
      show(
        'nodes enroll',
        [
          ['name', name],
          ['address', parsed.url],
          ['created', 'yes'],
          ['token', 'set'],
        ],
        ctx.opts,
        { name, url: parsed.url, created: true },
      );
      return;
    }
    default:
      fail(`nodes ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
