# Hardening

**Status:** shipped

## Goal
Close the security and robustness gaps found in review before adding features.

## Scope
- `/health` returns only `{"ok": true}` — no session id, no port
- Startup fails when no client token is configured
- Maximum request body size with `413` on overflow
- Strip all hop-by-hop headers before forwarding
- Upstream idle timeout and client-disconnect propagation
- Structured upstream error handling with redaction

## Non-goals
- No config format changes
- No new commands

## Acceptance
- No session id in any HTTP response
- Missing token prevents `start`
- Oversized body returns 413
- Dropped client aborts the upstream request
