# Phase — Per-conversation session affinity (proposed)

**Status: PROPOSED, NOT STARTED (2026-12-29).** Follow-up to
[`provider-presets.md`](./provider-presets.md). Scope: derive a stable
`x-opencode-session` for clients that cannot send custom headers, so OpenCode Go
and OpenCode Console get per-conversation routing and prompt-cache affinity without
collapsing unrelated chats onto one ID.

## Problem

OpenCode Go rejects inference requests without `x-opencode-session`
(`MissingSessionID`), and both Go and Console use that header for routing and prompt
cache affinity. OpenCode's docs require **one stable ID per conversation**: not a new
ID per request, and not one shared ID across unrelated conversations.

Today:

- `packages/proxy/src/upstreams/go.ts:16` sends the header only when both
  `requires_session` and a static `session` string are set.
- `packages/proxy/src/upstreams/console.ts` sends no session header.
- `packages/proxy/src/probe/forward-headers.ts:28` forwards client headers verbatim,
  so clients that can set `x-opencode-session` already work.
- `handler.ts:939` applies static `cfg.headers` after `applyAuth`, so
  `--header "x-opencode-session: ses_..."` is a global per-upstream constant: Go stops
  400-ing, but every chat shares one session and cached prefixes thrash.
- `opencode-free` (`packages/proxy/src/upstreams/free.ts:46`) mints an ID keyed on
  `(ip, user-agent)` with a TTL. That is device-level identity for CLI impersonation,
  not per-conversation identity; do not reuse that key for Go.

Cursor's "Override OpenAI Base URL" sends no conversation header and no request ID.
Its BYOK requests originate from Cursor's servers, so `127.0.0.1` is blocked by SSRF
protection; exposure needs a public HTTPS surface (ocproxy's cloudflared tunnel
already provides one).

## Why static config cannot solve it

A derived conversation ID needs the request body and a bounded stateful map. That is
Tier 3 handler territory per [`provider-presets.md`](./provider-presets.md), not
preset data. "Auto-rotate" is the wrong model here: rotating on a timer breaks
ongoing conversations, and rotating per request guarantees a cold cache on every turn.
Rotation happens only when a new conversation is detected.

## Design

One small data-plane session resolver, invoked from `handler.ts` before
`applyAuth` for `opencode-go` and `opencode-console` upstreams. Config stays
declarative; a preset flag or upstream field opts in, static `--session` /
`--header` always wins.

Resolution order:

1. **Explicit client hint.** Reuse `x-opencode-session` from the incoming request,
   other native session headers OpenCode recognizes (Claude Code, Codex, Hermes, Pi),
   or a `session_id` body field. Validate the `ses_` shape where applicable.
2. **Content fingerprint fallback.** Hash the system prompt plus the first user
   message and map the digest to a generated `ses_...` ID in a bounded in-memory TTL
   map. Cursor resends the full history each turn, so the first user turn stays stable
   within a conversation. Bound the table (evict oldest) and expire idle entries.
3. **Static override wins.** If the upstream has an explicit `session` or a custom
   `x-opencode-session` header, never derive — keep current behavior.

Scope: mandatory on `opencode-go`, optional cache optimization on `opencode-console`.
Non-Go/Console upstreams are untouched.

## Token cost, precisely

The header adds no tokens to the request body. What changes is prompt-cache reuse:
a stable per-conversation ID lets OpenCode reuse cached input prefixes (and lowers
`opencode.allowance` consumption on Go, which meters request cost); a fresh ID every
request pays full uncached input each turn; one shared ID across chats thrashes the
cache and risks cross-conversation cache affinity.

Known heuristic limits: two chats with an identical opening prompt collide under
content fingerprinting; history compaction that rewrites the first user message can
drift a conversation to a new ID. Both are preferable to a single global ID.

## Out of scope

- Changing the three wire codecs or `StreamEvent` translations.
- Provider-specific OAuth, model catalogs, or pricing.
- Device-level `(ip, user-agent)` session keys for Go.
- Timer-based or per-request session rotation.
