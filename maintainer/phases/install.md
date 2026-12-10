# Phase: install and distribution

- `npm i -g @zamdevio/ocproxy` or `npx @zamdevio/ocproxy` (see publish).
- Release archives per platform (`ocproxy-<os>-<arch>.tar.gz`, windows
  `.zip`) with checksums: the compiled binary plus the `web/` dashboard assets
  it serves from beside itself. Extract both together.
- `scripts/install.sh` is the only shell file: downloads the right binary,
  verifies the checksum, installs to `~/.local/bin`.
- `ocproxy doctor` checks Bun/Node, cloudflared, tailscale, ports, file
  permissions, config validity, and clock skew; each failure prints the fix.
- `ocproxy service start|stop|restart|status|logs` runs the unified service as
  a detached, cross-platform background process (pid record in the runtime
  dir) — no systemd, no platform-specific unit files. `pair` connects to the
  running service and mints links over its loopback control route instead of
  restarting it.
- `ocproxy upgrade` checks the latest release and prints or applies the update.
- Data lives in XDG dirs: config `~/.config/ocproxy`, state `~/.local/share/ocproxy`;
  `--data-dir` and `OCPROXY_HOME` override.
- Config has `schema_version`; `ocproxy config migrate` upgrades older files
  with a backup.
