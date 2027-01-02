# Quick start

This gets ocproxy running locally, creates a client token, and sends a real
request through the proxy.

## 1. Install

Install with npm/pnpm, the release installer, or from source. See
[Install](./install.md). Then confirm the environment:

```bash
ocproxy doctor check
```

## 2. Add a provider

Use a curated preset or an explicit provider type:

```bash
ocproxy provider presets
ocproxy provider add go --type opencode-go --api-key oc_sk_...
```

Providers can also be added in the dashboard under **Providers**. Credentials
stay in `secrets.json` with owner-only permissions.

## 3. Create an API token

```bash
ocproxy token add cursor --provider go
```

The command mints a secret and shows it once. Limit it to chosen providers,
model globs, or a rate limit later with `ocproxy token update cursor ...` or on
the **API Tokens** page.

## 4. Start the service

```bash
ocproxy service start
```

The unified service listens on `http://127.0.0.1:7410` by default. The data
plane, dashboard, and admin API share that port.

## 5. Send a request

Use the token printed in step 3:

```bash
export OCPROXY_TOKEN='paste-the-token-here'
curl -sS http://127.0.0.1:7410/v1/models \
  -H "Authorization: Bearer $OCPROXY_TOKEN"
```

Expected shape:

```json
{"object":"list","data":[{"id":"...","object":"model","owned_by":"go","provider":"opencode-go"}]}
```

Send a chat completion with the same token:

```bash
curl -sS http://127.0.0.1:7410/v1/chat/completions \
  -H "Authorization: Bearer $OCPROXY_TOKEN" \
  -H 'Content-Type: application/json' \
  -d '{"model":"<model-id>","messages":[{"role":"user","content":"Say hi"}]}'
```

## 6. Open the dashboard

```bash
ocproxy pair start --remote local
```

Open the printed one-time link. See [Pairing](./guides/pairing.md) and
[Dashboard](./dashboard.md).

## Next steps

- [Providers](./guides/providers.md) and [protocol translation](./guides/protocol-translation.md)
- [Connect a client](./guides/clients.md)
- [Tokens and policies](./guides/tokens.md)
- [Nodes and provider mesh](./guides/nodes.md)
- [Exposure](./guides/exposure.md)
