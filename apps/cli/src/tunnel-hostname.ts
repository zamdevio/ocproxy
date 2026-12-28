import {
  type CertToken,
  type DnsRecord,
  type Zone,
  accountZones,
  certZone,
  dnsRecords,
  inZone,
  readCertToken,
  zoneOf,
} from './cloudflare-api';
import { ControlError } from './control';
import {
  type TunnelConfig,
  certPath,
  hostnameOf,
  normalizeHostname,
  resolveTunnelId,
  saveTunnelConfig,
  tunnelConfig,
} from './tunnel-control';
import type { CliContext } from './types';

/**
 * Named-tunnel hostname: selection, zone validation, and the DNS route.
 * Zone and record checks use the Cloudflare API with the cert.pem token;
 * when that is unavailable they report "not checked" instead of guessing.
 */

export interface ZoneCheck {
  /** null when the Cloudflare API could not be asked. */
  ok: boolean | null;
  zone: string | null;
  detail: string;
}

export type RouteAction = 'create' | 'unchanged' | 'overwrite' | 'blocked' | 'unknown';

export interface RoutePreview {
  hostname: string;
  tunnel: string;
  /** `<id>.cfargotunnel.com`; null when the tunnel id is unknown. */
  target: string | null;
  zone: string | null;
  in_zone: boolean | null;
  /** A, AAAA, and CNAME records at the hostname today. */
  existing: DnsRecord[];
  action: RouteAction;
  detail: string;
}

export interface RouteResult {
  hostname: string;
  tunnel: string;
  overwritten: boolean;
  unchanged: boolean;
  preview: RoutePreview;
}

export interface TunnelSelection {
  config: TunnelConfig;
  previous: TunnelConfig;
  zone: ZoneCheck | null;
}

/** Hosts a quick tunnel serves on; sessions created there match this pattern. */
export const QUICK_TUNNEL_HOSTS = '*.trycloudflare.com';

type Access = { token: CertToken; zone: Zone } | { reason: string };

async function cloudflareAccess(ctx: CliContext): Promise<Access> {
  const file = certPath(ctx);
  const token = readCertToken(ctx, file);
  if (!token) {
    return {
      reason:
        ctx.runtime.fs.statKind(file) === 'file'
          ? 'cert.pem holds no API token; run ocproxy tunnel login'
          : 'not logged in; run ocproxy tunnel login',
    };
  }
  try {
    return { token, zone: await certZone(ctx, token) };
  } catch (e) {
    return { reason: String((e as Error).message) };
  }
}

async function zoneVerdict(
  ctx: CliContext,
  access: { token: CertToken; zone: Zone },
  host: string,
): Promise<ZoneCheck> {
  const zone = access.zone.name;
  if (inZone(host, zone)) return { ok: true, zone, detail: `${host} is in ${zone}` };
  let other: Zone | null = null;
  try {
    other = zoneOf(host, await accountZones(ctx, access.token));
  } catch {
    /* the hint is optional */
  }
  return {
    ok: false,
    zone,
    detail: other
      ? `${host} is in ${other.name}, but the cloudflared login is for ${zone}; run ocproxy tunnel login and pick ${other.name}`
      : `${host} is not in ${zone}, the zone of the cloudflared login (cloudflared would route ${host}.${zone}); use a hostname under ${zone} or log in to its zone`,
  };
}

export async function checkHostnameZone(ctx: CliContext, host: string): Promise<ZoneCheck> {
  const access = await cloudflareAccess(ctx);
  if ('reason' in access) return { ok: null, zone: null, detail: `zone not checked: ${access.reason}` };
  return zoneVerdict(ctx, access, host);
}

function describeRecords(records: DnsRecord[]): string {
  return records.map((record) => `${record.type} ${record.content}${record.proxied ? ' (proxied)' : ''}`).join(', ');
}

/** What `tunnel route` would do, without changing DNS. */
export async function previewTunnelRoute(ctx: CliContext): Promise<RoutePreview> {
  const cfg = tunnelConfig(ctx);
  const host = hostnameOf(cfg.hostname);
  if (!cfg.tunnel || !host) {
    throw new ControlError('set a tunnel and hostname first: ocproxy tunnel use NAME --hostname URL');
  }
  const id = cfg.id ?? (await resolveTunnelId(ctx, cfg.tunnel));
  const target = id ? `${id}.cfargotunnel.com` : null;
  const base = { hostname: host, tunnel: cfg.tunnel, target };
  const access = await cloudflareAccess(ctx);
  if ('reason' in access) {
    return {
      ...base,
      zone: null,
      in_zone: null,
      existing: [],
      action: 'unknown',
      detail: `not checked: ${access.reason}`,
    };
  }
  const zone = await zoneVerdict(ctx, access, host);
  if (!zone.ok)
    return { ...base, zone: zone.zone, in_zone: false, existing: [], action: 'blocked', detail: zone.detail };
  let existing: DnsRecord[];
  try {
    existing = (await dnsRecords(ctx, access.token, access.zone.id, host)).filter((record) =>
      ['A', 'AAAA', 'CNAME'].includes(record.type),
    );
  } catch (e) {
    return {
      ...base,
      zone: zone.zone,
      in_zone: true,
      existing: [],
      action: 'unknown',
      detail: `records not checked: ${String((e as Error).message)}`,
    };
  }
  const inZoneBase = { ...base, zone: zone.zone, in_zone: true, existing };
  if (!existing.length) {
    return { ...inZoneBase, action: 'create', detail: `creates CNAME ${host} → ${target ?? `tunnel ${cfg.tunnel}`}` };
  }
  const only = existing.length === 1 ? existing[0] : undefined;
  if (target && only?.type === 'CNAME' && only.content.toLowerCase() === target) {
    return { ...inZoneBase, action: 'unchanged', detail: `${host} already routes to ${cfg.tunnel}` };
  }
  return { ...inZoneBase, action: 'overwrite', detail: `replaces ${describeRecords(existing)}` };
}

/**
 * `cloudflared tunnel route dns` after a preview. Refuses a hostname outside
 * the login zone, skips a route that is already in place, and replaces an
 * existing record only with `force`.
 */
export async function routeTunnelDns(ctx: CliContext, options: { force?: boolean } = {}): Promise<RouteResult> {
  const preview = await previewTunnelRoute(ctx);
  const force = options.force === true;
  const done = (overwritten: boolean, unchanged: boolean): RouteResult => ({
    hostname: preview.hostname,
    tunnel: preview.tunnel,
    overwritten,
    unchanged,
    preview,
  });
  if (preview.action === 'blocked') throw new ControlError(preview.detail);
  if (preview.action === 'unchanged') return done(false, true);
  if (preview.action === 'overwrite' && !force) {
    throw new ControlError(
      `${preview.hostname} already has ${describeRecords(preview.existing)}; re-run with --force to replace it`,
    );
  }
  const result = await ctx.runtime.process.run(
    'cloudflared',
    ['tunnel', 'route', 'dns', ...(force ? ['--overwrite-dns'] : []), preview.tunnel, preview.hostname],
    { timeoutMs: 20_000 },
  );
  if (result.exitCode !== 0) {
    if (!force && /already exists|A, AAAA, or CNAME/i.test(result.stderr)) {
      throw new ControlError(`${preview.hostname} already has a DNS record; re-run with --force to replace it`);
    }
    throw new ControlError(result.stderr.trim() || 'DNS route failed');
  }
  return done(force && preview.action !== 'create', false);
}

/** Select a named tunnel, resolving its id and refusing a hostname outside the login zone. */
export async function useTunnel(ctx: CliContext, name: string, hostname?: string): Promise<TunnelSelection> {
  const normalized = hostname ? normalizeHostname(hostname) : undefined;
  const host = hostnameOf(normalized);
  const zone = host ? await checkHostnameZone(ctx, host) : null;
  if (zone?.ok === false) throw new ControlError(zone.detail);
  const id = await resolveTunnelId(ctx, name);
  const previous = tunnelConfig(ctx);
  const config = saveTunnelConfig(ctx, {
    tunnel: name,
    // A different tunnel's id must not survive the switch.
    id: id ?? (previous.tunnel === name ? previous.id : undefined),
    ...(normalized ? { hostname: normalized, route: host } : {}),
  });
  return { config, previous, zone };
}

function servedHost(cfg: TunnelConfig): string | null {
  if (!cfg.tunnel) return QUICK_TUNNEL_HOSTS;
  return hostnameOf(cfg.hostname)?.toLowerCase() ?? null;
}

/**
 * Host the previous selection served when the tunnel or hostname changed, so
 * its dashboard sessions can be revoked; null when nothing switched.
 */
export function replacedTunnelHost(previous: TunnelConfig, next: TunnelConfig): string | null {
  if (previous.tunnel === next.tunnel && servedHost(previous) === servedHost(next)) return null;
  return servedHost(previous);
}
