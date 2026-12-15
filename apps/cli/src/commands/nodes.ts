import { nodeNameFromEnrollmentUrl, parseNodeTokenEnrollment } from '@ocproxy/core';
import { probeNodeModels } from '../models-mesh';
import { type NodeFingerprint, parseNodeFingerprint } from '../node-info';
import { mintNodeToken } from '../node-rotate';
import { fail, print, show, showTable } from '../output';
import { renderQrTerminal } from '../qrterm';
import { progress, readService } from '../services';
import { report } from '../style';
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

/** One enrolled worker session token stored on the primary. */
export type NodeEnrolledToken = {
  token: string;
  prefix?: string;
  enrolled_at?: string;
  expires_at?: string;
};

export interface NodeRecord {
  name: string;
  url: string;
  /** @deprecated Prefer `tokens`; kept for older nodes.json. */
  token?: string;
  /** Multiple enrolled session tokens for the same worker host. */
  tokens?: NodeEnrolledToken[];
  /** Stable public host id (fingerprint) for dedupe. */
  host_id?: string;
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

/** All bearer tokens for a node (tokens[] + legacy token). */
export function nodeBearerTokens(node: NodeRecord): string[] {
  const out: string[] = [];
  if (Array.isArray(node.tokens)) {
    for (const row of node.tokens) {
      if (row?.token && !out.includes(row.token)) out.push(row.token);
    }
  }
  if (node.token && !out.includes(node.token)) out.push(node.token);
  return out;
}

export function primaryNodeToken(node: NodeRecord): string | undefined {
  return nodeBearerTokens(node)[0];
}

export function addEnrolledToken(node: NodeRecord, entry: NodeEnrolledToken): void {
  const tokens = Array.isArray(node.tokens) ? [...node.tokens] : [];
  if (node.token && !tokens.some((t) => t.token === node.token)) {
    tokens.unshift({ token: node.token, prefix: node.token.slice(0, 12) });
  }
  if (!tokens.some((t) => t.token === entry.token)) tokens.push(entry);
  node.tokens = tokens;
  node.token = tokens[0]?.token;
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
          if (parsed) {
            node.fingerprint = parsed;
            if (parsed.host_id) node.host_id = parsed.host_id;
          }
        }
      } catch {
        /* fingerprint is best-effort; health already succeeded */
      }
      // Refresh mesh model cache under a stored node token (stale ≠ wipe).
      if (primaryNodeToken(node)) {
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

export function redactNode(
  node: NodeRecord,
): Omit<NodeRecord, 'token' | 'tokens'> & {
  has_token: boolean;
  token_count: number;
  tokens?: Array<{ prefix?: string; enrolled_at?: string; expires_at?: string }>;
} {
  const { token: _token, tokens, ...rest } = node;
  const bearers = nodeBearerTokens(node);
  return {
    ...rest,
    has_token: bearers.length > 0,
    token_count: bearers.length,
    tokens: tokens?.map(({ prefix, enrolled_at, expires_at }) => ({ prefix, enrolled_at, expires_at })),
  };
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
      // Best-effort host_id probe so re-add can dedupe.
      let host_id: string | undefined;
      try {
        const infoRes = await ctx.runtime.network.fetch(new URL('/api/node-info', url), {
          signal: AbortSignal.timeout(5000),
        });
        if (infoRes.ok) {
          const fp = parseNodeFingerprint(await infoRes.json().catch(() => null));
          if (fp?.host_id) {
            host_id = fp.host_id;
            const clash = store.nodes.find((n) => n.host_id === host_id);
            if (clash) fail(`node already exists as '${clash.name}' (host_id ${host_id})`, ctx.opts);
          }
        }
      } catch {
        /* optional */
      }
      const token = typeof ctx.flags.token === 'string' ? ctx.flags.token : undefined;
      const node: NodeRecord = {
        name,
        url,
        host_id,
        label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
        enabled: true,
        softCap: Number(ctx.flags.cap ?? 150),
        usedToday: 0,
        cooldownUntil: 0,
      };
      if (token) addEnrolledToken(node, { token, prefix: token.slice(0, 12), enrolled_at: new Date().toISOString() });
      store.nodes.push(node);
      writeNodeStore(ctx, store);
      show(
        'nodes add',
        [
          ['name', name],
          ['address', url],
          ['enabled', 'yes'],
          ['host_id', host_id ?? '-'],
        ],
        ctx.opts,
        { name, url, enabled: true, host_id: host_id ?? null },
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
    case 'reset': {
      // Soft-cap usage / cooldown are policy state — not credential lifecycle.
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
        'nodes reset',
        [
          ['nodes', String(targets.length)],
          ['counters', 'reset'],
          ['cooldown', 'cleared'],
        ],
        ctx.opts,
        { reset: targets.length, counters: 'reset', cooldown: 'cleared' },
      );
      return;
    }
    case 'rotate': {
      // Worker-side: mint a **new** node-session token (never replaces). Multiple coexist.
      const upstreams = csvFlag(ctx.flags.upstreams) ?? csvFlag(ctx.flags.upstream);
      const from = typeof args[1] === 'string' && args[1].trim() ? args[1].trim() : undefined;
      const expiresFlag =
        typeof ctx.flags.expires === 'string'
          ? ctx.flags.expires
          : ctx.flags['never-expires']
            ? 'never'
            : undefined;
      try {
        const result = mintNodeToken(ctx, {
          url: defaultAdvertiseUrl(ctx),
          upstreams,
          label: typeof ctx.flags.label === 'string' ? ctx.flags.label : undefined,
          expires: expiresFlag,
          from,
          actor: 'cli',
        });
        if (ctx.opts.json) {
          print(
            {
              prefix: result.prefix,
              url: result.payload.url,
              token: result.token,
              enrollment: result.enrollment,
              issued_at: result.issued_at,
              expires_at: result.expires_at,
              host_id: result.host_id,
              action: 'minted',
            },
            ctx.opts,
          );
          return;
        }
        if (ctx.opts.quiet) return;
        print('');
        print('new node session token. paste via Nodes → Scan / `nodes enroll` (show once).');
        print('');
        print(
          report('nodes rotate', [
            ['url', result.payload.url],
            ['token', `${result.prefix}…`],
            ['expires', result.expires_at],
            ['host_id', result.host_id],
            ['action', 'minted'],
          ]),
        );
        print('');
        print(renderQrTerminal(result.enrollment));
        print('');
        print('scan the qr on the primary; use --json when you need the full enrollment payload');
      } catch (e) {
        fail(String((e as Error).message), ctx.opts);
      }
      return;
    }
    case 'set': {
      const name = args[1];
      const node = name ? findNode(store, name) : undefined;
      if (!node) fail(`node '${name ?? ''}' not found`, ctx.opts);
      if (ctx.flags.cap !== undefined) node.softCap = Number(ctx.flags.cap);
      if (ctx.flags.url !== undefined) node.url = String(ctx.flags.url);
      if (ctx.flags.token !== undefined) {
        const t = String(ctx.flags.token);
        addEnrolledToken(node, { token: t, prefix: t.slice(0, 12), enrolled_at: new Date().toISOString() });
      }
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
    case 'enroll': {
      // Primary-side: accept enrollment JSON (arg or --enrollment).
      const raw = typeof ctx.flags.enrollment === 'string' ? ctx.flags.enrollment : args[1];
      if (!raw || typeof raw !== 'string') {
        fail("usage: ocproxy nodes enroll '<enrollment-json>' [--name NAME] [--cap N]", ctx.opts);
      }
      const parsed = parseNodeTokenEnrollment(raw);
      if (!parsed) fail('invalid enrollment JSON', ctx.opts);
      const host_id = parsed.host_id;
      const byHost = host_id ? store.nodes.find((n) => n.host_id === host_id) : undefined;
      const requestedName =
        typeof ctx.flags.name === 'string' && ctx.flags.name.trim()
          ? ctx.flags.name.trim()
          : nodeNameFromEnrollmentUrl(parsed.url);
      const entry: NodeEnrolledToken = {
        token: parsed.token,
        prefix: parsed.token.slice(0, 12),
        enrolled_at: new Date().toISOString(),
        expires_at: parsed.expires_at,
      };
      if (byHost) {
        byHost.url = parsed.url;
        if (parsed.label) byHost.label = parsed.label;
        if (ctx.flags.cap !== undefined) byHost.softCap = Number(ctx.flags.cap);
        addEnrolledToken(byHost, entry);
        writeNodeStore(ctx, store);
        show(
          'nodes enroll',
          [
            ['name', byHost.name],
            ['address', byHost.url],
            ['host_id', host_id ?? '-'],
            ['tokens', String(nodeBearerTokens(byHost).length)],
            ['note', `node already exists as '${byHost.name}'`],
          ],
          ctx.opts,
          {
            name: byHost.name,
            url: byHost.url,
            host_id: host_id ?? null,
            updated: true,
            already_exists: true,
            token_count: nodeBearerTokens(byHost).length,
          },
        );
        return;
      }
      if (findNode(store, requestedName)) {
        fail(`node '${requestedName}' already exists (different host_id); pick --name`, ctx.opts);
      }
      const created: NodeRecord = {
        name: requestedName,
        url: parsed.url,
        host_id,
        label: parsed.label,
        enabled: true,
        softCap: Number(ctx.flags.cap ?? 150),
        usedToday: 0,
        cooldownUntil: 0,
      };
      addEnrolledToken(created, entry);
      store.nodes.push(created);
      writeNodeStore(ctx, store);
      show(
        'nodes enroll',
        [
          ['name', requestedName],
          ['address', parsed.url],
          ['host_id', host_id ?? '-'],
          ['created', 'yes'],
          ['tokens', '1'],
        ],
        ctx.opts,
        { name: requestedName, url: parsed.url, host_id: host_id ?? null, created: true, token_count: 1 },
      );
      return;
    }
    default:
      fail(`nodes ${sub}: planned, not implemented yet`, ctx.opts);
  }
}
