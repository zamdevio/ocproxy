# Phase: auth

Three separate credentials, never interchangeable.

| Credential | Guards | Stored |
|------------|--------|--------|
| Client token | `/v1/*` data plane | SHA-256 hash + short prefix, plaintext shown once |
| Admin token | dashboard + management API | hash, plaintext shown once |
| Node token | node-to-node and router calls | hash |

## Token rules

- 32+ bytes from the OS CSPRNG, base64url, no fixed prefix required.
- Only hashes at rest in `config.json`; the CLI prints the plaintext once on
  `token add` and `token rotate`. `token get` shows the prefix and metadata only.
- Constant-time comparison. Same `401` body for unknown, expired, and disabled
  tokens; the reason goes to the log, not the response.
- `expires_at` always present; `never` is explicit. `token rotate` supports a
  grace window where old and new both work.
- Failed-auth throttling per source IP (backoff), so a tunnel cannot be used to
  brute force tokens.

## Dashboard login

1. `ocproxy ui` prints a one-time login URL with `?token=<one-time>`.
2. The one-time value is valid for 60 s, single use, bound to the first request.
3. Server sets an HttpOnly, SameSite=Strict, Secure-when-HTTPS session cookie
   and redirects to `/`, so the secret leaves the address bar and history.
4. Sessions have an idle and an absolute expiry; `ocproxy ui logout --all`
   revokes every session.
5. Mutating routes require same-origin plus a CSRF header; CORS is closed.
6. The admin API binds to loopback by default and is never served through a
   public tunnel unless `ui.expose: true` is set explicitly.

## Status

Shipped: hashed client tokens with prefix, one-time display, rotation,
expiry enforcement, legacy plaintext migration, hashed admin token,
server-side login form, session cookie, CSRF check, per-peer login backoff,
`?token=` sign-in that is stripped from the URL.

Pending: rotation grace window,
session revocation API, `Secure` cookie behind a verified HTTPS tunnel.

## Node tokens

The gateway must present a node's token to that node, so it cannot be stored
only as a hash. `nodes.json` is written `0600` inside the `0700` data dir
instead, and node tokens never appear in logs.

## Exposure safety

- Non-loopback `host` or any active tunnel refuses to start unless at least one
  client token exists and the data plane requires auth.
- `/health` returns `{"ok":true}` only; `/status` requires the admin token.
- Secrets are redacted in logs, errors, `--json` output, and crash reports.
- `config.json` is `0600` inside a `0700` directory; the CLI refuses to read a
  group/world-readable config and says how to fix it.
