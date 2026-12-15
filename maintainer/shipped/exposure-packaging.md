# Exposure, service, and npm packaging

- `tailscale status|ip|serve|reset|on|off` and `expose use local|tailscale|cloudflared`.
- `cloudflare check|version|install` and `tunnel status|get|use|set|clear|login|list|check|create|dns|route|start|stop|url`,
  with quick tunnels, named-tunnel ingress YAML, and a supervised cloudflared service.
- `service install|uninstall|status` writes a systemd user unit and enables it
  (later superseded by cross-platform `service enable|disable` — see
  [`service-model.md`](./service-model.md)).
- npm packaging: `@zamdevio/ocproxy`, `bin` → `dist/cli.js`, `files` limited to
  `dist`, `LICENSE`, `README.md`, `engines.bun`, prepack build. `npm pack --dry-run`
  yields 6 files including `dist/web`; shebang is `#!/usr/bin/env bun`.
