# Unified single-port server

## One port + feedback

- One port: dashboard at `/`, `/api/*` admin routes, and the full data plane
  (`/openai/v1`, `/v1`, `/anthropic/v1`, `/google|gemini/v1beta`, and
  `/<upstream>/<format>/*` path-forced upstreams). `pair start` and
  `ocproxy start` run the same service; tailnet mode binds `0.0.0.0` so both
  printed URLs work.
- QR renderer is full-block (no half-block seams) and prints only when a
  remote surface exists.
- Feedback: unknown flags get a typo suggestion (`--expired → --expires`);
  `token add|update` warn when a referenced upstream is missing or disabled;
  `/models` answers 403 with the enable command when every upstream for the
  client is disabled and lists `disabled_upstreams` on partial disables; the
  `models` command shows an `enabled` column; disabled upstreams are skipped
  there with a hint.

## Dispatch

- `ocproxy start` (and `pair start`) run ONE server on the configured port:
  dashboard SPA at `/`, admin API at `/api/*`, and the provider data plane at
  `/openai/v1/*`, `/v1/*`, `/anthropic/v1/*`, `/google|gemini/v1beta/*`, plus
  `/<upstream>/<format>/*` to force an upstream by path. `apps/cli/src/server.ts`
  dispatches between the dashboard handler (`createDashboardHandler`) and the
  proxy handler; the dashboard reloads config per request so token changes
  apply without a restart. The gateway pool later moved in-process (see
  [`nodes-gateway-merge.md`](./nodes-gateway-merge.md)).
