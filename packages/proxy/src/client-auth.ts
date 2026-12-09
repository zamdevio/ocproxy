import {
  type ClientConfig,
  type Config,
  type RuntimeAdapters,
  isExpired,
  verifyPreviousToken,
  verifyToken,
} from '@ocproxy/core';

export function findClient(
  config: Config,
  token: string,
  runtime: RuntimeAdapters,
): (ClientConfig & { name: string }) | null {
  const now = runtime.system.now();
  for (const [name, client] of Object.entries(config.clients)) {
    if (!verifyToken(runtime.crypto, token, client) && !verifyPreviousToken(runtime.crypto, token, client, now)) {
      continue;
    }
    if (isExpired(now, client.expires_at)) return null;
    return { name, ...client };
  }
  return null;
}

export function bearerClient(
  req: Request,
  config: Config,
  runtime: RuntimeAdapters,
): (ClientConfig & { name: string }) | null {
  const match = (req.headers.get('authorization') ?? '').match(/^Bearer\s+(.+)$/i);
  return match?.[1] ? findClient(config, match[1], runtime) : null;
}
