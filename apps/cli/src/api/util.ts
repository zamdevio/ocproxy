import { ControlError } from '../control';

/** Small helpers shared by the per-area dashboard API modules. */

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
}

type BodySource = { bodyUsed?: boolean; text(): Promise<string> };

/** Parse a JSON object body. Empty bodies become `{}`. Malformed or already-read bodies throw. */
export async function readBody(req: BodySource): Promise<Record<string, unknown>> {
  if (req.bodyUsed) throw new ControlError('request body already consumed');
  let text: string;
  try {
    text = await req.text();
  } catch {
    throw new ControlError('invalid request body');
  }
  if (!text.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new ControlError('invalid JSON body');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new ControlError('request body must be a JSON object');
  }
  return parsed as Record<string, unknown>;
}

/** A blank field or null clears a limit; anything else must be a number. */
export function nullableNumber(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  return Number(value);
}

/** Maps a `ControlError` to the API response shape; other errors return null. */
export function controlErrorResponse(e: unknown): Response | null {
  if (!(e instanceof ControlError)) return null;
  return json(e.message.endsWith('not found') ? 404 : 400, { error: e.message });
}

/** Runs a control call; `ControlError` becomes 404 (not found) or 400. */
export async function control(work: () => Response | Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (e) {
    const mapped = controlErrorResponse(e);
    if (mapped) return mapped;
    throw e;
  }
}
