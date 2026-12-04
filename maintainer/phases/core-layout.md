# Core layout

**Status:** shipped

## Goal
Split the manager into `core/*.sh` behind a thin `ocproxy.sh` entry.

## Scope
- `lib/` for shared helpers (globals, format, lock, util, json)
- `core/` for command modules and `style.sh`
- `ocproxy.sh` sources core and dispatches
- `proxy.mjs` stays the only data plane

## Acceptance
- All existing commands behave identically
- `bash -n` passes on every shell file
