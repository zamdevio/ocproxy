# Shipped

Receipts for completed phases. Add one per phase.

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
  binaries, with `--fix` to create missing dirs.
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
