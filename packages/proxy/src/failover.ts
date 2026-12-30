/**
 * Failover configuration lives in `config.json` (`failover.enabled`,
 * `failover.max_retries`). When a candidate upstream fails (429, 5xx, network
 * error or timeout) the data plane walks the client's remaining same-type
 * upstreams that can speak the chosen target format, until one answers or
 * `max_retries` attempts are spent.
 */

export interface FailoverConfig {
  enabled: boolean;
  max_retries: number;
}

/** Should the request move to the next candidate upstream after this result? */
export function shouldFailOver(status: number, networkError: boolean, config: FailoverConfig): boolean {
  if (!config.enabled) return false;
  if (networkError) return true;
  return status === 429 || status >= 500;
}
