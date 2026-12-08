# Phase: install and distribution

- `npm i -g @zamdevio/ocproxy` or `npx @zamdevio/ocproxy` (see publish).
- Release binaries for `linux-x64` and `linux-arm64` with checksums.
- `scripts/install.sh` is the only shell file: downloads the right binary,
  verifies the checksum, installs to `~/.local/bin`.
- `ocproxy doctor` checks Bun/Node, cloudflared, tailscale, ports, file
  permissions, config validity, and clock skew; each failure prints the fix.
- `ocproxy service install|uninstall|status` writes a systemd user unit
  (`deploy/systemd`), so start-on-boot does not need hand-written units.
- `ocproxy upgrade` checks the latest release and prints or applies the update.
- Data lives in XDG dirs: config `~/.config/ocproxy`, state `~/.local/share/ocproxy`;
  `--data-dir` and `OCPROXY_HOME` override.
- Config has `schema_version`; `ocproxy config migrate` upgrades older files
  with a backup.
