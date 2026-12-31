# Data plane

- Fetch-API handler on the runtime bundle, served by `Bun.serve` or `node:http`.
- Loop guard, self-URL guard, client/upstream rate windows, concurrency caps,
  body cap with streaming read, model allow/deny, ordered rules, alias routing,
  empty-content normalization, streamed passthrough with release on end/cancel.
- JSONL audit log in the logs dir (`proxy.jsonl`) for auth, rate, body,
  upstream, and request records; never logs tokens or message content.
- Graceful SIGTERM/SIGINT shutdown of the server handle.
- `GET /v1/usage` (usage scope) returns the calling token's own usage rollup;
  see [`usage-read.md`](./usage-read.md).
