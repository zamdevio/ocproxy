# Hardening (P6, 2026-12-10)

- Error taxonomy documented in `maintainer/systems/errors.md`: one
  `{ error, ...details }` shape, every status the proxy/gateway/dashboard can
  emit, config errors, and upstream bodies forwarded verbatim.
- SSRF/self-URL guards on every upstream path (`checkUpstreamUrl`): http(s)
  only, cloud metadata endpoints always refused, self-origin refused (loop);
  applied to chat, model catalog and gateway node targets. Localhost stays
  allowed for self-hosted upstreams.
- Header cap (>100 headers or >32 KiB → 431) before forwarding, and an
  upstream timeout (`UPSTREAM_TIMEOUT_MS`, default 15 min → 504) instead of a
  hung request.
- Log rotation/retention without mtime (cross-platform): size-based rotation
  for audit and proxy JSONL, service logs rotated at start, usage day-files
  pruned to 14 days. New `fileSize` runtime port.
