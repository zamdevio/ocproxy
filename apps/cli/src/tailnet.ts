import type { RuntimeProcessPort } from '@ocproxy/core';
import { tailscaleIp } from '@ocproxy/core';

/** True for a Tailscale address (CGNAT IPv4 100.64/10 or Tailscale IPv6 ULA). */
export function isTailnetAddress(value: string): boolean {
  const ip = value
    .replace(/^\[|\]$/g, '')
    .replace(/^::ffff:/, '')
    .toLowerCase();
  if (ip.startsWith('fd7a:115c:a1e0:')) return true;
  const parts = ip.split('.').map(Number);
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part))) return false;
  return parts[0] === 100 && (parts[1] ?? 0) >= 64 && (parts[1] ?? 0) <= 127;
}

export function isLoopbackHost(value: string): boolean {
  const host = value
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return host === '' || host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function isWildcardHost(value: string): boolean {
  const host = value.trim().toLowerCase();
  return host === '0.0.0.0' || host === '::' || host === '[::]';
}

/**
 * A specific non-loopback, non-wildcard bind needs a companion loopback
 * listener so the local dashboard, CLI control routes, cloudflared, and
 * tailscale serve keep working.
 */
export function needsLoopbackCompanion(value: string): boolean {
  return !isLoopbackHost(value) && !isWildcardHost(value);
}

export function hostAllowsDirectTailnet(value: string | null | undefined, tailnetIp: string | null): boolean {
  if (!value) return false;
  if (isWildcardHost(value)) return true;
  return tailnetIp !== null && value === tailnetIp;
}

export async function currentTailnetIp(proc: RuntimeProcessPort): Promise<string | null> {
  const ip = await tailscaleIp(proc);
  return ip && isTailnetAddress(ip) ? ip : null;
}
