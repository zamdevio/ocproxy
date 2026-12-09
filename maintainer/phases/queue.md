# Queue

Ordered slices. An agent takes the first unchecked slice, finishes it end to
end (checks, commit, push), ticks it, and continues. Group headers are not
gates; order is.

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
- [ ] **P3.2 Token model**
  - Scopes, per-token limits, expiry (with explicit `never`), rotation with a
    grace window, and an audit trail without secrets.

## P4 · Config lifecycle

- [ ] `schema_version` migrations, `config migrate`, hot reload with a
  last-good fallback.

## P5 · Testing

- [ ] Integration harness with a fake upstream. Cover streaming, 429, expiry,
  body cap, loop guard, context trimming, egress failover, gateway failover.
- [ ] Every help command and subcommand has a generated snapshot test.

## P6 · Hardening

- [ ] One documented error taxonomy.
- [ ] SSRF and self-URL guards on every upstream path.
- [ ] Header smuggling, header-count/size limits, timeouts.
- [ ] Log rotation and retention.

## P7 · Web

- [ ] **W2** shell: command palette, toasts, confirm host.
- [ ] **W3** primitives and `/kitchen-sink`.
- [ ] **W4** pages: upstreams, policies, expose/tunnel, context, settings, logs
  viewer, playground.
- [ ] **W5** auth UX: styled login, expiry notice, CSRF client, 401 redirect.
- [ ] **W6** polish: motion, a11y, responsive, error boundaries, lazy routes.
- [ ] **W7** serving: cache headers, CSP, `dist/web` in the artifact.

## P8 · CLI polish

- [ ] Output style pass on every command (human, `--json`, `--quiet`).
- [ ] Help snapshots, shell completions, man pages.

## P9 · Docs

- [ ] `docs/endpoints.md`, README, and phase docs kept in sync.

## P10 · Release

- [ ] CI matrix, release binaries, npm publish gate.

## Exact next step

P3.2: token model — scopes, per-token limits, explicit `never` expiry,
rotation with a grace window, audit trail without secrets.
