# Logging

- Per-run dirs: `data/run/<run_id>/` with `proxy.log`, `cloudflared.log`, `proxy.jsonl`,
  `clients/<name>.log`, `upstreams/<name>.log`, `errors.log`.
- Structured JSONL records with client/upstream/model/status fields.
- Redaction of Bearer tokens and api keys in all log paths.
