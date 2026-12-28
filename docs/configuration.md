# Configuration

Config lives in the platform config directory:

| Platform | Config directory |
|----------|------------------|
| Linux | `~/.config/ocproxy` or `$XDG_CONFIG_HOME/ocproxy` |
| macOS | `~/Library/Application Support/ocproxy` |
| Windows | `%APPDATA%\\ocproxy` |

`OCPROXY_HOME` puts every directory under one root. `--config` selects a
specific file.

`config.json` is written with owner-only permissions. On macOS and Linux the
CLI refuses to read `config.json` or `secrets.json` when group or other users
can read them, and prints the `chmod 600` fix. Secrets such as upstream API
keys live in `secrets.json` beside the config.

Useful keys:

- `port`, `host` — listen address. Default `127.0.0.1:7410`. `--port` and `--host` override the saved values for one start. A busy port fails instead of moving to the next one. `--yes` stops an ocproxy process that already holds the port.
- `ui.expose_tailscale`, `ui.expose_cloudflared` — set `false` to block the dashboard and its API on that remote surface. Both stay available by default. The data plane stays up.
- `cors_origins` — browser origins. Empty allows any origin. Set an explicit list when a tunnel or non-loopback bind is in use. `ocproxy cors` edits this list.
- `ui.expose` — set `false` to hide the dashboard on public tunnel hosts. Pairing from a phone needs the dashboard, so the default keeps it available behind the login and pairing checks.
- `ui.session_ttl_ms` — dashboard session sliding lifetime. Default 12 hours.
- `ui.session_ttl_remote_ms` — sliding lifetime for sessions created through a tunnel, the tailnet, or another machine. Defaults to `ui.session_ttl_ms`.
- `ui.session_max_age_ms` — absolute session cap. Default 8 × the sliding lifetime.
- `ui.revoke_on_unexpose` — `true` makes `tunnel stop` and `tailscale off` end that surface's sessions. Default `false`.
- `tools_mode`, `clients.<name>.tools_mode` — how free-lane requests combine the OpenCode tool roster with the caller's tools: `merge` (default), `template`, or `client`. A client value overrides the global one.
- `ui.session_max` — maximum active dashboard sessions, from 1 to 50. The default is 5. A new session over the limit revokes the oldest idle sessions.
- `upstreams.<name>.headers` — custom headers sent with that upstream's requests and model fetches. Secret-looking values are redacted in output.
- `clients`, `upstreams`, `rules`, `context` — tokens, providers, policies, and context budgets.

```bash
ocproxy config list
ocproxy config get port
ocproxy config set cors_origins '["https://app.example"]'
ocproxy cors add https://app.example
ocproxy config validate
ocproxy config export
ocproxy config export --save-to ./ocproxy-config.json
```

`config export` always omits secrets (same as the Settings export on the
dashboard). Use `ocproxy backup export` when you need secrets, nodes, or
state; see [Backup and restore](./guides/backup.md).
