# Protocol translation

ocproxy translates between OpenAI Chat Completions, Anthropic Messages, and Gemini
`generateContent` on the fly. A client and a provider do not need to speak the same
wire format.

## How it works

- The client format comes from the route: `/openai/v1/*`, `/anthropic/v1/*`,
  `/gemini/v1beta/*`, or `/google/v1beta/*`.
- Each provider declares which formats it has passed in `formats[]`. A format that
  passed routes native; otherwise ocproxy converts to the provider's native wire
  or the first passed format in `openai → anthropic → gemini` order.
- Requests are decoded to a provider-neutral request IR, then encoded for the
  upstream format. Responses and SSE streams are translated back in the same way.

## Examples

- OpenAI SDK client → Anthropic provider: request and response are converted.
- Anthropic SDK client → OpenAI-compatible provider: request and response are
  converted.
- Gemini SDK client → OpenAI or Anthropic provider: request and response are
  converted.

## Notes

- Converted fields that have no equivalent on the target wire are dropped and
  recorded as a bounded `translation` audit event.
- Converted SSE is translated as chunks arrive.
- Provider errors are translated into the client protocol's error shape.
- Native same-protocol traffic passes through bytes unchanged, except for
  normalizing empty message content and applying context budgeting.

Sampling and response-format fields map where the target wire supports them:
`response_format` ↔ Gemini `responseMimeType`/`responseSchema`, `seed`,
`presence_penalty`, `frequency_penalty`, `n` ↔ `candidateCount`, and `top_k`
between Anthropic and Gemini. Gemini `toolConfig` maps to `tool_choice`.
Unsupported fields are dropped and listed in the `translation` audit event.
