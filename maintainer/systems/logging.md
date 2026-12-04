# Logging

Structured fields: time, level, request id, client, upstream, protocol, method,
path, model, status, duration, bytes.

Layout:

```text
logs/<run-id>/proxy.jsonl
logs/<run-id>/access.jsonl
logs/<run-id>/errors.log
logs/<run-id>/clients/<name>.log
logs/<run-id>/upstreams/<name>.log
logs/<run-id>/cloudflared.log
```

`ocproxy logs --client NAME --upstream NAME --json --follow` filters across them.
