# Config

- Location: `data/config.json` (XDG: `$XDG_CONFIG_HOME/ocproxy/config.json`), `chmod 600`.
- Env vars override matching fields (PORT, HOST, PROXY_TOKEN, TOOLS_MODE, ...).
- Zod-validated at load; startup fails on invalid config.
- Written through a lock so CLI and UI never race.
