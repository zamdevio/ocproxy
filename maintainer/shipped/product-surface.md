# Current CLI, dashboard, and core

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
