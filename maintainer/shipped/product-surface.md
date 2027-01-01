# Shipped: product surface (CLI, dashboard, core)

Landed with provider-presets: curated registry (`packages/core/src/provider-presets.ts`),
schema 7 (`openai-compatible` → `openai`), CLI `provider add --preset`, dashboard gallery
(receipt `../shipped/provider-presets.md`; phase doc removed 2026-12-31).
Landed session affinity: x-opencode-session derivation wired into candidate adapter and
retry path for opencode-go/console (receipt `../shipped/session-affinity.md`; phase doc
removed 2026-12-31).
Landed trace cap: `storage.inspector.trace_cap` setting wired through config → inspector →
API (receipt `../shipped/trace-cap.md`; no phase doc — additive optional key, no schema bump).
README rewritten around new-user path: demo section (seed + server + request), removed
pipe-to-shell install, reorganized features surface cheatsheet, quick start from source + install,
client connect notes (Tailscale, Cloudflare, opencode-go/console session affinity).
package.json: richer description + keywords.
CLI typecheck and build clean.
168/169 proxy tests pass (1 pre-existing integration flake).
Docs site builds and passes link checks.
