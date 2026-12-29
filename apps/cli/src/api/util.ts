import { ControlError } from '../control';

/** Small helpers shared by the per-area dashboard API modules. */

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

export async function readBody(req: Request): Promise<Record<string, unknown>> {
  const parsed = await req.json().catch(() => ({}));
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

/** A blank field or null clears a limit; anything else must be a number. */
export function nullableNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
}

/** Runs a control call; `ControlError` becomes 404 ("… not found") or 400. */
export async function control(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    if (!(e instanceof ControlError)) throw e;
    return json(e.message.endsWith('not found') ? 404 : 400, { error: e.message });
  }
}
