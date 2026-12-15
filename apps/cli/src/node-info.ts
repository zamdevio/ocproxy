import os from 'node:os';
import { hostIdFromFingerprint, type RuntimeAdapters } from '@ocproxy/core';

/** Compact host fingerprint advertised by every service instance. */
export interface NodeFingerprint {
  os: string;
  arch: string;
  hostname: string;
  user: string;
  /** Stable public host id for primary dedupe. */
  host_id: string;
}

export function nodeInfoPayload(runtime: RuntimeAdapters): NodeFingerprint {
  const hostname = os.hostname().split('.')[0] || os.hostname();
  let user = '';
  try {
    user = os.userInfo().username;
  } catch {
    const home = runtime.system.homedir();
    const parts = home.replace(/\\/g, '/').split('/').filter(Boolean);
    user = parts[parts.length - 1] ?? '';
  }
  const base = {
    os: runtime.system.platform,
    arch: os.arch(),
    hostname,
    user,
  };
  return { ...base, host_id: hostIdFromFingerprint(base) };
}

export function parseNodeFingerprint(body: unknown): NodeFingerprint | null {
  if (!body || typeof body !== 'object') return null;
  const raw = body as Record<string, unknown>;
  const osName = typeof raw.os === 'string' ? raw.os : null;
  const arch = typeof raw.arch === 'string' ? raw.arch : null;
  const hostname = typeof raw.hostname === 'string' ? raw.hostname : null;
  const user = typeof raw.user === 'string' ? raw.user : null;
  if (!osName || !arch || !hostname || user === null) return null;
  const base = { os: osName, arch, hostname, user };
  const host_id =
    typeof raw.host_id === 'string' && raw.host_id.trim()
      ? raw.host_id.trim()
      : hostIdFromFingerprint(base);
  return { ...base, host_id };
}
