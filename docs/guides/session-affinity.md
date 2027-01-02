# Session affinity

Some clients send `x-opencode-session` themselves; OpenCode **Go** and the
web **Console** cannot send custom headers. ocproxy fills the gap so both
clients get a stable per-conversation session ID without any client changes.

## Why it matters

OpenCode Go rejects requests without `x-opencode-session` (`MissingSessionID`).
Both Go and Console use the header for two things:

- **Routing** — subsequent requests of one conversation can stick to the same
  backend instead of hopping between providers mid-chat.
- **Prompt-cache affinity** — the provider's prompt cache is keyed per session;
  a stable ID turns resend-full-history traffic into cheap cache hits.

One stable ID per conversation is the goal: not a new ID per request, and not
one shared ID across unrelated chats.

## How ocproxy resolves the session

For providers of type `opencode-go` or `opencode-console`, the proxy resolves
one ID per request in this order:

1. **Client hint.** If the request already carries an `x-opencode-session`
   header (any client that *can* set headers), it is reused as-is.
2. **Static override.** If the provider is configured with an explicit
   `session` value or a custom `x-opencode-session` header, that wins and
   nothing is derived.
3. **Content fingerprint.** Otherwise ocproxy hashes the request's system
   prompt plus the first user message (`sha256`, first 16 hex chars) into a
   `ses_…` ID. Clients that resend full history every turn produce the same
   first turn within a conversation, so the derived ID stays stable for the
   life of the chat — and differs between chats.

## Limits and behavior

- The derived-ID table lives in memory, holds at most **1024** entries, and
  expires entries after **30 minutes** of silence. Restarting ocproxy simply
  lets the next request re-derive the same ID (same content → same hash), so
  restarts do not break ongoing conversations.
- Derivation only fires for `opencode-go` and `opencode-console` providers.
  OpenAI, Anthropic, Gemini, and free-lane traffic is untouched.
- If a request has neither a client hint, a static override, nor parseable
  messages, no header is injected and the provider behaves as before.
- Explicit `session` overrides in the provider config keep their existing
  meaning; affinity never replaces them.

## Configuration

No configuration is required. Providers created with `--type opencode-go` or
`--type opencode-console` get affinity automatically, including derived IDs
for OpenCode Console. To pin a whole provider to one session (the
pre-affinity behavior), set the provider's `session` override:

```bash
ocproxy provider add go --type opencode-go --api-key oc_sk_... \
  --session ses_my_static_override
```

`session_mode` overrides the default (`auto` for Go/Console, `off` for other
types):

- `auto` — client hint, static override, then conversation fingerprint.
- `static` — client hint or static override only; requests get 403 when
  neither is set.
- `off` — no affinity header is derived or injected; the client's own
  `x-opencode-session` header still passes through.

```bash
ocproxy provider set go --session-mode static --session ses_my_static_override
ocproxy provider set console --session-mode off
```
