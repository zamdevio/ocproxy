# Phase: data plane

Transport-agnostic HTTP surface in `packages/proxy`. No product-specific
upstream logic here; that lives in adapters.

## Surface

- `GET /health` → `{"ok":true}` only.
- OpenAI-compatible routes (`/v1/*`), Anthropic and Gemini families where a
  client protocol asks for them.
- Optional `proxy_token` gate for every route except `/health`.

## Request pipeline

1. Assign a request id.
2. Loop guard: reject when `x-ocproxy-hop` already contains this instance id (508).
3. Self-URL guard: reject when an upstream points at this proxy (508).
4. Authenticate the client token. Constant-time compare; no token in logs.
5. Per-client RPM window. Then resolve the body within the size cap.
6. Model allow/deny check.
7. Resolve the upstream (see upstreams phase).
8. Per-upstream RPM and concurrency gate.
9. Normalize the JSON body, rewrite auth, forward with an idle timeout.
10. Stream the response back; propagate client disconnects.

## Body limits

- Default cap 32 MB, overridable per client.
- Reject with 413 as soon as the cap is crossed, then drain the socket.
- Never buffer more than the cap in memory.

## Lightweight rules

- No buffering of streamed responses: pipe upstream to client.
- No per-request config re-read unless the file changed (mtime check).
- Hop-by-hop headers stripped; `content-length` recomputed after rewrites.
- Idle timeout on the upstream; client disconnect destroys the upstream request.
- Keep per-request state small; release concurrency slots on every exit path.

## Logging

- JSONL per run, plus per-client and per-upstream files.
- Fields: `ts`, `level`, `id`, `client`, `upstream`, `model`, `status`, `msg`.
- Redact bearer tokens and API keys before writing.
