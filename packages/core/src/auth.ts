import type { Config } from './config';
import type { RuntimeAdapters } from './runtime/contracts';
import { type TokenRecord, mintToken, verifyToken } from './tokens';

export function hasAdminToken(config: Config): boolean {
  return Boolean(config.ui?.token_hash || config.ui?.token);
}

export function mintAdminToken(runtime: RuntimeAdapters): { token: string } & TokenRecord {
  return mintToken(runtime.crypto);
}

export function verifyAdminToken(runtime: RuntimeAdapters, config: Config, presented: string): boolean {
  const ui = config.ui;
  if (!ui) return false;
  if (ui.token_expires_at) {
    const expires = Date.parse(ui.token_expires_at);
    if (!Number.isFinite(expires) || runtime.system.now() >= expires) return false;
  }
  return verifyToken(runtime.crypto, presented, ui);
}
