# Bugs

Open defects in code that has already landed. Small features, tweaks, decisions, and
cleanup live in [`checklist.md`](./checklist.md); multi-slice work lives in its own phase
doc ([`README.md`](./README.md)).

## How to use

1. Found a real bug you are not fixing right now? Add an entry under its area with the
   next free ID. IDs are never reused.
2. **blocker** and **high** entries gate the next release. Fix them before any `v*` tag.
   **medium** and **low** ride along with related work or wait for a cleanup pass.
3. Every fix lands with a regression test that fails on the old code.
4. When fixed, delete the entry and add a one-line note to
   [`../shipped/README.md`](../shipped/README.md).
5. If an entry grows into a multi-slice project, move it to its own phase doc and leave
   nothing behind here.

Entries marked **reproduced** were observed running against an isolated home or a fake
upstream. The rest were confirmed by reading the code.

Next free ID: **BUG-056**

```markdown
### BUG-NNN — short title
- **Found:** YYYY-MM-DD · where (file / surface)
- **Severity:** blocker | high | medium | low
- **Repro:** …
- **Notes:** cause and the expected fix
- **Related:** phase doc / checklist item (if any)
```

---

## Security

### BUG-009 — `?token=` sign-in skips the login throttle
- **Found:** 2026-12-29 · `apps/cli/src/commands/ui.ts:448`
- **Severity:** medium
- **Repro:** repeated wrong `?token=` values are never counted by `loginFailures`.
- **Notes:** share the throttle with `POST /login`. Tunnel traffic all arrives from
  loopback, so both throttles (`loginFailures`, `authFailures`) also lock out every remote
  caller at once; key them on the forwarded client address only when the hop is trusted.

### BUG-010 — Custom dashboard token is shown back as its prefix
- **Found:** 2026-12-29 · `apps/cli/src/api/settings.ts`, `apps/cli/src/commands/ui.ts`
- **Severity:** medium
- **Repro:** set a short custom dashboard token; `token_prefix` stores its first 12
  characters and `/api/pair/status` returns them.
- **Notes:** store a prefix only for generated tokens, and enforce a minimum length for
  custom ones. Replacing or removing the dashboard token should also offer to end existing
  sessions.

### BUG-011 — `/api/import` returns the unredacted config
- **Found:** 2026-12-29 · `apps/cli/src/api/data.ts`
- **Severity:** medium
- **Repro:** a dry-run import response contains the full restored config with secrets.
- **Notes:** return only `changed`, `kept`, and `merged`.

### BUG-012 — Redaction misses `previous_token_hash`
- **Found:** 2026-12-29 · `packages/core/src/redact.ts`
- **Severity:** low
- **Repro:** rotate a token with grace and read `/api/config`.
- **Notes:** mask it like `token_hash`.

### BUG-013 — `/api/node-info` publishes hostname and username without auth
- **Found:** 2026-12-29 · `apps/cli/src/server.ts`, `apps/cli/src/nodes/info.ts`
- **Severity:** medium
- **Repro:** `GET /api/node-info` on a public tunnel returns the OS user and hostname.
- **Notes:** require the node token, or return only `host_id` to anonymous callers and
  update `nodes probe` to match.

## Routing and translation

### BUG-041 — Mesh failover hop drops Anthropic headers
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1085`
- **Severity:** low
- **Repro:** the failover hop calls `forwardHeaders(req, 'openai')` for every route.
- **Notes:** pass `route.protocol` like the first hop.

## Inspector

### BUG-053 — Overview traffic chart stays empty
- **Found:** 2026-12-30 · `apps/web/src/pages/Overview.tsx` · dashboard Overview
- **Severity:** medium
- **Repro:** open Overview with 7-day usage present. KPI cards and sparklines show
  traffic; the Traffic over time panel stays blank.
- **Notes:** bar fills use percentage heights inside a wrapper with no used height, so
  the columns collapse. Give the bar track a real height.
- **Related:** [`sweep.md`](./sweep.md) Monitor slice, if that phase is already open.

### BUG-054 — Avg latency is unlabeled TTFB
- **Found:** 2026-12-30 · `packages/proxy/src/handler.ts:1423`, Overview and Usage pages
- **Severity:** low
- **Repro:** a streamed completion can run for many seconds after the first event;
  Overview still averages the time until the provider response started.
- **Notes:** that measurement is the right one ([D5](./checklist.md)). The cards say
  "Avg Latency" / "average", so it reads like full request time. Label it time to
  first response.

### BUG-055 — Inspector Total on streams equals TTFB
- **Found:** 2026-12-30 · `packages/proxy/src/inspector.ts` `captureUpstreamResponse`
- **Severity:** medium
- **Repro:** stream a completion, open the trace timeline. First byte and Total match,
  even when the body took much longer.
- **Notes:** `latency_ms` is set when capture starts and is not rewritten in
  `done`. Set Total when the stream ends.

### BUG-044 — Inspector misses Gemini details and leaks empty media folders
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1310`, `packages/proxy/src/inspector.ts`
- **Severity:** low
- **Repro:** Gemini traces have no prompt, no media, and `streaming: false`; the reply
  parser in `Inspector.tsx` does not read Gemini parts.
- **Notes:** `captureRequestMedia` creates a folder for every chat request even when
  there is no media. Create it on first write.

## CLI and config

### BUG-045 — `--config` is not passed to the background service
- **Found:** 2026-12-29 · `apps/cli/src/service/services.ts:263`, `apps/cli/src/api/hooks.ts`
- **Severity:** medium
- **Repro:** `ocproxy --config other.json service start` starts the service on the
  default config.
- **Notes:** forward `--config` in `startService` and `scheduleServiceRestart`.

### BUG-046 — `pair start` and `pair rotate` ignore the running port
- **Found:** 2026-12-29 · `apps/cli/src/commands/pair.ts:215`
- **Severity:** medium
- **Repro:** start the service with `--port 7450`, then run `pair rotate` with a tailscale
  remote; it restarts on the config port.
- **Notes:** explicit `--port`, then the running record, then config. Also fix the "no
  restart" help text and print a line when pair widens the bind to `0.0.0.0`.
- **Related:** [`console.md`](./console.md)

### BUG-047 — Argument parser swallows positionals and ignores `-q`
- **Found:** 2026-12-29 · `apps/cli/src/args.ts`
- **Severity:** medium
- **Repro:** `ocproxy --json upstream list` treats `upstream` as the value of `--json`;
  `-q` does nothing; `--port=7411` becomes an unknown flag.
- **Notes:** drive parsing from the registry's declared options, support `--flag=value`,
  map `-q`, and remove the workaround in `commands/backup.ts`.

### BUG-048 — Provider CLI flags disagree with their help
- **Found:** 2026-12-29 · `apps/cli/src/registry.ts`, `apps/cli/src/commands/upstream.ts`
- **Severity:** medium
- **Repro:** `--default-model` works but warns as unknown; `upstream probe` shows a
  default of `openai` but requires `--format`; `--requires-session` says it refuses
  requests but nothing does.
- **Notes:** extend the audit in `help.test.ts` to aliased and dynamic flag reads and to
  files outside `commands/`. Bare `upstream probe` silently probes everything.
- **Related:** [`session-affinity.md`](./session-affinity.md)

### BUG-049 — Generic environment variables override and persist config
- **Found:** 2026-12-29 · `packages/core/src/config.ts:284`
- **Severity:** medium
- **Repro:** with `PORT` set in the shell, any config write saves that port.
- **Notes:** use `OCPROXY_`-prefixed names and keep env overrides out of stored config.

### BUG-052 — Provider test ignores custom headers
- **Found:** 2026-12-29 · `apps/cli/src/upstream/control.ts` (`testUpstream`)
- **Severity:** low
- **Repro:** a provider that needs a custom header fails `upstream test` while model
  listing works.
- **Notes:** apply `cfg.headers` and egress like the data plane does.
