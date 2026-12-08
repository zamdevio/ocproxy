# Phase: upstreams

Adapters live in `packages/proxy/src/upstreams`. One interface, one file per
type.

## Interface

```ts
interface UpstreamAdapter {
  fetchModels(cfg): Promise<string[]>;
  buildUrl(cfg, protocol, incomingPath): URL;
  applyAuth(cfg, headers): void;
  prepare?(body, ctx): Promise<Body>;
}
```

## Types

| Type | Notes |
|------|-------|
| `opencode-go` | Session header required. |
| `opencode-console` | Paid credits. |
| `openai` | Native. |
| `anthropic` | `x-api-key` + version header. |
| `google` | `x-goog-api-key`. |
| `openai-compatible` | User-supplied base URL. |
| `opencode-free` | Second-class. See below. |

## Routing

1. `<upstream>:<model>` forces that upstream and strips the prefix.
2. `<upstream>-<model>` / `<upstream>/<model>` alias prefixes are stripped.
3. Otherwise the first upstream in the client's list whose catalog contains
   the model wins.
4. No match → 400 with the upstream names and a hint.

Model catalogs are cached 6 hours in `data/cache/models/`.

## Free-tier lane (`opencode-free`)

Second-class, opt-in, never a default. Replays the official CLI fingerprint
(user agent, anonymous credential, org/project/session/trace headers, harness
prompt, tool roster, forced streaming) while swapping in the caller's
conversation.

- Requires Bun. On Node, fail with a clear message.
- Session ids follow OpenCode's `Identifier.create` (6 timestamp bytes + 14 base62).
- Egress rotation with cooldown and health check.
- Optional node pooling through the router.
- `ocproxy capture` refreshes `harness.txt`, `template.json`, `identity.json`.

The README carries the disclaimer: not a supported API, may break at any
release, may not comply with OpenCode's terms, not affiliated with OpenCode.
