# Pairing

`ocproxy pair start` starts the service if needed and prints a single-use link that
expires after five minutes. Before pairing, it checks that the dashboard files
are present. If they are missing and a local copy exists, it restores them.
Otherwise it stops and asks for `ocproxy pair assets --install`.
`ocproxy pair assets` prints where those files are.

```bash
ocproxy pair start
ocproxy pair rotate
ocproxy pair url
ocproxy pair logout
```

`pair logout` revokes dashboard sessions and leaves the proxy running.
`pair url` prints the local, tailnet, and tunnel addresses. `pair start`
and `pair rotate` print those links plus the expiry. `--json` returns the
same fields.

`pair start --tunnel`, `pair rotate --tunnel`, `pair restart --tunnel`, and
`pair url --tunnel` use the configured tunnel. With a named tunnel the running
tunnel is kept (or started) and the link uses its hostname. Without one they
issue a new quick-tunnel URL. `--quick` forces a quick tunnel. The command
waits for the URL and, in human mode, prints progress with the elapsed
seconds. After the URL appears, DNS and health checks stop after 15 seconds
and the command prints its result. `--json` waits the same way and returns
`tunnel_wait_ms`.

`pair start --serve`, `pair rotate --serve`, and `pair restart --serve` point
Tailscale serve at the current port and print that HTTPS URL. The serve
hostname stays the same; the command refreshes the target so it matches the
running port. `pair start`, `pair rotate`, and `pair restart` also print the
live tunnel from the same source as `pair url`. If Tailscale serve is already
on and still points at a different port, those commands point it at the
current port before printing the HTTPS URL.

A pairing link signs the browser in once, sets an HttpOnly session cookie, and
drops the nonce from the address bar.

Sessions slide: each visit extends them by `ui.session_ttl_ms` (12 hours by
default) up to `ui.session_max_age_ms` (8 × the sliding lifetime by default).
`ui.session_ttl_remote_ms` sets a separate sliding lifetime for sessions created
through a tunnel, the tailnet, or another machine. Sessions survive service and
tunnel restarts; see [Exposure](./exposure.md#sessions-outlive-exposure).
