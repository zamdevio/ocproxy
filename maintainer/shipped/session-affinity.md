# Shipped: session affinity (per-conversation x-opencode-session)

Derive a stable `x-opencode-session` header for OpenCode Go and OpenCode Console
clients that cannot send arbitrary headers.

- **Location**: `packages/proxy/src/session-affinity.ts` (and its test
  `packages/proxy/src/session-affinity.test.ts`)
- **Resolution order**:
  1. explicit client hint from `x-opencode-session` header
  2. static upstream `session` override (upstreamCfg.session or custom headers)
  3. content fingerprint: hash(system prompt || first user message) → `ses_<hash16>`
- **In-memory TTL table**: bounded to 1024 entries, evict oldest; idle entries expire
  after 30 minutes
- **Wired into**: handler.ts primary path + failover retry path; header injected
  only when the upstream type is `opencode-go` or `opencode-console` and the
  outgoing headers lack `x-opencode-session`
- **Helper**: `extractConversationHints(json)` pulls systemPrompt + first user
  message from the request JSON body
- **Receipt**: added to `maintainer/shipped/session-affinity.md`, deleted
  `maintainer/phases/session-affinity.md`, HEAD commit recorded
