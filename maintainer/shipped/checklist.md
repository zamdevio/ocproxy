# Shipped — v0.6.0 checklist completion

All remaining entries in [`../phases/checklist.md`](../phases/checklist.md) landed
before v0.6.0.

## Cleanup
- Removed the retired `/api/clients` and `/api/policies/clients` aliases, hidden
  `policy client` command, `--client` rule flag, and the `#/clients`,
  `#/cloudflared`, `#/expose`, and `type=clients` view aliases.
- Token wording in data-plane errors and config validation now says token;
  Failover subtitle says token.
- Dropped the unused per-token `protocol` field (schema migration v8).
- Moved legacy `/api/policies` into `api/policies.ts`, removed dead pair-mint
  dispatch, flattened provider list responses (`UpstreamInfo`), and dropped
  older-server fallbacks and the `withCfg` shape. Removed unused web client
  methods (`tailscaleLogin`, `getTokenContext`; `getToken` and `getConfigKey`
  remain used). Removed test-only `planTranslation`/`errorBodyFor`, the
  `openrouter` models branch, duplicate handler CORS (security headers kept in
  the handler; CORS stays in the unified server/standalone wrapper), legacy
  `cors.allowed_origins`, stale comments, duplicate control helpers, and the
  duplicated probe loop in `control/translation.ts`. `genericPath` no longer
  carries the dead `google` prefix.
- `db.ts` loads `node:sqlite` through a runtime specifier so Bun's static
  resolver does not try to resolve the Node fallback in Bun runs.

## UX and session handling
- Provider create/edit dialogs take a default probe model; creation offers to
  open the probe dialog; Providers list flags declared formats with no passed
  probe (`no usable format`).
- Nodes and Sessions node-token mint forms use the provider picker and a model
  allowlist drawn from the selected providers; mint/PATCH persist both, and
  minted node tokens can be edited (providers, models, expiry) without
  replacing the secret.
- `--requires-session`/`requires_session` replaced by `session_mode`
  `auto | static | off` (schema migration v9; old true maps to auto for
  Go/Console, static otherwise). OpenCode Console derives session IDs by
  default like Go; `off` opts out.
- CSRF token cached after `/api/session` and refreshed once on a csrf 403;
  Toast stack collapsible with cap 3, above mobile nav.
- Failover page explains coverage and stream-failure limits honestly.
- Added the first web API-client behavior tests and routing helper tests.

## Translation
- Anthropic requests decode directly into the canonical request IR;
  `anthropicToOpenai` is a compatibility wrapper.
- Mapped additional fields: `response_format` ↔ Gemini
  `responseMimeType`/`responseSchema`, `seed`, `presence_penalty`,
  `frequency_penalty`, `n` ↔ `candidateCount`, `top_k` (Anthropic/Gemini),
  Gemini `toolConfig` ↔ `tool_choice`.
- Translation integration tests use each format's real adapter type and assert
  outbound URL, auth, and body.
