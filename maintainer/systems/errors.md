# Error taxonomy

One shape everywhere: JSON bodies are `{ "error": "<message>", ...details }`.
Details never carry secrets; credentials appear as prefixes only.

## HTTP statuses (proxy, gateway, dashboard)

| Status | Meaning | Typical causes |
|--------|---------|----------------|
| 200/204 | OK | |
| 302 | Redirect | login, pairing link consumed (`/`), logout |
| 400 | Bad request | malformed JSON body, missing `messages`/`model`, unknown subcommand args |
| 401 | Unauthenticated | missing/expired/revoked client token; no dashboard session |
| 403 | Forbidden | upstream disabled, rule denied, CSRF mismatch, metadata/unsupported upstream URL, remote pairing-mint attempt |
| 404 | Not found | unknown route, unknown model/resource |
| 405 | Method not allowed | wrong verb on a known route |
| 408/504 | Timeout | upstream idle/total timeout (`UPSTREAM_TIMEOUT_MS`, default 15 min) |
| 409 | Conflict | duplicate client/upstream name |
| 413 | Body too large | client `max_body_bytes` cap (default 32 MiB) |
| 429 | Rate limited | client/rule/upstream rpm, concurrency cap, upstream 429 |
| 431 | Headers too large | >100 headers or >32 KiB of header bytes |
| 500 | Internal | invalid configuration on disk, unexpected handler error |
| 502 | Bad gateway | upstream unreachable, all egresses failed |
| 503 | Unavailable | dashboard not configured yet (no admin token, no pairing), gateway has no nodes |
| 508 | Loop detected | upstream or `x-ocproxy-hop` chain points back at this proxy |

## CLI JSON errors

Under `--json`, a CLI failure writes the core envelope to stderr:
`ok` is false, `kind` is `error`, `data` is null, and `issues` holds the
code, message, and hint when one exists. Runtime failures exit 1. Usage
failures exit 2. Human mode prints `[ocproxy] [error]` and the message.

## Config errors (CLI, not HTTP)

- `Invalid config: ... not valid JSON` — the file does not parse; the running
  service keeps the last good config (`_reload_error` on `/api/config`).
- `Invalid config: <zod message>` — schema violation; same last-good rule.
- `config schema_version N is newer than this CLI supports (M); upgrade ocproxy`
  — refuse rather than silently drop fields.
- `config is locked by pid N` — another process holds the write lock.

## Upstream error bodies

Upstream failures are forwarded verbatim (status + content-type) so clients
see the provider's own error shape (e.g. OpenCode's `FreeUsageLimitError`).
The proxy adds `x-ocproxy-hop` only on outbound requests, never to the client.
