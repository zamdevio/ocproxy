# Providers

A provider is one upstream service ocproxy can send requests to. Provider
credentials and custom headers stay on this machine; clients only receive an
ocproxy API token.

## Add and inspect

Use a preset when one matches, or give a type and endpoint explicitly:

```bash
ocproxy provider presets
ocproxy provider add go --type opencode-go --api-key oc_sk_...
ocproxy provider add local --type openai --base-url http://127.0.0.1:9000/v1 --api-key local
ocproxy provider list
ocproxy provider get go
```

`ocproxy provider add NAME --preset ID` bakes in the preset's base URL and
auth shape. Explicit `--base-url` and `--format` flags win. Every provider still
gets a live probe when a format is declared, and `provider probe` records the
format verdicts.

Other useful commands:

```bash
ocproxy provider probe go
ocproxy provider test go
ocproxy provider set go --header "X-Team: demo"
ocproxy provider set go --default-model gpt-4o-mini
ocproxy provider enable go
ocproxy provider disable go
ocproxy provider default go
ocproxy provider remove local
```

Custom headers repeat with `--header "Name: value"`. Set a header to `none`
to clear it, or use `--header none` to replace the whole set.

## Built-in free lane

`opencode-free` is built in and optional. It lists only free models, cannot be
removed, and can be disabled. It is never the default provider.

## Model prefixes

Each provider gets a lowercase alphanumeric `id`. When two providers expose
the same model name, send `id:model` in the request to choose one explicitly.

## Providers and policies

Per-provider rate limits, concurrency, enabled state, and default status are
available from the CLI and the **Providers** and **Policies** dashboard pages.
See [Tokens and policies](./tokens.md).
