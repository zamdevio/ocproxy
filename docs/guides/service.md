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

## Windows and WSL on the same PC

Windows and WSL can both want port 7410. A busy port fails; ocproxy does not
move to another port. Pick a different port on one side:
`ocproxy config set port 7411`.

On WSL2 NAT, each side has its own stack, so both can bind 7410. Windows
`localhost:7410` still reaches the WSL listener when localhost forwarding is
on, through `wslrelay`. A Windows browser can therefore open the WSL
instance even when a Windows install is also running. On WSL1, or WSL2
mirrored mode, the two sides share ports and the second start fails. The
error names the other ocproxy and the side when `/health` identifies it.
`--yes` only stops an ocproxy on the same OS.

## Updates

```bash
ocproxy upgrade
ocproxy upgrade --apply
```

`upgrade` checks npm for a package install, and GitHub releases for a binary
install. Without `--apply`, one update line is marked `(recommended)`: the
`--apply` line for a release binary, or the matching package-manager line
(pnpm / npm / bun) for a global package install. Package-manager lines pin the
exact version (`@0.x.y`), not `@latest`, so release-age gates and registry lag
do not leave you on an older build. Source checkouts get no recommended
marker. `--apply` updates a global package with that pinned version via pnpm,
bun, or npm (preferring the manager that owns the install), or downloads the
matching archive (with a TTY progress bar), verifies `SHA256SUMS`, and swaps
the install.

If the service was running, apply stops it first and starts it again after the
swap. Those steps print only clean status lines (`stopping service: ok`,
`starting service: ok`) — not the full `service stop` / `service start`
tables. Login hooks are rewritten so they still point at the installed
command. A missing release or package, and a network failure, print the
reason.

Source / workspace checkouts refuse `--apply`. The CLI prints an error, a
one-line `git pull && pnpm install && pnpm cli:build` hint, then the usual
package-manager lines. Rebuild from the repo and restart the service instead
of using apply.

On Windows, a running executable cannot be replaced in place. Apply stages the
new binary, then launches a quiet `.cmd` finish helper through
`cmd /c start "" /b` (so it outlives the Bun-compiled CLI; the trampoline is
awaited with ignored stdio so `start /b` cannot deadlock on inherited pipes),
retries moving the file into place after this process exits (with a short
`.old` backup dance), logs to `upgrade.log` next to the binary, and restarts
the proxy when it was running. `ocproxy version` may still show the previous
build for a moment until that swap finishes — check `upgrade.log` if it
never moves.
