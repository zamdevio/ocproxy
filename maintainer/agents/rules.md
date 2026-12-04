# Rules

1. Do not edit `config.json`, `logs/`, or `run/` in commits; they are gitignored.
2. Never log token values, API keys, or session IDs.
3. `/health` returns only `{"ok":true}`.
4. The proxy must fail to start when no client token is configured.
5. Keep `proxy.mjs` as the only data-plane component.
6. Shell scripts use `set -euo pipefail` and source `lib/*.sh` then `core/style.sh`.
7. One phase per change; update that phase's `focus.md` status.
8. `maintainer/temp/` is for scratch only and is gitignored.
