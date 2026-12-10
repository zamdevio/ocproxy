# Queue

Ordered slices. An agent takes the first unchecked slice, finishes it end to
end (checks, commit, push), ticks it, and continues. Group headers are not
gates; order is.

## Current focus · Stabilization

Shipped so far: ephemeral pairing, pair surface, built-in upstream registry +
accessor, secrets split, token model (scopes, grace rotation, audit), unified
single-port server. The items below map the known issues so nothing stays
half-built. Planning agreed with the owner: work in this order, no new features
until the base is stable.

### S1 · opencode-free impersonator (critical, first) — **shipped 2026-12-09**

- **Symptom:** the OpenCode CLI on this same machine streams `big-pickle`
  fine, but the same model through ocproxy gets OpenCode's
  `FreeUsageLimitError` 429. So the impersonation is off, not the account.
- **What the measurement found (both requests sniffed locally):**
  headers were almost right (after `capture` + the sticky session +
  `x-session-id`/`x-session-affinity` and the `/zen/v1` base URL fixes), but
  the *body* was not agent-shaped. Prompt-only, tools-only, and bare bodies
  all 429; the full CLI shape (harness prompt + tool roster + forced
  streaming) gets 200. The gate scores the body, not just the headers.
- **Fix:** `capture` imports the local CLI identity offline (SQLite read);
  the free lane injects the captured harness prompt, merges the CLI tool
  roster (`tools_mode`), forces streaming upstream and aggregates for
  stream:false callers, reuses a valid client `ses_` hint or rotates per
  caller.
- [x] Done: a chat completion via ocproxy with `big-pickle` streams 200
  twice in a row, and `capture` works offline.

### S2 · QR rendering parity (small) — **shipped 2026-12-09**

- Rendered like opencode's `renderUnicodeCompact`: half-block glyphs
  (█▀▄), one character per module, two module rows per line, quiet zone
  2 modules — the printed code went from ~double opencode's width to the
  same 41 columns on a realistic tailnet link. Explicit black-on-white
  colours and the remote-only QR rule kept.
- Copy mirrors opencode's structure: one-line explanation, links, QR,
  then helpful hints (SSH forward line; the `service set hostname
  0.0.0.0`-style tip stays out until S3 lands).
- Done: side-by-side density matches opencode, phone scans (same matrix,
  same scanner), tests updated.

### S3 · Service command surface — **shipped 2026-12-09** (owner: yes, plus systemd removal)

- Owner's call: drop systemd entirely (cross-platform CLI), and adopt
  opencode's model — the service starts once; `pair` and the rest connect to
  it and reconnect normally after a restart.
- Top-level `start|stop|restart|status` and `logs` are gone;
  `ocproxy service start|stop|restart|status|logs [--port --host --fg]`
  runs the unified server. `service logs` covers proxy, cloudflared and
  gateway (`--follow --lines --clear`).
- systemd is gone: no `service install|uninstall`, no `deploy/systemd`, no
  platform manager helpers. The detached process + pid record live in the
  runtime dir, same on every platform.
- opencode-style reconnect: `pair`/`pair rotate` never restart the service;
  they mint fresh links over the loopback-only control route
  `POST /api/pair/mint` (peer-guarded, rejects forwarded calls). A restart
  (only when the bind address must change, e.g. tailscale) invalidates links
  as before; the legacy `0600` handoff file is still consumed at boot.
- Same commit updated: help, completions (generated from the tree),
  `doctor`, the dashboard's `/api/service` + services list (`ui` leftovers
  pruned), service docs, README quick start, `docs/endpoints.md`,
  `service logs` naming.
- Done: help documents every subcommand; smoke-tested stop/start/status,
  mint-without-restart (pid survives), single-use link, forwarded-mint 403.

### S4 · Leftover cleanup inventory (fold into every slice)

- `logs ui` / `ServiceName 'ui'` leftovers: the unified service is `proxy`;
  prune or alias old names in `logs`, the dashboard's `/api/service`.
- `service install` unit template: verify it runs the unified server shape.
- `capture`/`selftest`: redefine in S1 or hide until then.
- Docs sweep after surface changes: `systems/logging.md`, `systems/tunnels.md`,
  README quick start, `docs/endpoints.md` (kept current per change).
- P5 help snapshots become the guardrail for command-tree changes.

## P1 · Pairing

- [x] **P1.1 Ephemeral pairing secret**
  - `pair` mints a nonce per run. Only its hash reaches the UI process, through
    a `0600` runtime file; nothing is written to config; the file is removed on
    stop.
  - `?pair=<nonce>` is single-use, 5 min TTL, sets the HttpOnly session cookie,
    then redirects to `/` so the secret leaves the URL and history.
  - Print local, tailnet and tunnel URLs plus a terminal QR code.
  - `pair logout`, `pair rotate`; sessions in memory with idle and absolute
    expiry.
  - Done when: second use fails, restart invalidates links, no secret in
    config or logs.
- [x] **P1.2 Pair command surface**
  - `pair start|status|stop|logout|rotate|token|url`; no `ui` command.
  - `--remote auto|tailscale|cloudflared`; auto prefers tailscale when
    available.
  - Remote URLs carry the same pairing link.
  - Done when: `ocproxy help pair` documents every subcommand.

## P2 · Built-in upstreams

- [x] **P2.1 Registry**
  - Built-ins are defined in code and merged on load; `opencode-free` is always
    present.
  - `upstream remove opencode-free` refuses with a clear message.
  - `upstream disable|enable opencode-free` toggles it; disabled requests get a
    clear 403.
  - Users may override base URL, credential/identity, session and context
    window; defaults are compiled in.
  - Done when: removing fails, disabling blocks, overriding works.
- [x] **P2.2 Accessor layer**
  - One typed accessor for upstreams: normalized base URLs, duplicate
    detection, typed flags, and a cached health result per upstream.
  - Done when: no command hand-edits raw upstream JSON.

## P3 · Tokens and secrets

- [x] **P3.1 Secrets split**
  - `config.json` stays exportable and redacted by construction; secrets live in
    a `0600` secrets file.
- [x] **P3.2 Token model**
  - Scopes, per-token limits, expiry (with explicit `never`), rotation with a
    grace window, and an audit trail without secrets.

## P4 · Config lifecycle

- [x] `schema_version` migrations, `config migrate`, hot reload with a
  last-good fallback.
  - `CONFIG_SCHEMA_VERSION = 2` with a migration list in core
    (`migrations.ts`); `loadConfig` applies them in memory so old files keep
    working, and refuses a config from a newer CLI with a clear message.
  - `config migrate [--dry-run]` backs the file up
    (`config.json.bak.<timestamp>`), writes the upgraded file through the
    store (secrets split preserved), and prints each applied migration.
  - Hot reload: one shared `ConfigLoader` per server (routing + dashboard +
    data plane) re-reads on change and falls back to the last good config on
    a bad edit; `/api/config` reports the error as `_reload_error` while the
    dashboard stays usable. Only a never-valid config fails.
  - v1→v2: the legacy free-lane endpoint (`/inference/openai/v1`) moves to
    `/zen/v1`.

## P5 · Testing

- [x] Integration harness with a fake upstream. Cover streaming, 429, expiry,
  body cap, loop guard, context trimming, egress failover, gateway failover.
  - `packages/proxy/src/integration.test.ts`: a real Bun HTTP fake upstream,
    one test per behaviour (8), all through the actual fetch path.
- [x] Every help command and subcommand has a generated snapshot test.
  - `apps/cli/src/help.test.ts` walks the registry and pins one rendering per
    visible path (113 files under `src/__snapshots__/help`, plus a coverage
    check). Regenerate after intended changes with
    `UPDATE_SNAPSHOTS=1 bun test src/help.test.ts`.

## P6 · Hardening

- [x] One documented error taxonomy.
  - `maintainer/systems/errors.md`: the single `{ error, ...details }` shape,
    every HTTP status the proxy/gateway/dashboard can emit, config errors,
    and the rule that upstream error bodies are forwarded verbatim.
- [x] SSRF and self-URL guards on every upstream path.
  - `packages/proxy/src/guards.ts` `checkUpstreamUrl`: http(s) only, cloud
    metadata endpoints always refused, self-origin refused (loop). Applied
    on the chat path (508 for self, 403 otherwise), the model catalog fetch,
    and gateway node targets. Localhost stays allowed (self-hosted upstreams).
- [x] Header smuggling, header-count/size limits, timeouts.
  - >100 headers or >32 KiB of header bytes → 431 before forwarding;
    hop-by-hop headers stripped (existing), content-length/authorization
    rebuilt; `UPSTREAM_TIMEOUT_MS` (default 15 min) aborts a hung upstream →
    504 instead of hanging.
- [x] Log rotation and retention.
  - `packages/core/src/logs.ts`: size-based rotation for `audit.jsonl` and
    `proxy.jsonl` (5 MiB × 3), service logs rotated at start (10 MiB × 2),
    usage day-files pruned to 14 days. No mtime dependency (cross-platform).

## P7 · Web

- [ ] **W2** shell: command palette, toasts, confirm host.
- [ ] **W3** primitives and `/kitchen-sink`.
- [x] **W4** pages: upstreams, policies, expose/tunnel, context, settings, logs
  viewer, playground.
  - [x] context: `/api/context` (GET/POST/DELETE) + a dashboard page
    (strategy, budgets, keep turns/tail, save/reset).
  - [x] policies: `/api/policies` (GET/POST) + `/api/policies/:id` (DELETE) +
    a rules table with an add form (deny/allow/limit, client/model match).
  - [x] playground: send a chat through the data plane from the dashboard
    (client token stays in the page, model picked from the catalog).
  - [x] expose/tunnel: `/api/expose` (GET/POST mode), `/api/tunnel`
    (GET state, POST start/stop of the quick tunnel) + a page; the stale
    top-level `ocproxy start` call in `/api/service` now uses `service`.
- [x] **W5** auth UX: styled login, expiry notice, CSRF client, 401 redirect.
  - Login page restyled to match the dashboard (brand mark, card, focus
    states), errors HTML-escaped; `/login?expired=1` shows the expiry notice.
  - The SPA redirects to the login page on any 401 (get/post/delete share
    one `checkAuth`), and every mutating call already carries the CSRF token
    from `/api/session`.
- [x] **W6** polish: motion, a11y, responsive, error boundaries, lazy routes.
  - Error boundary around the page content (keyed by tab so navigating
    resets it); the kitchen-sink route is lazy-loaded with Suspense;
    dialogs are real `<dialog>` elements with labels; the nav has an
    aria-label and the active tab `aria-current`; the palette lists every
    tab. Motion/responsive/reduced-motion were already in the stylesheet.
- [x] **W7** serving: cache headers, CSP, `dist/web` in the artifact.
  - Hashed `/assets/*` are `immutable` for a year; everything else
    `no-cache`. HTML carries a strict CSP (self-only scripts, no framing)
    plus nosniff / DENY / no-referrer. `npm pack --dry-run` confirms
    `dist/web` ships in the package.

## P8 · CLI polish

- [x] Output style pass on every command (human, `--json`, `--quiet`).
  - Audited: every command prints through `print`/`ok`/`fail` with
    `ctx.opts`; the only direct writes left are foreground server banners,
    help, completions, log streaming, and the output module itself.
- [x] Help snapshots, shell completions, man pages.
  - Help snapshots are P5's generated set; completions were already
    generated from the tree; `ocproxy completions man` renders a roff man
    page from the same tree (verified with `man -l -`).

## P9 · Docs

- [x] `docs/endpoints.md`, README, and phase docs kept in sync.
  - Swept after the surface changes: endpoints (all new admin routes +
    the loopback pairing mint), README quick start, cli/install/expose/
    usage/config phase docs, systems notes, and the shipped receipts.

## P10 · Release

- [x] CI matrix (`ci.yml`: quality on ubuntu, checks on ubuntu + windows).
- [x] Release binaries (`release.yml` compiles 5 targets, packages each with
  the `web/` dashboard assets, checksums, and publishes a GitHub release on a
  `v*` tag). Verified locally: a compiled binary serves the real dashboard
  when `web/` sits beside it; `scripts/smoke-artifact.sh` covers the shipped
  CLI (20 steps).
- [ ] npm publish gate: package is prepared and `npm pack --dry-run` passes;
  publishing needs the owner's npm credentials (parked in focus.md).

## Exact next step

The queue is clear except the npm publish gate, which needs the owner's
credentials (parked). Next: publish when ready, or open a new phase.
