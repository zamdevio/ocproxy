# Configuration

Config lives in the platform config directory:

| Platform | Config directory |
|----------|------------------|
| Linux | `~/.config/ocproxy` or `$XDG_CONFIG_HOME/ocproxy` |
| macOS | `~/Library/Application Support/ocproxy` |
| Windows | `%APPDATA%\\ocproxy` |

`OCPROXY_HOME` puts every directory under one root. `--config` selects a
specific file.

`OCPROXY_PORT`, `OCPROXY_HOST`, `OCPROXY_TOOLS_MODE`, `OCPROXY_SESSION_TTL_MS`,
and `OCPROXY_EGRESS` override those keys at runtime. They are not written back
to `config.json`. Generic names such as `PORT` are ignored.

`config.json` is written with owner-only permissions. On macOS and Linux the
CLI refuses to read `config.json` or `secrets.json` when group or other users
can read them, and prints the `chmod 600` fix. Secrets such as provider API
keys live in `secrets.json` beside the config.

`schema_version` is owned by `ocproxy config migrate`. The Config page, `ocproxy config set`, and `ocproxy config import` refuse to change or unset it. If the file was hand-edited to a newer number, the dashboard keeps the last good config and `ocproxy config set schema_version 6` restores the version this CLI supports, but only when the file cannot load for that reason.

Useful keys:

- `port`, `host` — listen address. Default `127.0.0.1:7410`. `--port` and `--host` override the saved values for one start. A busy port fails instead of moving to the next one. The error names another ocproxy and whether it is on Windows or WSL when `/health` identifies it. `--yes` stops an ocproxy process on this OS that already holds the port. A `host` in the Tailscale range (`100.64.0.0/10`) is treated as a dynamic tailnet bind: it follows re-auth IP changes and also listens on loopback for local control.
- `ui.expose_tailscale`, `ui.expose_cloudflared` — set `false` to block the dashboard and its API on that remote surface. Both stay available by default. Turning either one on also opens the `ui.expose` master gate (unless the same settings patch explicitly sets `expose: false`), including through `ocproxy config set ui.expose_tailscale true` / `ui.expose_cloudflared true`. The data plane stays up.
- `cors_origins` — browser origins for the data plane, `/health`, and `/api/node-info`. Empty allows any origin. Dashboard routes do not send CORS headers. Set an explicit list when a tunnel or non-loopback bind is in use. `ocproxy cors` edits this list.
- `ui.expose` — master switch for every remote dashboard surface (tailnet, tunnel, and outside). Set `false` to block the dashboard and its API on all remote surfaces while leaving the local dashboard and the data plane up. Per-surface switches above only work when this is on; turning a surface on enables it automatically. Pairing from a phone needs the dashboard, so the default keeps it available behind the login and pairing checks.
- `ui.session_ttl_ms` — dashboard session sliding lifetime. Default 12 hours.
- `ui.session_ttl_remote_ms` — sliding lifetime for sessions created through a tunnel, the tailnet, or another machine. Defaults to `ui.session_ttl_ms`.
- `ui.session_max_age_ms` — absolute session cap. Default 8 × the sliding lifetime.
- `ui.revoke_on_unexpose` — `true` makes `tunnel stop` and `tailscale off` end that surface's sessions. Default `false`.
- `tools_mode`, `clients.<name>.tools_mode` — how free-lane requests combine the OpenCode tool roster with the caller's tools: `client` (default), `merge`, or `template`. `client` sends only the caller's tools — the safest default because the free-lane roster tools usually do not exist on the caller. A client value overrides the global one.
- `free_lane.harness_prompt` — add the OpenCode harness system prompt to free-lane requests. Default `false`: requests go out as a clean model. `true` restores the harness persona; the free provider's gate may reject clean bodies, so turn it on if free-lane calls start failing.
- `ui.timezone` — IANA zone for dashboard clocks. Unset follows the browser's local zone. `ocproxy settings set --timezone UTC` or `--timezone local`.
- `ui.session_max` — maximum active dashboard sessions, from 1 to 50. The default is 5. A new session over the limit revokes the oldest idle sessions.
- `failover.enabled`, `failover.max_retries` — automatic same-type provider failover on `429`/`5xx`/network error/timeout. Defaults to `true` and `3` (max `20`). Legacy `data/failover.json` is migrated into `config.json` on load. `ocproxy failover show|set` edits these values.
- `ui.metrics` — expose `/metrics` on the daemon port.
- `storage.inspector.enabled` — record inspector traces, bodies, and media. Default `false`. A home that has never set the key does not write new traces. Usage, service logs, and audit stay on. Change it with `ocproxy config set storage.inspector.enabled true` or the Settings switch. Both are local-only.
- `storage.retention.usage`, `storage.retention.logs`, `storage.retention.audit`, `storage.retention.inspector` — how long each store keeps records: `never`, `7d`, `14d`, `30d`, `90d`, or `6mo`. Defaults are usage `30d`, logs `14d`, audit `30d`, inspector `7d`. `never` skips the age prune. Inspector traces still stop at 200. The service applies the windows at start, and writes prune the store they touch.
- `upstreams.<name>.catalog_url` — model catalog URL for that provider only. The old global `catalog_url` is ignored and can be cleared.
- `upstreams.<name>.formats` — declared wire formats. A format that stays declared keeps its probe verdict. Changing `base_url`, `api_key`, or `type` resets verdicts to `untested`. `passed` can only come from a real probe. Converted requests use the target format's path and auth; native paths such as `/v1/messages/count_tokens` are kept.
- `upstreams.<name>.id` — lowercase alphanumeric model-prefix ID auto-derived from the provider name on load (e.g. `My OpenAI` → `myopenai`), unique across providers. Send `id:model` in the model field to target that provider when several expose the same model name. Auto-filled for legacy configs without requiring re-entry.
- `upstreams.<name>.headers` — custom headers sent with that provider's requests and model fetches. Secret-looking values are redacted in output.
- `upstreams.<name>.default_model` — model id used by format probes when `--model` is omitted.
- `upstreams.<name>.session_mode` — `auto` (hint, static override, or derived ID; default for OpenCode Go/Console), `static` (require a configured session or client `x-opencode-session`; 403 otherwise), or `off`.
- `provider presets` — curated provider starting points (`openai`, `anthropic`, `gemini`, `deepseek`, `openrouter`, `venice`, `opencode-console`, `opencode-go`). `ocproxy provider add NAME --preset ID` bakes in the preset's base URL and auth shape; the dashboard Providers page offers the same gallery. Every creation still runs the live format probe — a preset is convenience, never trust. Config schema 7 renamed the `openai-compatible` upstream type to `openai` (existing base URLs preserved; the old spelling keeps working); schema 8 dropped the unused token `protocol` field; schema 9 replaced `requires_session` with `session_mode`.
- `clients`, `upstreams`, `rules`, `context` — API tokens, providers, policies, and context budgets. The config keys keep the historical `upstreams` and `clients` names.

`ocproxy config list` prints a readable nested tree with colored keys and
values (redacted secrets stay `***`); `config get`/`config set` also render
objects as nested trees. `--json` keeps the structured payload and `--quiet`
stays silent.

```bash
ocproxy config list
ocproxy config get port
ocproxy config set cors_origins '["https://app.example"]'
ocproxy cors add https://app.example
ocproxy config validate
ocproxy failover show
ocproxy failover set --enabled false --max-retries 5
ocproxy config export
ocproxy config export --save-to ./ocproxy-config.json
```

`config export` always omits secrets (same as the Settings export on the
dashboard). Use `ocproxy backup export` when you need secrets, nodes, or
state; see [Backup and restore](./guides/backup.md).
