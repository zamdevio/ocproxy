import { ControlError } from '.';
import { groupNodeModels, probeAdvertisedModels, probeNodeModels } from '../models/mesh';
import { type NodeFingerprint, parseNodeFingerprint } from '../nodes/info';
import { type NodeEnrolledToken, type NodeRecord, addEnrolledToken, nodeBearerTokens } from '../nodes/record';
import type { CliContext } from '../types';

/**
 * Primary-side node inventory (`data/nodes.json`), shared by `ocproxy nodes`,
 * the Policies page, and `handleNodesApi`. Nothing here prints or exits:
 * validation throws `ControlError`, network probes return plain results.
 *
 * One add/enroll/set behaviour: name-clash and host_id dedupe live here, so
 * the CLI and the dashboard cannot drift.
 */

const STORE_FILE = 'nodes.json';

export interface NodePatch {
  url?: string;
  label?: string | null;
  cap?: number | null;
  enabled?: boolean;
  /** A string appends an enrolled token; null clears every stored token. */
  token?: string | null;
}

export interface NodeProbeResult {
  name: string;
  reachable: boolean;
  detail: string;
  latency_ms: number | null;
  fingerprint?: NodeFingerprint;
  host: string;
}

export interface NodeEnrollment {
  url: string;
  token: string;
  host_id?: string;
  label?: string;
  expires_at?: string;
}

export function autoNodeLabel(node: NodeRecord): string | undefined {
  const fp = node.fingerprint;
  if (!fp) return undefined;
  return [fp.hostname, fp.user].filter(Boolean).join(' · ') || undefined;
}

export function displayNodeLabel(node: NodeRecord): string | undefined {
  return node.label?.trim() || autoNodeLabel(node);
}

export function fingerprintHost(node: NodeRecord): string {
  const fp = node.fingerprint;
  if (!fp) return '-';
  return [fp.hostname || '-', [fp.os, fp.arch].filter(Boolean).join('/') || '-', fp.user || '-'].join(' ');
}

/** Availability counts for the dashboard status header. */
export function nodeCounts(
  nodes: NodeRecord[],
  now: number = Date.now(),
): { total: number; ready: number; cooling: number; capped: number; disabled: number } {
  let ready = 0;
  let cooling = 0;
  let capped = 0;
  let disabled = 0;
  for (const node of nodes) {
    if (!node.enabled) {
      disabled++;
    } else if (node.cooldownUntil > now) {
      cooling++;
    } else if (node.usedToday >= node.softCap) {
      capped++;
    } else {
      ready++;
    }
  }
  return { total: nodes.length, ready, cooling, capped, disabled };
}

export function publicNode(node: NodeRecord) {
  const { token: _token, tokens, ...rest } = node;
  const bearers = nodeBearerTokens(node);
  return {
    ...rest,
    display_label: displayNodeLabel(node) ?? null,
    auto_label: autoNodeLabel(node) ?? null,
    has_token: bearers.length > 0,
    token_count: bearers.length,
    tokens: tokens?.map((item: NodeEnrolledToken) => ({
      prefix: item.prefix,
      enrolled_at: item.enrolled_at,
      expires_at: item.expires_at,
    })),
  };
}

export function readNodes(ctx: CliContext): NodeRecord[] {
  const file = ctx.runtime.path.join(ctx.paths.data, STORE_FILE);
  if (ctx.runtime.fs.statKind(file) !== 'file') return [];
  try {
    const parsed = JSON.parse(ctx.runtime.fs.readText(file)) as { nodes?: unknown };
    return Array.isArray(parsed.nodes) ? (parsed.nodes as NodeRecord[]) : [];
  } catch {
    return [];
  }
}

export function writeNodes(ctx: CliContext, nodes: NodeRecord[]): void {
  const file = ctx.runtime.path.join(ctx.paths.data, STORE_FILE);
  ctx.runtime.fs.mkdirp(ctx.paths.data);
  ctx.runtime.fs.writeText(file, `${JSON.stringify({ nodes }, null, 2)}\n`);
  ctx.runtime.fs.chmod(file, 0o600);
}

function checkName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || /[\s/]/.test(trimmed))
    throw new ControlError('node name: letters, digits, dot, dash, or underscore only');
  return trimmed;
}

function checkUrl(url: unknown): string {
  if (typeof url !== 'string' || !url.trim()) throw new ControlError('url is required');
  try {
    const parsed = new URL(url.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') throw new Error();
    return parsed.toString().replace(/\/$/, '');
  } catch {
    throw new ControlError('url must be an http:// or https:// address');
  }
}

function checkCap(value: unknown): number {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isInteger(n) || n <= 0)
    throw new ControlError('cap must be a whole number above 0');
  return n;
}

function find(nodes: NodeRecord[], name: string): NodeRecord {
  const found = nodes.find((node) => node.name === name);
  if (!found) throw new ControlError(`node '${name}' not found`);
  return found;
}

function nodeInfoHeaders(token?: string): Record<string, string> | undefined {
  return token ? { authorization: `Bearer ${token}` } : undefined;
}

function hostIdFromInfo(record: Record<string, unknown>): string | undefined {
  return typeof record.host_id === 'string' && record.host_id ? record.host_id : undefined;
}

/** Best-effort host_id fingerprint; failures are ignored on add. */
async function probeHostId(
  ctx: CliContext,
  url: string,
  token?: string,
): Promise<{ host_id?: string; fingerprint?: NodeFingerprint }> {
  try {
    const res = await ctx.runtime.network.fetch(new URL('/api/node-info', url), {
      headers: nodeInfoHeaders(token),
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return {};
    const fp = await res.json().catch(() => null);
    if (!fp || typeof fp !== 'object') return {};
    const record = fp as Record<string, unknown>;
    return {
      host_id: hostIdFromInfo(record),
      fingerprint: parseNodeFingerprint(record) ?? undefined,
    };
  } catch {
    return {};
  }
}

export interface AddNodeInput {
  name: string;
  url: string;
  token?: string;
  label?: string;
  cap?: number;
}

/** Adds one node; checks name, host_id clash, cap, and URL before writing. */
export async function addNode(ctx: CliContext, input: AddNodeInput, actor: 'cli' | 'dashboard'): Promise<NodeRecord> {
  const name = checkName(input.name);
  const url = checkUrl(input.url);
  const cap = input.cap === undefined ? 150 : checkCap(input.cap);
  const nodes = readNodes(ctx);
  if (nodes.some((node) => node.name === name)) throw new ControlError(`node '${name}' already exists`);
  const { host_id, fingerprint } = await probeHostId(ctx, url, input.token);
  if (host_id) {
    const clash = nodes.find((node) => node.host_id === host_id);
    if (clash) throw new ControlError(`node already exists as '${clash.name}' (host_id ${host_id})`);
  }
  const node: NodeRecord = {
    name,
    url,
    host_id,
    fingerprint,
    label: typeof input.label === 'string' && input.label.trim() ? input.label.trim() : undefined,
    enabled: true,
    softCap: cap,
    usedToday: 0,
    cooldownUntil: 0,
  };
  if (typeof input.token === 'string' && input.token) {
    addEnrolledToken(node, {
      token: input.token,
      prefix: input.token.slice(0, 12),
      enrolled_at: new Date().toISOString(),
    });
  }
  nodes.push(node);
  writeNodes(ctx, nodes);
  return node;
}

/**
 * Accepts a worker enrollment payload. A matching `host_id` (or an existing
 * node with the same name and no conflicting host_id) merges a new token into
 * that node; otherwise a node is created with `input.name` if given.
 */
export function enrollNode(
  ctx: CliContext,
  enrollment: NodeEnrollment,
  options: { name?: string; cap?: number } = {},
): { node: NodeRecord; created: boolean; updated: boolean; token_count: number } {
  const url = checkUrl(enrollment.url);
  if (!enrollment.token) throw new ControlError('enrollment needs a token');
  const cap = options.cap === undefined ? 150 : checkCap(options.cap);
  const nodes = readNodes(ctx);
  const entry: NodeEnrolledToken = {
    token: enrollment.token,
    prefix: enrollment.token.slice(0, 12),
    enrolled_at: new Date().toISOString(),
    expires_at: enrollment.expires_at,
  };
  const byHost = enrollment.host_id ? nodes.find((node) => node.host_id === enrollment.host_id) : undefined;
  const target = byHost;
  if (target) {
    target.url = url;
    if (enrollment.label) target.label = enrollment.label;
    target.softCap = cap;
    addEnrolledToken(target, entry);
    writeNodes(ctx, nodes);
    return { node: target, created: false, updated: true, token_count: nodeBearerTokens(target).length };
  }
  const name = checkName(options.name?.trim() || '');
  const existing = nodes.find((node) => node.name === name);
  if (existing) {
    if (existing.host_id && enrollment.host_id && existing.host_id !== enrollment.host_id) {
      throw new ControlError(`node '${name}' already exists (different host_id); pick another name`);
    }
    existing.url = url;
    if (enrollment.host_id) existing.host_id = enrollment.host_id;
    if (enrollment.label) existing.label = enrollment.label;
    existing.softCap = cap;
    addEnrolledToken(existing, entry);
    writeNodes(ctx, nodes);
    return { node: existing, created: false, updated: true, token_count: nodeBearerTokens(existing).length };
  }
  const created: NodeRecord = {
    name,
    url,
    host_id: enrollment.host_id,
    label: enrollment.label,
    enabled: true,
    softCap: cap,
    usedToday: 0,
    cooldownUntil: 0,
  };
  addEnrolledToken(created, entry);
  nodes.push(created);
  writeNodes(ctx, nodes);
  return { node: created, created: true, updated: false, token_count: 1 };
}

/** Updates one node in place. `token: null` clears stored bearer tokens. */
export function updateNode(ctx: CliContext, name: string, patch: NodePatch, actor: 'cli' | 'dashboard'): NodeRecord {
  if (!Object.keys(patch).length) throw new ControlError('nothing to update');
  const nodes = readNodes(ctx);
  const node = find(nodes, name);
  if (patch.url !== undefined) node.url = checkUrl(patch.url);
  if (patch.label !== undefined)
    node.label = patch.label === null || !patch.label.trim() ? undefined : patch.label.trim();
  if (patch.cap !== undefined) {
    if (patch.cap === null) throw new ControlError('cap must be a whole number above 0');
    node.softCap = checkCap(patch.cap);
  }
  if (patch.enabled !== undefined) {
    if (typeof patch.enabled !== 'boolean') throw new ControlError('enabled must be true or false');
    node.enabled = patch.enabled;
  }
  if (patch.token !== undefined) {
    if (patch.token === null) {
      Reflect.deleteProperty(node, 'token');
      Reflect.deleteProperty(node, 'tokens');
    } else if (typeof patch.token === 'string' && patch.token) {
      addEnrolledToken(node, {
        token: patch.token,
        prefix: patch.token.slice(0, 12),
        enrolled_at: new Date().toISOString(),
      });
    }
  }
  writeNodes(ctx, nodes);
  return node;
}

export function removeNode(ctx: CliContext, name: string, actor: 'cli' | 'dashboard'): { remaining: number } {
  const nodes = readNodes(ctx);
  find(nodes, name);
  const next = nodes.filter((node) => node.name !== name);
  writeNodes(ctx, next);
  return { remaining: next.length };
}

export function setNodeEnabled(
  ctx: CliContext,
  name: string,
  enabled: boolean,
  actor: 'cli' | 'dashboard',
): NodeRecord {
  return updateNode(ctx, name, { enabled }, actor);
}

/** Clears soft-cap usage and cooldown, on one node or all. */
export function resetNodes(ctx: CliContext, name?: string, actor: 'cli' | 'dashboard' = 'cli'): { reset: number } {
  const nodes = readNodes(ctx);
  const targets = name ? [find(nodes, name)] : nodes;
  if (!name && !nodes.length) throw new ControlError('no nodes registered');
  for (const node of targets) {
    node.usedToday = 0;
    node.cooldownUntil = 0;
    node.lastError = undefined;
  }
  writeNodes(ctx, nodes);
  return { reset: targets.length };
}

/** Pre-save connection test: health, identity, and advertised providers/models. */
export async function testNodeConnection(ctx: CliContext, input: { url: string; token?: string }) {
  const url = checkUrl(input.url);
  const token = typeof input.token === 'string' && input.token.trim() ? input.token.trim() : undefined;
  let healthOk = false;
  let detail = 'unreachable';
  try {
    const res = await ctx.runtime.network.fetch(new URL('/health', url), { signal: AbortSignal.timeout(5000) });
    healthOk = res.ok;
    detail = `HTTP ${res.status}`;
  } catch (e) {
    detail = String((e as Error).message);
  }
  const { host_id, fingerprint } = healthOk ? await probeHostId(ctx, url, token) : {};
  let models: Awaited<ReturnType<typeof probeAdvertisedModels>> = { ok: false, error: 'no token', models: [] };
  if (healthOk) models = await probeAdvertisedModels(ctx, url, token ? [token] : []);
  return {
    url,
    ok: healthOk,
    detail,
    host_id: host_id ?? null,
    fingerprint: fingerprint ?? null,
    auto_label: fingerprint ? `${fingerprint.hostname}${fingerprint.user ? ` · ${fingerprint.user}` : ''}` : null,
    models_ok: models.ok,
    error: models.ok ? null : (models.error ?? null),
    model_count: models.models.length,
    providers: groupNodeModels(models.models),
    models: models.models,
  };
}

/** Providers and models a node advertises to the primary (shared by CLI/dashboard/mesh). */
export async function nodeCapabilities(ctx: CliContext, name: string, refresh = false) {
  const nodes = readNodes(ctx);
  const node = find(nodes, name);
  const probed = await probeNodeModels(ctx, node, refresh);
  return {
    name: node.name,
    ok: probed.ok,
    error: probed.error ?? null,
    at: probed.at,
    stale: probed.stale,
    model_count: probed.models.length,
    providers: groupNodeModels(probed.models),
    models: probed.models,
  };
}

/** Health probe for one node, persisted to nodes.json. */
export async function probeNodeHealth(ctx: CliContext, name: string): Promise<NodeProbeResult> {
  const nodes = readNodes(ctx);
  const node = find(nodes, name);
  const result = await probeOne(ctx, node, nodes);
  writeNodes(ctx, nodes);
  return result;
}

/** Health probe for all nodes, persisted once. */
export async function probeAllNodes(ctx: CliContext): Promise<NodeProbeResult[]> {
  const nodes = readNodes(ctx);
  if (!nodes.length) throw new ControlError('no nodes registered');
  const results: NodeProbeResult[] = [];
  for (const node of nodes) results.push(await probeOne(ctx, node, nodes));
  writeNodes(ctx, nodes);
  return results;
}

async function probeOne(ctx: CliContext, node: NodeRecord, nodes: NodeRecord[]): Promise<NodeProbeResult> {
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
          headers: nodeInfoHeaders(nodeBearerTokens(node)[0]),
          signal: AbortSignal.timeout(5000),
        });
        if (infoRes.ok) {
          const body = await infoRes.json().catch(() => null);
          const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : null;
          const parsed = parseNodeFingerprint(record);
          const hostId = parsed?.host_id ?? (record ? hostIdFromInfo(record) : undefined);
          if (parsed) node.fingerprint = parsed;
          if (hostId) {
            node.host_id = hostId;
            for (const other of nodes) {
              if (other !== node && other.host_id === hostId) other.host_id = undefined;
            }
          }
        }
      } catch {
        /* fingerprint is best-effort; health already succeeded */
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
  return {
    name: node.name,
    reachable: Boolean(node.lastProbe.ok),
    detail: node.lastProbe.detail,
    latency_ms: Math.max(0, ctx.runtime.system.now() - node.lastProbe.at),
    fingerprint: node.fingerprint,
    host: fingerprintHost(node),
  };
}
