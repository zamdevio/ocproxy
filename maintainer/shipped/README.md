# Shipped

Receipts for completed work. Add one when a slice lands.

## Docs site and package publish

- The public docs site is `apps/docs`, mirrored from `docs/` and `README.md`.
  `pnpm docs:build` writes `.vitepress/dist`. The site is deployed to
  `https://theocproxy.pages.dev`.
- `@zamdevio/ocproxy` is the published package. A `v*` tag runs
  `.github/workflows/release.yml`, which checks versions, builds GitHub
  archives, and publishes npm through trusted publishing.
- `pnpm versions:up` writes the next version. `pnpm publish:check` builds and
  inspects the tarball. Manual publish is `cd apps/cli && pnpm publish --access public`.

## Current CLI, dashboard, and core

- One service on one port. Default `127.0.0.1:7410`. A busy port fails.
  `--yes` stops only an ocproxy holder.
- Client tokens, upstreams, policies, models, CORS, nodes, gateway, egress,
  context, usage, inspector, and pairing are on the CLI.
- `upstream add|set --header` stores custom headers. `models --refresh`
  recalls upstream catalogs and keeps the last list on failure.
- `cors list|get|set|add|remove|reset` edits browser origins.
- Pair start, rotate, restart, and url accept `--tunnel` and `--serve`.
  Tunnel waits print progress. DNS and health checks stop after 15 seconds.
- Tailscale `serve-start` and `serve-stop` alias serve and reset.
- Completions cover bash, zsh, fish, and PowerShell. Fish describes commands
  and accepts a completion with the right arrow. `completions auto` installs
  them, and `install` is an alias.
- The dashboard has Overview, Inspector, Models, Playground, Clients,
  Upstreams, Cloudflared, Tailscale, Sessions, Settings, and the policy pages.
  Destructive actions ask for confirmation. Offline surfaces show recovery
  steps and keep the session.
- Dashboard sessions are stored by cookie hash, limited by `ui.session_max`,
  and listed with last seen time and request counts.
- Theme cookies are applied before first paint.
- `packages/core` owns the CLI JSON envelope, CORS origin checks, upstream
  headers, and usage series.
- Export checks run with [expgov](https://github.com/zamdevio/expgov).
- CI runs lint, knip, madge, typecheck, tests, build, and a smoke artifact
  check on Ubuntu, macOS, and Windows.

## Runtime ports + CLI skeleton

- `packages/core/src/runtime`: contracts, Bun and Node adapters (fs, path,
  system, network, process, server), factory, guards, subpath exports.
- `packages/proxy`: Fetch-API handler over the runtime bundle; Bun and Node
  server ports; SSE passthrough with release-on-cancel.
- `apps/cli`: command registry with generated help (`help <cmd> <subcmd>`,
  `-h`/`--help` everywhere) and bash/zsh/fish completions; working commands:
  start, version, doctor, config path/validate/list, expose status, tailscale
  status/ip, nodes list/add/rm/enable/disable/probe/wake/status/rotate/set, ui.
- `apps/cli/scripts/build.ts`: prebuilds the dashboard when missing, bundles
  the CLI, copies web assets to `dist/web`.
- Verified: typecheck, lint, knip, madge, test, build, `/health`, 401 without a
  token, upstream passthrough with a token, dashboard served from `dist/web`.

## Paths, config store, services, policy, cross-platform CI

- Cross-platform path set: config/data/state/cache/logs/runtime for Linux XDG,
  macOS Library dirs, and Windows AppData, with `OCPROXY_HOME` and per-dir env
  overrides. Tests cover all three platforms.
- `createConfigStore`: zod-validated, atomic `tmp` + rename, `0600`, pid lock
  with stale-lock recovery. CLI `config path|paths|list|get|set|unset|validate|export`.
- Background services: `start` detaches by default and is idempotent (prints the
  running instance instead of starting another), `-fg/--foreground` attaches,
  `status`, `stop`, `restart`, `logs [--follow]`, `ui start|status|stop`.
  Ports default to 7410 (proxy) and 7411 (dashboard), with the next free port
  chosen automatically.
- `policy client|upstream|rule` edits config through the store; rules are
  enforced in the proxy (deny, rpm, max output tokens).
- `doctor` reports platform, paths, config, services, ports, and optional
  binaries. `doctor check` creates missing directories on first run;
  `doctor install` creates them explicitly when that fails.
- Cross-platform CI matrix (Ubuntu, macOS, Windows) plus multi-target release
  binaries.

## Auth

- Client tokens are stored as SHA-256 hashes with a short prefix; plaintext is
  shown once on `token add`/`rotate`. `token migrate` hashes legacy records.
- Expiry is enforced with the same generic 401 for unknown, expired, or
  disabled tokens.
- Dashboard: hashed admin token, login form, HttpOnly SameSite=Strict session
  cookie, CSRF header/form check, global login backoff, `?token=` convenience
  that redirects the secret out of the URL.
- Verified end to end: no token 401, valid token passes, expired token 401,
  anonymous dashboard 302 to login, bad login 401, good login 302 + cookie,
  CSRF-protected logout.

## Data plane

- Fetch-API handler on the runtime bundle, served by `Bun.serve` or `node:http`.
- Loop guard, self-URL guard, client/upstream rate windows, concurrency caps,
  body cap with streaming read, model allow/deny, ordered rules, alias routing,
  empty-content normalization, streamed passthrough with release on end/cancel.
- JSONL audit log in the logs dir (`proxy.jsonl`) for auth, rate, body,
  upstream, and request records; never logs tokens or message content.
- Graceful SIGTERM/SIGINT shutdown of the server handle.

## Upstream adapters, usage, egress, config import/edit

- `packages/proxy/src/upstreams`: one adapter per type with `buildUrl`,
  `applyAuth`, `modelsUrl`, `modelsHeaders`; shared helpers for protocol prefix
  stripping and `/v1` de-duplication. The handler is adapter-driven now.
- `opencode-free` adapter: identity headers, UA, org/project, minted
  `ses_` ids with the timestamp prefix, b3/traceparent.
- Usage: append-only JSONL per day in the state dir, aggregated by
  `ocproxy usage [--since] [--json]`; the proxy records every upstream request.
- Egress: `ocproxy egress list|add|rm|reset|probe`, and the proxy rotates
  egresses least-recently-used with cooldown on 429 (Bun proxy fetch; Node
  reports the port as unavailable).
- Config: human table for `config list`, `config import FILE [--merge] [--dry-run]`,
  and `config edit` through `$EDITOR` with validation.

## Gateway router

- `packages/proxy/src/node-router.ts`: sticky selection, least-used first,
  soft caps, cooldown with backoff, fallback when everything is cooling.
- `packages/proxy/src/gateway.ts`: authenticates client tokens, forwards to a
  node with its token, retries another node on 429/error, persists daily usage.
- `ocproxy gateway start|status|stop` as a supervised service on port 7412.
- Unit tests for selection; live check: sticky to n1, then failover to n2 when
  n1 is killed.

## Exposure, service, and npm packaging

- `tailscale status|ip|serve|reset|on|off` and `expose use local|tailscale|cloudflared`.
- `cloudflare check|version|install` and `tunnel status|get|use|set|clear|login|list|check|create|dns|route|start|stop|url`,
  with quick tunnels, named-tunnel ingress YAML, and a supervised cloudflared service.
- `service install|uninstall|status` writes a systemd user unit and enables it.
- npm packaging: `@zamdevio/ocproxy`, `bin` → `dist/cli.js`, `files` limited to
  `dist`, `LICENSE`, `README.md`, `engines.bun`, prepack build. `npm pack --dry-run`
  yields 6 files including `dist/web`; shebang is `#!/usr/bin/env bun`.

## Dashboard v1

- Server API: `/api/status`, `/api/config` (redacted), `/api/nodes`,
  `/api/usage`, `/api/logs`, `/api/service` (start/stop/restart proxy or
  gateway, CSRF-protected), plus `/api/session`.
- React app: tabbed dashboard with service cards and controls, paths,
  config viewer, node table, log tail, usage summary, theme toggle, logout.
- First run generates the dashboard token automatically and prints it once.
- Verified: token auto-generation, cookie login, every API route, and proxy
  start/stop through the dashboard.

## Context management + upgrade

- `packages/proxy/src/context.ts`: heuristic token estimator, budget from
  `context.max_tokens` or `upstream.context_window - reserve - margin`, and four
  strategies (passthrough, drop-tool-results, trim-oldest, truncate-middle) with
  a final content-truncation fallback that enforces the budget. Unit-tested.
- Per-client override via `client.context`; audit records the strategy and
  before/after token estimate.
- `ocproxy context show|set|reset`.
- `ocproxy upgrade` checks the latest GitHub release, reports up-to-date or
  update instructions, and handles a repo with no releases yet.
- Central `VERSION` in `packages/core/src/version.ts`.

## Peer-aware throttling + metrics

- Server adapters stamp `x-ocproxy-peer` from the real socket (Bun requestIP,
  Node remoteAddress) and overwrite any client-supplied value.
- Dashboard login backoff is per peer now (5 failures → 30 s), not global.
- `/metrics` (session-protected, `ui.metrics: true`) exposes Prometheus text
  counters from the usage rollups.
- Verified: 5 bad logins → 401, 6th → 429; metrics served a valid exposition.

## Built-in upstream registry (P2.1)

- Built-ins are defined in code (`packages/core/src/config.ts`,
  `BUILTIN_UPSTREAMS`) and merged on load; `opencode-free` is always present.
  It ships disabled — the free lane is opt-in and never a default (`upstream
  default opencode-free` refuses).
- `upstream remove|add opencode-free` refuse with a pointer to disable/set;
  `upstream enable|disable opencode-free` toggle it (any upstream can be
  toggled). Requests to a disabled upstream get a clear 403 with the enable
  hint; disabled upstreams are invisible to model-catalog matching.
- Users override base URL, credential, session and context window with
  `upstream set`; only the user delta is persisted — fields equal to the
  compiled defaults collapse away on write, and the merge restores them on
  load. Verified: remove fails, disabling blocks (403, forced prefix too),
  overriding works.
- Handler regression tests cover the disabled 403 and the enabled pass-through.

## Upstream accessor layer (P2.2)

- `packages/core/src/upstream-accessor.ts` is the one typed door to the
  upstream registry: normalized base URLs (trailing slash stripped, http(s)
  enforced), duplicate name and base-URL detection, typed flags, built-in
  rules (no create-over, no remove, `opencode-free` never a default), and a
  per-upstream health cache (60 s TTL, probe injected by the caller).
- `upstream` CLI and the dashboard API (`/api/upstreams`) both go through it —
  no command hand-edits raw upstream JSON anymore, and the dashboard now
  refuses to create/delete built-ins (409) like the CLI does.
- `upstream test` reports live health and caches the result for 60 s.

## Secrets split (P3.1)

- `packages/core/src/secrets.ts`: `config.json` is redacted by construction —
  every store write moves plaintext secrets (upstream `api_key`/`session`,
  legacy client/admin tokens, `proxy_token`, `identity.authorization`) into a
  `0600` `secrets.json` beside the config, and `loadConfig` overlays them back
  before validation. Verified: new writes land in the secrets file, legacy
  configs migrate on first write, unsetting removes the secret, `config
  export`/`list` stay redacted, and the proxy still sees effective values.

## Token model (P3.2)

- Scopes (`proxy`, `gateway`) on every client credential: the data plane
  requires `proxy`, the gateway requires `gateway`; missing scopes get a clear
  403. `token add|update --scopes`.
- Rotation with a grace window: `token rotate NAME --grace 24` keeps the old
  hash valid until `grace_expires_at` (`--no-grace` kills it immediately);
  `token list` shows the `grace` status. Verification checks the primary hash
  first, then the previous hash inside its window.
- Audit trail without secrets: `<state>/audit.jsonl`, one JSONL line per token
  or upstream mutation (`token.created`, `token.rotated`, `upstream.enabled`,
  …) with credential prefixes only. `token audit [NAME]` reads it back.

## Unified server + feedback pass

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

## Dashboard node CRUD

- `POST /api/nodes` and `DELETE /api/nodes/:name` (CSRF-protected) plus an add
  form and per-row remove in the Nodes tab.
- Verified: add returns the node, list shows it, delete empties the list.

## Dashboard client CRUD

- `POST /api/clients`, `POST /api/clients/:name/rotate`,
  `DELETE /api/clients/:name` (CSRF-protected) and a Clients tab with add,
  copy-once secret, rotate and remove.
- Verified: add returns a token, rotate returns a new one, delete clears it.

## Pairing flow

- `ocproxy pair [--remote auto|tailscale|cloudflared|local]` starts the unified
  server (dashboard + data plane on one port) and prints a fresh single-use
  pairing link (5-minute TTL). `--remote auto` prefers tailscale when it is
  available, else a cloudflared quick tunnel; `local` stays on loopback.
  Tailnet mode binds `0.0.0.0` so the printed local and tailnet URLs both work.
- The terminal QR renders only when a remote surface exists (tailnet or tunnel
  link): a loopback QR cannot be scanned by another device. Full-block
  rendering (`@ocproxy/core` QR encoder, verified against Nayuki's reference
  and jsQR) so phone cameras accept it; `pair url` shows a QR of the current
  remote link too.
- The `ui` command group is merged into `pair`; `pair token|status|stop|logout`
  manage it. `start --expose` is gone.
- P1.1 hardened it into an ephemeral pairing secret: `pair start|rotate` mints a
  single-use nonce (`ocpair_…`, 5-minute TTL); only its hash reaches the
  server through a `0600` runtime file that the server deletes on load.
  `?pair=<nonce>` signs in once, sets the HttpOnly session cookie and redirects
  to `/`; second use redirects to `/login`; a restart invalidates every link.
  Nothing lands in config or logs.
- P1.2 completed the surface: `pair start|status|stop|logout|rotate|token|url`
  (no `ui` command), `--remote auto|tailscale|cloudflared|local` documented in
  help, and `pair url` re-prints the current URLs (local/tailnet/tunnel, no
  secret) with a rotate hint.

## Unified single-port server

- `ocproxy start` (and `pair start`) run ONE server on the configured port:
  dashboard SPA at `/`, admin API at `/api/*`, and the provider data plane at
  `/openai/v1/*`, `/v1/*`, `/anthropic/v1/*`, `/google|gemini/v1beta/*`, plus
  `/<upstream>/<format>/*` to force an upstream by path. `apps/cli/src/server.ts`
  dispatches between the dashboard handler (`createDashboardHandler`) and the
  proxy handler; the dashboard reloads config per request so token changes
  apply without a restart. The gateway keeps its own port.

## Free-lane impersonator (S1, 2026-12-09)

- Measured a real CLI request against ours (both sniffed locally): headers
  were close, but the gate scores the body — nothing agent-shaped means
  `FreeUsageLimitError` 429 even with perfect header parity.
- `ocproxy capture` now imports the local OpenCode CLI identity offline
  (reads `opencode.db` read-only, picks the active oauth credential, records
  authorization/org/project/UA through the secrets-split path). No live
  capture session needed.
- The free lane ports the legacy impostor's body tricks: captured harness
  prompt first (model block re-pointed), CLI tool roster merged
  (`tools_mode`), forced streaming upstream with usage in stream, SSE
  aggregation for stream:false callers, ses_ hint reuse / per-caller
  rotation, template retry on 400/403, `/zen/v1` endpoint, no ocproxy
  headers leaked upstream.
- Verified live: `big-pickle` streams 200 twice in a row through the proxy;
  stream:false returns an aggregated completion with usage.

## Service surface + systemd removal (S3, 2026-12-09)

- Owner decision: systemd is gone (cross-platform CLI) and the service model
  follows opencode — start once, connect/reconnect after that.
- `ocproxy service start|stop|restart|status|logs [--port --host --fg]` is
  the single service surface (dashboard + data plane, one port); top-level
  `start|stop|restart|status` and `logs` are removed.
- `pair` / `pair rotate` mint fresh single-use links over the loopback-only
  `POST /api/pair/mint` control route without restarting the service —
  dashboard sessions survive; restarts only happen when the bind address
  must change (tailscale needs 0.0.0.0).
- Verified live: stop/start/status, mint-without-restart (pid survives),
  single-use link (2nd use → /login), forwarded mint → 403, completions
  regenerated from the command tree.

## Config lifecycle (P4, 2026-12-10)

- `CONFIG_SCHEMA_VERSION = 2` with a migration list in
  `packages/core/src/migrations.ts`; `loadConfig` applies migrations in memory
  (old files keep working) and refuses a config from a newer CLI with a clear
  message. v1→v2 moves the legacy free-lane endpoint to `/zen/v1`.
- `config migrate [--dry-run]`: backs the file up as
  `config.json.bak.<timestamp>`, writes the upgraded file through the store
  (atomic, secrets split), prints each applied migration; idempotent.
- Hot reload with a last-good fallback: one shared `ConfigLoader` per server
  (routing, dashboard, data plane) re-reads on change and keeps serving the
  last valid config when an edit is broken; `/api/config` returns it with
  `_reload_error` so the dashboard stays usable. Verified live: a corrupted
  config keeps the data plane streaming, restore applies without restart.

## Test harness + help snapshots (P5, 2026-12-10)

- `packages/proxy/src/integration.test.ts`: a real Bun HTTP fake upstream on a
  random port, exercising the handler's actual fetch path. Covers streaming,
  429 passthrough, token expiry, body cap, loop guard, context trimming, egress
  failover and gateway node failover (with the pool record persisted).
- `apps/cli/src/help.test.ts`: walks the registry and pins one help rendering
  per visible command path (113 snapshots in `src/__snapshots__/help`) plus a
  coverage check. This is the guardrail for command-tree changes; regenerate
  with `UPDATE_SNAPSHOTS=1 bun test src/help.test.ts`.

## Hardening (P6, 2026-12-10)

- Error taxonomy documented in `maintainer/systems/errors.md`: one
  `{ error, ...details }` shape, every status the proxy/gateway/dashboard can
  emit, config errors, and upstream bodies forwarded verbatim.
- SSRF/self-URL guards on every upstream path (`checkUpstreamUrl`): http(s)
  only, cloud metadata endpoints always refused, self-origin refused (loop);
  applied to chat, model catalog and gateway node targets. Localhost stays
  allowed for self-hosted upstreams.
- Header cap (>100 headers or >32 KiB → 431) before forwarding, and an
  upstream timeout (`UPSTREAM_TIMEOUT_MS`, default 15 min → 504) instead of a
  hung request.
- Log rotation/retention without mtime (cross-platform): size-based rotation
  for audit and proxy JSONL, service logs rotated at start, usage day-files
  pruned to 14 days. New `fileSize` runtime port.

## Nodes / gateway / sessions / SEO / one-port merge (phases 1–5 + on/off)

- **Phase 1 (CLI):** nodes `set` / aliases / TTY polish; local URL examples; docs
  aligned with worker placeholders.
- **Phase 2 (web):** nodes edit + status reasons share the API/CLI model;
  Overview gateway panel is pool attach/detach, not a second daemon story.
- **Phase 3 (sessions):** `sessions list` / `revoke all` / `revoke <id>`;
  `pair logout` = revoke-all; dashboard session limit + last-seen.
- **Phase 4 (SEO):** web `noindex`; docs `llms.txt` / `llms-full.txt`.
- **Phase 5 (merge):** node pool is in-process at **`/gateway`** on the main
  service (7410). Legacy 7412 daemon removed. Control is **`gateway on|off`**
  with `gateway.enabled` (default true); off → `/gateway*` 404. Deprecated
  `start`/`stop`/`restart` map to on/off. Autostart is `service enable` only.
- Durable map: [`../systems/nodes.md`](../systems/nodes.md).
