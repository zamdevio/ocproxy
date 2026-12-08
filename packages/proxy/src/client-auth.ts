import { type ClientConfig, type Config, type RuntimeAdapters, isExpired, verifyToken } from '@ocproxy/core';

export function findClient(
  config: Config,
  token: string,
  runtime: RuntimeAdapters,
): (ClientConfig & { name: string }) | null {
  for (const [name, client] of Object.entries(config.clients)) {
    if (!verifyToken(runtime.crypto, token, client)) continue;
    if (isExpired(runtime.system.now(), client.expires_at)) return null;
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
