# Core layout

**Status:** shipped

## Goal
Split the manager into `core/*.sh` behind a thin `ocproxy.sh` entry.

## Scope
- `core/common.sh`, `config.sh`, `tokens.sh`, `upstreams.sh`, `deps.sh`,
  `process.sh`, `logs.sh`, `models.sh`
- `ocproxy.sh` sources core and dispatches
- `proxy.mjs` stays the only data plane

## Acceptance
- All existing commands behave identically
- `bash -n` passes on every shell file
