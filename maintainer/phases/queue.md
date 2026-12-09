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

### S1 · opencode-free impersonator (critical, first)

- **Symptom:** the OpenCode CLI on this same machine streams `big-pickle`
  fine, but the same model through ocproxy gets OpenCode's
  `FreeUsageLimitError` 429. So the impersonation is off, not the account.
- **Meaning:** OpenCode's limit is keyed on something our request gets wrong —
  most likely the anonymous credential (we send none/stale), the session id
  (we mint a fresh one per request; the CLI keeps one), or a fingerprint
  detail (user-agent, client/org/project headers, harness prompt, tool
  roster, stream flag).
- **Plan (measure, then fix):**
  1. Record a real working CLI request (sniff locally or via OpenCode debug
     logs): exact URL, headers, body.
  2. Record our proxy's outgoing request the same way.
  3. Diff header-by-header and body-by-body; fix the adapter to match.
  4. Redefine `capture` as *import the local OpenCode CLI identity* (read its
     own files) instead of requiring a live capture session — this removes the
     parked blocker.
- **Done when:** a chat completion via ocproxy with `big-pickle` streams 200
  like the CLI, twice in a row (so it is not luck), and `capture` works
  offline.

### S2 · QR rendering parity (small)

- Our code scans (phone verified over tailscale) but looks heavy: two
  characters per module plus a 4-module quiet zone ≈ double opencode's width.
- Match opencode's style and sizing: one character per module, compact quiet
  zone (~2 modules), same intro/copy structure: links first, one-line
  explanation, QR last, then helpful hints (SSH forward line, the
  `service set hostname 0.0.0.0`-style tip once S3 lands).
- Keep: explicit black-on-white colours, remote-only QR rule.
- Done when: side-by-side density matches opencode, phone still scans, tests
  updated.

### S3 · Service command surface (PROPOSAL — needs owner's call)

- **Proposal:** remove top-level `start|stop|restart|status` and move them
  under `ocproxy service`:
  - `service start|stop|restart|status|logs [--port --host --fg]` → the
    unified server (dashboard + data plane, one port);
  - `service install|uninstall` → the systemd user unit (unchanged name);
  - `pair` stays the dashboard-facing entry into the same service (links +
    QR); `gateway` stays its own group.
- Same commit must update: help, completions, `doctor`, `/api/service`,
  service docs, README, `logs` naming.
- **Decision needed:** yes/no, and whether `service logs` replaces
  `logs proxy`. No work until approved.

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

S1: record a real OpenCode CLI request and our proxy's request, diff them, fix
the impersonator. S2 (QR parity) right after; S3 waits for the owner's call.
