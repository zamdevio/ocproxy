/** Mask secrets for display. Never mutate the input. */
export function redactConfig(value: unknown): unknown {
  const copy = JSON.parse(JSON.stringify(value)) as Record<string, unknown>;
  if (copy.proxy_token) copy.proxy_token = '***';
  const clients = copy.clients as
    | Record<string, { token?: string; token_hash?: string; previous_token_hash?: string }>
    | undefined;
  if (clients) {
    for (const client of Object.values(clients)) {
      if (client.token) client.token = '***';
      if (client.token_hash) client.token_hash = '***';
      if (client.previous_token_hash) client.previous_token_hash = '***';
    }
  }
  const upstreams = copy.upstreams as
    | Record<string, { api_key?: string; session?: string; headers?: Record<string, string> }>
    | undefined;
  if (upstreams) {
    for (const upstream of Object.values(upstreams)) {
      if (upstream.api_key) upstream.api_key = '***';
      if (upstream.session) upstream.session = '***';
      if (upstream.headers) {
        for (const name of Object.keys(upstream.headers)) {
          if (/authorization|api-key|token|secret|cookie/i.test(name)) upstream.headers[name] = '***';
        }
      }
    }
  }
  const ui = copy.ui as { token?: string; token_hash?: string } | undefined;
  if (ui?.token) ui.token = '***';
  if (ui?.token_hash) ui.token_hash = '***';
  const identity = copy.identity as Record<string, unknown> | undefined;
  if (identity?.authorization) identity.authorization = '***';
  return copy;
}
