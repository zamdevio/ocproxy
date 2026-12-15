# Service, reboot, and updates

`ocproxy service start` runs one detached background process. The dashboard
and the data plane share that process. A pid record lives in the runtime
directory.

`service status` prints state, pid, host, port, URL, health, uptime, the
configured address, autostart, tailscale, tunnel state, dashboard exposure,
and the log path. `service status --json` returns those fields in `data`.

## Reboot

A reboot or logout stops the process. It does not come back by itself.

```bash
ocproxy service start
```

To start it again at login:

```bash
ocproxy service enable
ocproxy service disable
```

`service enable` writes a login hook for the current platform:

- Linux: a systemd user unit, or an autostart entry when a user systemd
  session is unavailable
- macOS: a LaunchAgent
- Windows: a Startup shortcut

WSL follows the Linux path. If the WSL instance has no user systemd session,
the autostart entry is written, and `service start` remains the reliable way
to bring the proxy back after the VM restarts.

## Updates

```bash
ocproxy upgrade
ocproxy upgrade --apply
```

`upgrade` checks the latest GitHub release. `--apply` downloads the matching
archive, verifies `SHA256SUMS`, replaces a release-binary install, or updates
a global package install. If the service was running, it is stopped before
the replacement and started again afterwards. Login hooks are rewritten so
they still point at the installed command.

A source checkout is updated with git and `pnpm cli:build`, then
`ocproxy service restart`.

On Windows, a running executable cannot be replaced in place. The update is
staged and finished after the upgrade command exits; start the service again
if it was running.
