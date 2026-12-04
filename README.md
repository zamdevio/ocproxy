# ocproxy

A small, portable proxy that lets Cursor and other coding agents use OpenCode Go,
OpenCode Console, or any OpenAI/Anthropic/Gemini-compatible upstream. The real
upstream API key stays on this machine; clients only know a per-client token.

## Layout

```text
ocproxy.sh     thin entry point (symlinked as `ocproxy`)
lib/*.sh       shared helpers: globals, format, lock, util, json
core/*.sh      command modules + style
proxy.mjs      HTTP data plane (Node 18+)
ui/            dependency-free web app: HTML/CSS/JS + secure server modules
install.sh     PATH symlink + shell completions + uninstall
config.json    secrets, chmod 600, gitignored
logs/<run_id>/ structured proxy.log, cloudflared.log, proxy.jsonl, per-client/upstream
cache/         model catalog cache, gitignored
models.md      curated OpenCode Go model / allowance guide
maintainer/    phase docs and engineering maps
```

## Install

```bash
./install.sh                 # symlink + bash/zsh/fish completions
./install.sh --uninstall
ocproxy --help
```

## Quick start

```bash
ocproxy deps check
ocproxy deps install          # global cloudflared via npm -> pnpm -> brew

ocproxy upstream add go --type opencode-go --api-key oc_sk_...
ocproxy token add cursor my-cursor-secret --upstream go --protocol openai

ocproxy start --log-level info
# use the printed base URL in Cursor:
#   OpenAI API Key   = my-cursor-secret
#   OpenAI Base URL  = https://<tunnel>.trycloudflare.com/openai/v1
```

## Commands

```text
ocproxy start [--log-level LEVEL] [--port N] [--no-cloudflared]
              [--install-deps] [--client NAME] [--upstream NAME]
ocproxy stop | status
ocproxy logs [--follow] [--client NAME] [--upstream NAME] [--json] [--cloudflared] [run-id]

ocproxy token add|list|get|remove|rename NAME [VALUE] [--upstream N] [--protocol P]
ocproxy upstream list|add|set|remove|default
ocproxy policy client NAME [--rpm N] [--allow m,m] [--deny m,m] [--max-body N]
ocproxy policy upstream NAME [--rpm N] [--concurrency N]

ocproxy tunnel set|clear|status
ocproxy models [--upstream NAME] [--client NAME] [--json] [--refresh]
ocproxy ui [--port 8787]
ocproxy ui token set|get|remove [VALUE]

ocproxy deps check|install   (alias: ocproxy doctor)
```

Legacy `token set opencode|session|cursor` still works and migrates into the
`go` upstream / `cursor` client.

## Upstream types

| Type | Base URL |
|------|----------|
| `opencode-go` | `https://opencode.ai/inference/go` |
| `opencode-console` | `https://opencode.ai/inference` |
| `openai` | `https://api.openai.com/v1` |
| `anthropic` | `https://api.anthropic.com/v1` |
| `google` | `https://generativelanguage.googleapis.com/v1beta` |
| `openai-compatible` | user-supplied `--base-url` |

OpenCode free-tier models are client-gated (`403` outside OpenCode) and are not
a valid third-party fallback. See `models.md` for Go caps, max output tokens,
and privacy flags.

## Security

- `/health` returns only `{"ok":true}`
- startup fails with no client tokens or no upstreams
- 32 MB default body cap, per-client override
- hop-by-hop headers stripped, idle timeouts, disconnect propagation
- self-URL and `x-ocproxy-hop` loop detection (508)
- structured logs never contain token values

`ocproxy ui` binds to `127.0.0.1` by default. Set `ocproxy ui token set <value>`
to require a token. Open the printed `?token=...` URL once: the server verifies
it, sets an HttpOnly cookie, and redirects to `/` so the token leaves the URL.
