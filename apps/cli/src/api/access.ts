import type { AccessCapability, Config } from '@ocproxy/core';
import { remoteSurface } from './surface';

/**
 * Access tier boundary: loopback has full power; a non-local surface gets
 * `view` by default and every write capability only when explicitly allowed
 * under `ui.access.<surface>.<capability>`.
 */
export function surfaceCapability(req: Request, config: Config, capability: AccessCapability): boolean {
  const surface = remoteSurface(req);
  if (!surface) return true;
  const granted = config.ui?.access?.[surface];
  if (!granted) return capability === 'view';
  if (capability === 'view') return granted.view !== false;
  return granted[capability] === true;
}

export function capabilityDeniedResponse(capability: AccessCapability, req?: Request): Response {
  const surface = req ? remoteSurface(req) : undefined;
  return new Response(
    JSON.stringify({
      error: 'this action is not allowed on this surface',
      code: 'capability_denied',
      capability,
      ...(surface ? { surface } : {}),
    }),
    { status: 403, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } },
  );
}

export function requireCapability(req: Request, config: Config, capability: AccessCapability): Response | null {
  return surfaceCapability(req, config, capability) ? null : capabilityDeniedResponse(capability, req);
}
