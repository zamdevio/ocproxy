/**
 * The free gate answers `429 FreeUsageLimitError` both for exhausted free
 * quota and for requests it decides are not the OpenCode CLI. Measured
 * (maintainer/shipped/free-lane-gate.md): with client tools merged into the
 * roster, the verdict follows the body, not time or egress, so retrying the
 * same body elsewhere only adds gate-visible traffic. Without client tools it
 * may be real quota, and the egress walk keeps its usual meaning.
 */

export const FREE_GATE_REASON = 'free-gate-tools';

/** Header that carries the reason to clients and to upstream mesh hops. */
export const REASON_HEADER = 'x-ocproxy-reason';

const FREE_LIMIT = /FreeUsageLimitError/;

/** Whether a 429 is the gate's free-limit refusal. Reads a clone; the original body stays intact. */
export async function isFreeLimitRefusal(res: Response): Promise<boolean> {
  if (res.status !== 429) return false;
  try {
    return FREE_LIMIT.test(await res.clone().text());
  } catch {
    return false;
  }
}

/** Gate rejection of the merged tool roster: a free-limit refusal on a request carrying client tools. */
export async function isFreeGateRejection(res: Response, clientToolsMerged: boolean): Promise<boolean> {
  return clientToolsMerged && (await isFreeLimitRefusal(res));
}
