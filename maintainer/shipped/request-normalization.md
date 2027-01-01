# Shipped: chat payload normalization and forwarding fixes

Fixed a family of strict-upstream validation failures (`[invalid_value] Invalid value for
'messages[N].content'`, Anthropic role alternation, per-format endpoint selection):

- `packages/proxy/src/normalize.ts` centralizes wire-aware chat normalization for OpenAI,
  Anthropic, and Gemini bodies. Handler normalizes both the incoming client body (before local
  resolution/mesh hops) and the post-translation target body; inspector replay normalizes too.
- `translate/request.ts`: `tool_use`/`tool_result` blocks are not logged as dropped content blocks;
  `tool_result`-only Anthropic turns no longer emit an invalid `{ role: 'user', content: [] }`;
  tool-use-only assistant turns use `content: null`.
- `translate/ir.ts`: native output encoders produce valid messages (empty assistant turns dropped,
  parallel OpenAI tool results merged into one Anthropic user turn, Gemini function responses
  wrapped as objects, unnamed declarations/calls skipped) and Google error bodies use the Gemini
  shape.
- `handler.ts`: adapter contexts use the **target** wire format for per-format `formats[].base_url`
  resolution; mesh failover forwards `route.protocol` headers and the normalized client body
  (BUG-041); `requires_session` honors static `x-opencode-session` headers and Go/Console derived
  sessions, including Gemini request hints.
