# Config

## Locations

One responsibility per directory, resolved in `packages/core/src/paths.ts`:

| Dir | Holds |
|-----|-------|
| `config` | `config.json`, client/admin tokens |
| `data` | `nodes.json`, fingerprint captures, durable catalogs |
| `state` | usage rollups, sessions, service records |
| `cache` | model catalogs and other regenerable files (safe to delete) |
| `logs` | service logs |
| `runtime` | pid/state files, locks, sockets (ephemeral) |

Defaults:

- Linux/XDG: `~/.config`, `~/.local/share`, `~/.local/state`, `~/.cache`,
  with `$XDG_RUNTIME_DIR` for runtime.
- macOS: `~/Library/Application Support`, `~/Library/Caches`, `~/Library/Logs`.
- Windows: `%APPDATA%` for config, `%LOCALAPPDATA%` for data/state/cache/logs.

Overrides: `OCPROXY_HOME` (all), then per-dir env vars
(`OCPROXY_CONFIG_DIR`, `OCPROXY_DATA_DIR`, `OCPROXY_STATE_DIR`,
`OCPROXY_CACHE_DIR`, `OCPROXY_LOG_DIR`, `OCPROXY_RUNTIME_DIR`), then flags.
`OCPROXY_CONFIG` points at a config file directly.

## Behaviour

- `config.json` is `0600` in a `0700` directory.
- Zod-validated at load; startup fails on invalid config.
- Writes are atomic (`tmp` + rename) under a pid lock; stale locks are recovered.
- The CLI and dashboard go through `createConfigStore`, so they never race.
- `ocproxy config get|set|unset|list|path|paths|validate|export` covers the
  file; `--json` on every command.
- Hot reload on mtime change is planned in `phases/config-cli.md`.

## Secrets split (P3.1)

- Plaintext secrets — upstream `api_key`/`session`, legacy client `token`,
  legacy `ui.token`, `proxy_token`, `identity.authorization` — live in a
  `0600` `secrets.json` beside the config file (`packages/core/src/secrets.ts`).
- `loadConfig` overlays the secrets file before validation (schema rules that
  need a client token see the effective config). Overlay rule: the secrets file
  fills unset fields; a plaintext secret still carried in `config.json` wins
  during migration.
- Every store write splits secrets out again, so `config.json` on disk never
  holds them and stays exportable; `config export` redacts unless
  `--include-secrets`. Unsetting a key removes it from the secrets file too.
- Legacy configs keep working untouched; the first write migrates them.
