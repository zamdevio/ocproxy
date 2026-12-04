# Client tokens

**Status:** shipped

## Goal
Replace the single `cursor_token` with named client tokens.

## Scope
- `token add|list|get|remove|rename NAME [VALUE]`
- Migrate legacy `cursor_token` to client `cursor`
- Auth lookup by incoming Bearer value
- Startup fails with zero clients

## Acceptance
- Two clients can call with different tokens
- Unknown token returns 401
- Legacy config migrates without data loss
