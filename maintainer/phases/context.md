# Phase: context (optional)

Generic context management. No vendor-specific behaviour: everything works for
any OpenAI-compatible request.

## Why

Long agent sessions overflow an upstream's context window, and the error comes
back after the whole request was billed. Handle it locally, predictably.

## Pieces

- **Estimator**: cheap token estimate from characters and message parts,
  calibrated per model when a `context_window` is configured. No network call.
- **Budget**: `context_window - reserved_output - safety_margin`, per upstream
  and per model, overridable per client.
- **Guard**: reject or trim before forwarding; never send a body over budget.

## Strategies (ordered, configurable)

1. `drop-tool-results`: remove the oldest tool outputs beyond N turns.
2. `trim-oldest`: drop the oldest user/assistant turns, keep the system prompt.
3. `truncate-middle`: keep the head and tail, cut the middle.
4. `summarize`: optional, sends the cut range to a configured upstream and
   replaces it with a short summary. Off by default.
5. `passthrough`: send as-is and let the upstream decide.

## Scenario routing

Route by request shape to different upstreams, all optional:

- `default`
- `background` (small/cheap model for short utility calls)
- `thinking` (reasoning-capable upstream)
- `longContext` (large-window upstream)

Rules are plain config: match on estimated tokens, model glob, or message count.

## Transformer pipeline

Ordered, per upstream and per client, each one pure:

- `max-tokens`: clamp `max_tokens` / `max_completion_tokens`.
- `normalize-messages`: empty content cleanup.
- `strip-reasoning`: remove reasoning blocks from history.
- `tool-normalize`: stable tool-call ids and names.
- `alias-map`: rewrite model aliases.

## Observability

Every decision logs `strategy`, `before`, `after`, `budget`, and `model`, never
message content.
