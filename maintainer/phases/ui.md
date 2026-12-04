# UI

**Status:** shipped

## Goal
Add `ocproxy ui`, a small local dashboard with no CCR dependencies.

## Scope
- Bind `127.0.0.1` only by default
- Manage clients/upstreams/tokens, view logs, model catalog, tunnel URL
- Separate UI token if exposed publicly
- Single-writer lock for config edits

## Acceptance
- `ocproxy ui --port 8787` opens a working local page
- CLI and UI edits do not race
