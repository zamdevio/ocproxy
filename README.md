# ocproxy

Small portable proxy that lets Cursor use **OpenCode Go** through an OpenAI-compatible
base URL. The real OpenCode API key stays on this machine; Cursor only sees a short
secret token you choose.

## Contents

- `ocproxy.sh`     thin entry point (symlinked as `ocproxy`)
- `install.sh`     PATH symlink + shell completions + uninstall
- `ocproxy`        manager CLI (start/stop/status/logs/token/deps)
- `proxy.mjs`      the HTTP proxy (Node 18+)
- `config.json`    secrets, chmod 600 (not committed)
- `logs/`          one `<run-id>.txt` per run
- `run/`           pid/state files
- `models.md`      OpenCode Go model / allowance / max-token field guide

## Quick start on a new machine

```bash
# 0. install the command + shell completions
~/Tools/ocproxy/install.sh

# 1. check dependencies (node >=18, python3, cloudflared)
~/Tools/ocproxy/ocproxy.sh deps check

# 2. install cloudflared globally if missing (npm -> pnpm -> brew)
#    if none are available, it tells you how to install it manually
~/Tools/ocproxy/ocproxy.sh deps install

# 3. store secrets
~/Tools/ocproxy/ocproxy.sh token set opencode oc_sk_...
~/Tools/ocproxy/ocproxy.sh token set cursor my-cursor-secret
~/Tools/ocproxy/ocproxy.sh token set session auto

# 4. start proxy + cloudflared
~/Tools/ocproxy/ocproxy.sh start --log-level info

# 5. point Cursor to the printed base URL
#    OpenAI API Key   = my-cursor-secret
#    OpenAI Base URL  = https://<tunnel>.trycloudflare.com/openai/v1
```

If `~/.local/bin` is on your PATH, you can just run `ocproxy` instead of
`~/Tools/ocproxy/ocproxy.sh`.

## Commands

```text
ocproxy                       help
ocproxy start [--log-level debug|info|warn|error] [--port N]
              [--no-cloudflared] [--install-deps]
ocproxy stop
ocproxy status
ocproxy logs [--follow] [run-id]
ocproxy token set|get opencode|session|cursor [--reveal]
ocproxy deps check|install      (alias: ocproxy doctor)
```

`start` picks a free port, writes `logs/<run-id>.txt`, starts the proxy in the
background, then starts cloudflared and records the tunnel URL. `stop` kills both.
Restarting `start` creates a new tunnel URL; use `ocproxy status` to see it.

## Notes

- Cursor sometimes sends empty message content during tool loops. `proxy.mjs`
  normalizes `""`/`[]` to `null` for assistant messages (and a single space for
  other roles) before forwarding to OpenCode.
- Free-tier models return `403` outside OpenCode. Use a paid/Go model.
- Go models may require **Global** regions in Console → Privacy.
- Go chat requests need `x-opencode-session`; the proxy injects it from config.
- See `models.md` for Go model IDs, monthly caps, max output tokens, privacy flags,
  and budgeting rules before picking a model in Cursor.
