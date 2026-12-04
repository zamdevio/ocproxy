# Upstreams and protocols

**Status:** shipped

## Goal
Generalize beyond OpenCode Go.

## Scope
- Upstream types: `opencode-console`, `opencode-go`, `openai`, `anthropic`,
  `google`, `openai-compatible`
- Native pass-through for OpenAI / Anthropic / Gemini
- Per-client upstream selection
- Self-URL validation and `x-ocproxy-hop` loop detection (508)

## Acceptance
- A client can route to a non-OpenCode upstream
- Self-referential upstream is rejected
- A→B→A loop returns 508
