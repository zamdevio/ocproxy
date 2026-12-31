# Shipped — Provider presets

**Shipped 2026-12-31.** Commits `1b184d8`, `7cce0cb`, `d167a95`, `4fa4514`
(v0.6.0 track). Presets separated from wire formats: a preset is curated data
layered above the three codecs, never a fourth protocol.

## What landed

- **Registry** — `packages/core/src/provider-presets.ts`: ten presets (OpenAI,
  Anthropic, Gemini, DeepSeek, OpenRouter, Venice, OpenCode Console, OpenCode
  Go…), each with formats, baked-in base URL, auth shape, docs link, and the
  runtime upstream type. Pure data; the tier boundary (no request body reads,
  no mutable state) is unit-enforced, and `opencode-free` is guaranteed to
  stay a Tier 3 handler.
- **Schema 7** — upstream type `openai-compatible` renamed to `openai` with
  base URLs preserved; the legacy spelling still resolves through the adapter
  registry, so unmigrated side-car configs behave identically. Migration
  covered by tests; the version literal is no longer hardcoded in tests.
- **CLI** — `provider presets` lists the registry; `provider add NAME --preset
  ID` bakes defaults, accepts `--base-url`/`--format` overrides (validated
  against the preset's format set), and leaves the format `untested` for the
  mandatory live probe. Help snapshots regenerated.
- **Dashboard** — `GET /api/providers` carries `presets`; the Add Provider
  dialog opens on a gallery (display, formats, base URL per card), prefills
  the form, and shows a format picker for multi-format presets. A Custom
  provider entry keeps the raw path. Created-from-preset toasts name the
  pending probe.
- **Docs** — `docs/cli.md` provider rows, `docs/configuration.md` presets key,
  `maintainer/systems/upstreams.md` tier status.

## Verification
- Core 103, proxy 159, CLI 493 tests green; web build; smoke 14/14; biome,
  knip, madge, tsc ×4 clean.
- Live probe flow tested end-to-end against a fake upstream (create → probe →
  `passed`); wrong-format and unknown-preset paths fail with actionable errors.
