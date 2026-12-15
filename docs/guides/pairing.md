# Pairing

`ocproxy pair` starts the service if needed and prints a single-use link that
expires after five minutes.

```bash
ocproxy pair
ocproxy pair rotate
ocproxy pair url
ocproxy pair logout
```

`pair logout` revokes dashboard sessions and leaves the proxy running.
`pair url` prints the local, tailnet, and tunnel addresses. `pair start`
and `pair rotate` print those links plus the expiry. `--json` returns the
same fields.

`pair start --tunnel`, `pair rotate --tunnel`, and `pair url --tunnel` rotate
the quick tunnel before printing. Named tunnels keep their hostname, so
rotation is refused until `ocproxy tunnel clear`.

A pairing link signs the browser in once, sets an HttpOnly session cookie, and
drops the nonce from the address bar.
