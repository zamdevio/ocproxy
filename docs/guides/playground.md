# Playground and auto mesh

The dashboard **Playground** talks only to **this machine’s** `/v1` (OpenAI-compatible
chat completions) with a **primary** client token (`proxy` scope). You never paste a
worker enrollment token into the browser. Mesh hops happen on the primary using
secrets already stored in `nodes.json`.

## Auto mesh (default)

When the primary has registered nodes and a merged catalog:

1. You pick a model and send a completion with a primary client token.
2. The primary resolves a local upstream if it can serve that model.
3. If needed, it hops to a **node backend** that still advertises the same
   `(providerType, modelId)`, using the **stored** node token server-side.
4. Instance cooldown applies on 429/5xx; whole-node cooldown on unreachable/auth.
5. There is no separate gateway path — everything stays on the unified `/v1`
   surface.

The Playground model list comes from that client token’s `/v1/models` view. Mesh
catalog provenance (via local | via node:…) lives on the **Models** page
(`GET /api/models?mesh=1`). **Use playground token** creates a `playground`
token with every configured provider (or issues the existing one a new value,
keeping its settings) when you just want to try mesh. Other tokens are left
alone.

## Optional pin (debug)

The Playground **Backend pin** control is for debugging routing — not day-to-day use.

| Pin | Behavior |
|-----|----------|
| **Auto mesh** (default) | Primary picks local or node backends as usual |
| **Local upstreams only** | Skips node hops (`x-ocproxy-pin-node: local`) |
| **Prefer node: *name*** | Only hops to that registered node when mesh is used |

Pin is sent as the request header `x-ocproxy-pin-node`. Apps can send the same
header against primary `/v1` for the same debug behavior.

## Related

- [Nodes and mesh](./nodes.md)
- [Dashboard](../dashboard.md)
- [Endpoints](../endpoints.md)
