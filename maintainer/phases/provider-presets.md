# Phase — Provider presets (proposed)

**Status: PROPOSED, NOT STARTED (2026-12-29).** Source: provider-preset design discussion
and the OpenCode "Add provider" dialog, where the user browses curated providers with
baked-in base URLs and auth shapes instead of hand-filling wire protocol fields. This
doc tracks the design only; no implementation has begun.

## Verified working (do not regress)

- Three wire formats in `packages/proxy/src/translate/`: `openai`, `anthropic`, `gemini`.
  Any client format decodes to neutral `StreamEvent` and encodes to any upstream format.
- Declared-and-probed upstream formats (`untested|passed|failed`), `upstream probe`
  (including `--all`), `doctor check --refresh-formats`, and inherited effective formats
  for tokens — all landed in `12b019e` and must keep working.
- Existing upstream types (`openai`, `openai-compatible`, `anthropic`, `google`,
  `opencode-free`, `opencode-go`, `opencode-console`) and their adapters stay until the
  migration slice explicitly retires duplicates.
- Custom upstreams (any format directly, no preset) remain a first-class path.

## Goal

Separate **provider presets** from **wire formats**. A wire format is a protocol codec;
a preset is a curated starting configuration (format + defaults) that makes adding a
known provider a browse-and-verify flow rather than a form full of endpoints and headers.
Presets are a layer above the codecs, never a fourth wire protocol.

## Structure

- **Wire formats (three, unchanged as protocols):** `openai`, `anthropic`, `gemini`.
  Drop `openai-compatible` as a **format** — it is just `openai` with no default base URL.
  The distinction moves into presets: a preset can bake in a base URL, while the raw
  `openai` format with an empty base URL keeps the current "bring your own endpoint"
  behavior.
- **Presets (curated, roughly five to ten, room to grow):** OpenAI, Anthropic, Gemini,
  Finis, DeepSeek, OpenCode Console, OpenCode Go, plus future additions (e.g. OpenRouter,
  Kimi, GLM). Each preset = one or more wire formats + baked-in base URL + auth shape
  (Bearer, `x-api-key`, `x-goog-api-key`, custom headers). Preset data lives in its own
  registry, not in the codec layer.
- **Multi-format presets:** OpenCode Go supports multiple formats (`openai`, `anthropic`,
  possibly `gemini`). The preset carries the supported format set; the UI shows the format
  choices before creation so the user picks which wire speaks to that provider.
- **Connection verification is mandatory:** every preset runs a live connection check at
  creation time — including known-good ones. A preset is a convenience, never a trust
  signal; creation fails (or marks the format `failed`) if the probe does not succeed.
- **Custom providers:** choose a wire format directly, no preset, same verification path.

## Ordered work

1. **Preset registry and schema.** Define the preset shape (id, display name, supported
   formats, base URL, auth shape, headers, notes) and the curated list above. Keep it
   separate from `packages/proxy/src/translate/registry.ts`.
2. **Retire `openai-compatible` as a format type.** Collapse format values to
   `openai|anthropic|gemini`, migrate existing `openai-compatible` upstreams to `openai`
   with their existing base URL preserved, update CLI help/snapshots, format probe,
   and `--formats` parsing. Verify no wire behavior changes.
3. **Preset-aware upstream creation.** CLI `upstream add --preset <id> [--format <fmt>]`
   pre-fills base URL and auth from the preset, still performs the live connection check,
   and persists the chosen format with its probe verdict. `upstream add` without a preset
   keeps the direct-format path.
4. **Dashboard preset gallery.** "Add provider" opens a preset gallery first; selecting a
   preset shows its format choices when it supports more than one, then the credential
   fields, then a verified creation step that runs the live probe before saving. A
   "Custom provider" entry skips the gallery and picks a wire format directly.
5. **Tests and docs.** Coverage for preset defaults, multi-format choice, probe-on-create
   (success and failure), migration of `openai-compatible` upstreams, and CLI/API parity;
   update `docs/cli.md`, `docs/guides`, and `maintainer/systems/upstreams.md`.

## Out of scope

- Adding new wire protocols or changing `StreamEvent` translation semantics.
- Blindly trusting preset defaults or skipping the probe for curated providers.
- Provider-specific model catalogs, pricing, or OAuth flows beyond static auth shapes.
- Starting any of the above before this phase is approved — this doc is a proposal only.
