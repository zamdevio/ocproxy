# Models discovery

**Status:** shipped

## Goal
Add `ocproxy models` backed by live upstream catalogs.

## Scope
- Fetch `<base_url>/v1/models` per upstream type
- Cache with TTL and `--refresh`
- Table and `--json` output
- Link to curated `models.md`

## Acceptance
- `ocproxy models` works without exposing the API key
- `ocproxy models --json` is parseable
