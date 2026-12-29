# Phase — Protocol translation hardening (shipped)

**Status: SHIPPED 2026-12-29 — landed in `4673f59` (A–F) and `12b019e`
(tool fidelity, SSE, allowlist, multimodal). 507/507 tests passing.
Original findings from the vidagent smoke matrix
(mock gemini/anthropic/openai upstreams, isolated home, port 7491, full 6-cell
client×upstream matrix + probe + stream checks). Fix A/B first — silent data loss.
Smoke harness scripts and raw receipts live in vidagent's
`maintainer/phases/002-ocproxy-format-translation.md` (github.com/zamdevio/vidagent).**

## Verified working (do not regress)
- Mode 1 native routing; response re-encoding to all three client shapes
- Credential rewrite (upstream creds only, client tokens never leak)
- Model-prefix stripping in URL and body; `upstream probe` earns formats (real 1-token call)
- Token add without `--protocol`; 468/468 unit tests

## Bugs (fix in this order)

### A — encode(gemini) drops `contents` (silent data loss)
Repro: any non-gemini client → gemini upstream. Upstream receives
`body_keys: ["model"], contents: null`. URL path is correct
(`/v1beta/models/m:generateContent`, model stripped from `mockg/m`).
Acceptance: IR with messages encodes to a gemini body with `contents` (and
`generationConfig.maxOutputTokens` from max_tokens); unit test in
`control/translation.test.ts` covers encode(gemini) from an IR built from openai
and from anthropic decode.

### B — decode(gemini) doesn't lift `model` from the URL into the IR
Repro: gemini client → anthropic upstream → body arrives `model: None`
(messages DID carry over). The model lives in the URL
(`models/<id>:generateContent`); decode must lift it.
Acceptance: gemini → anthropic body has the model; unit test decodes a gemini
request from a URL+body pair and asserts IR.model.

### C — gemini route auth accepts only Bearer
`x-goog-api-key` and `?key=` both rejected ("Invalid or missing token"). Real
Gemini SDKs use those. Acceptance: all three auth variants authenticate on
`/gemini/*`; route-agnostic token extraction covered by a test.

### D — `stream: true` ignored on converted routes
Client got a single JSON blob instead of SSE. Either propagate streaming intent
to the upstream request, or translate the upstream's SSE through the StreamEvent
union back as SSE. Acceptance: a streaming mock upstream (SSE responder) proves
client-format SSE out; add the streaming mock to the test harness.

### E — type naming: `--type gemini` invalid
Valid types: `opencode-free, opencode-go, opencode-console, openai, anthropic,
google, openai-compatible`. The wire format is called `gemini`. Acceptance:
either alias `gemini` → `google` at the type parser, or document the mapping in
help; error message lists types AND points at the format name.

### F — `upstream add --formats` silently downgrades
`add --formats "openai:passed"` stores `openai:untested`; only `set --formats`
honors the probe value. Also `--formats` is missing from `add --help`.
Acceptance: `add` honors `type:probe` pass-through; `--formats` documented in
both `add` and `set` help.

## Improvements (same pass, lower priority)
- **Streaming mock** in the test harness (SSE responder per format) — prerequisite for D
- **Tool-call fidelity matrix:** `tool_calls` ↔ `tool_use` ↔ `functionCall` across
  all 6 cells (the next place translation engines bleed)
- **Multimodal blocks:** image parts across formats (base64 vs URL semantics)
- **SSE semantics:** usage-in-final-chunk, heartbeats, `message_delta` ordering
- **`ocproxy doctor` format refresh:** re-probe stale `untested`/`failed` formats
  automatically (or offer `ocproxy upstream probe --all`)
- **Help completeness:** every parsed flag appears in the command's help output
  (`--formats` today; audit the rest against the parser)

## Out of scope
- vidagent side (driver wiring simplification) — tracked in
  vidagent `maintainer/phases/002-ocproxy-format-translation.md`; starts after A–D land
