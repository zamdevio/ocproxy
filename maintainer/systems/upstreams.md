# Upstreams

Types:

| Type | Base URL | Notes |
|------|----------|-------|
| `opencode-console` | `https://opencode.ai/inference` | pay-as-you-go credits; paid models only |
| `opencode-go` | `https://opencode.ai/inference/go` | Go / Go Plus / Go Teams |
| `openai` | `https://api.openai.com/v1` | native |
| `anthropic` | `https://api.anthropic.com/v1` | native Messages |
| `google` | `https://generativelanguage.googleapis.com/v1beta` | native Gemini |
| `openai-compatible` | user-supplied | catch-all |

Free-tier OpenCode models are client-gated (`403` outside OpenCode) and are not
a valid fallback. Each client selects one upstream and one incoming protocol.
Native pass-through only; no full cross-protocol translation in this phase.
