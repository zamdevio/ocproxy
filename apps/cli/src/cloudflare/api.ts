import { ControlError } from '../control';
import type { CliContext } from '../types';

/**
 * Read-only Cloudflare API calls made with the token `cloudflared tunnel login`
 * stores in cert.pem. That token belongs to the zone picked at login. The
 * token never appears in errors or output.
 */

export interface CertToken {
  zoneId: string;
  accountId: string;
  apiToken: string;
}

export interface Zone {
  id: string;
  name: string;
}

export interface DnsRecord {
  type: string;
  name: string;
  content: string;
  proxied: boolean;
}

export class CloudflareApiError extends ControlError {}

const API = 'https://api.cloudflare.com/client/v4';

export function parseCertToken(text: string): CertToken | null {
  const match = text.match(/-----BEGIN ARGO TUNNEL TOKEN-----([\s\S]*?)-----END ARGO TUNNEL TOKEN-----/);
  if (!match?.[1]) return null;
  try {
    const parsed = JSON.parse(atob(match[1].replace(/\s+/g, ''))) as Record<string, unknown>;
    const { zoneID, accountID, apiToken } = parsed;
    if (typeof zoneID !== 'string' || typeof accountID !== 'string' || typeof apiToken !== 'string') return null;
    return { zoneId: zoneID, accountId: accountID, apiToken };
  } catch {
    return null;
  }
}

export function readCertToken(ctx: CliContext, file: string): CertToken | null {
  try {
    return ctx.runtime.fs.statKind(file) === 'file' ? parseCertToken(ctx.runtime.fs.readText(file)) : null;
  } catch {
    return null;
  }
}

async function cfGet<T>(ctx: CliContext, token: CertToken, path: string): Promise<T> {
  let res: Response;
  try {
    res = await ctx.runtime.network.fetch(`${API}${path}`, {
      headers: { authorization: `Bearer ${token.apiToken}` },
      signal: AbortSignal.timeout(10_000),
    });
  } catch (e) {
    throw new CloudflareApiError(`Cloudflare API unreachable: ${String((e as Error).message)}`);
  }
  const body = (await res.json().catch(() => null)) as {
    success?: boolean;
    result?: unknown;
    errors?: Array<{ message?: string }>;
  } | null;
  if (!res.ok || !body?.success) {
    const reason =
      body?.errors
        ?.map((error) => error.message)
        .filter(Boolean)
        .join('; ') || `HTTP ${res.status}`;
    throw new CloudflareApiError(`Cloudflare API: ${reason}`);
  }
  return body.result as T;
}

export async function certZone(ctx: CliContext, token: CertToken): Promise<Zone> {
  const zone = await cfGet<Zone>(ctx, token, `/zones/${token.zoneId}`);
  return { id: zone.id, name: zone.name };
}

export async function accountZones(ctx: CliContext, token: CertToken): Promise<Zone[]> {
  const zones = await cfGet<Zone[]>(ctx, token, '/zones?per_page=50');
  return zones.map((zone) => ({ id: zone.id, name: zone.name }));
}

export async function dnsRecords(
  ctx: CliContext,
  token: CertToken,
  zoneId: string,
  host: string,
): Promise<DnsRecord[]> {
  const records = await cfGet<DnsRecord[]>(ctx, token, `/zones/${zoneId}/dns_records?name=${encodeURIComponent(host)}`);
  return records.map((record) => ({
    type: record.type,
    name: record.name,
    content: record.content,
    proxied: record.proxied === true,
  }));
}

export function inZone(host: string, zone: string): boolean {
  const h = host.toLowerCase();
  const z = zone.toLowerCase();
  return h === z || h.endsWith(`.${z}`);
}

/** Most specific zone containing `host`. */
export function zoneOf(host: string, zones: Zone[]): Zone | null {
  return zones.filter((zone) => inZone(host, zone.name)).sort((a, b) => b.name.length - a.name.length)[0] ?? null;
}
