# Connect a client

Create an API token first (`ocproxy token add NAME --provider NAME`), then use
that token as the client's API key. Do not give clients provider keys.

## OpenAI-compatible clients

Base URL: `http://127.0.0.1:7410/v1`

Works with the OpenAI SDK, Cursor, Continue, and other OpenAI-compatible tools.
Client format is OpenAI Chat Completions.

```bash
curl -sS http://127.0.0.1:7410/v1/chat/completions \
  -H "Authorization: Bearer $OCPROXY_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"model":"<model-id>","messages":[{"role":"user","content":"Hello"}]}'
```

## Anthropic clients

Base URL: `http://127.0.0.1:7410/anthropic`

Use an ocproxy token as the Anthropic API key. Requests arrive at
`/anthropic/v1/messages` and are translated when the chosen provider does not
speak Anthropic natively.

```bash
curl -sS http://127.0.0.1:7410/anthropic/v1/messages \
  -H "x-api-key: $OCPROXY_TOKEN" \
  -H 'anthropic-version: 2023-06-01' \
  -H 'Content-Type: application/json' \
  -d '{"model":"<model-id>","max_tokens":64,"messages":[{"role":"user","content":"Hello"}]}'
```

## Gemini clients

Base URL: `http://127.0.0.1:7410/gemini`

Use an ocproxy token as the Gemini API key. Gemini routes live under
`/gemini/v1beta/*` and are translated when needed.

## OpenCode Go and Console

Point OpenCode at the OpenAI-compatible endpoint with an ocproxy token. ocproxy
derives a stable `x-opencode-session` automatically for Go and Console
providers, so conversations keep prompt-cache affinity without client changes.
See [Session affinity](./session-affinity.md).

## Protocol translation

A client and provider do not need the same wire format. ocproxy translates
OpenAI, Anthropic, and Gemini requests and streamed responses when a provider
has a passed probe for another format. See
[Protocol translation](./protocol-translation.md).

## Verify a token

```bash
curl -sS http://127.0.0.1:7410/v1/models \
  -H "Authorization: Bearer $OCPROXY_TOKEN"
```

The model list only includes providers and models that token can reach. Limits
and model rules apply immediately; see [Tokens and policies](./tokens.md).
