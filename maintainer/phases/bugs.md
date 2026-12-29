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

Next free ID: **BUG-053**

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

### BUG-001 — Dashboard session cookie is forwarded to providers
- **Found:** 2026-12-29 · `packages/proxy/src/probe/forward-headers.ts`, Playground
- **Severity:** blocker
- **Repro:** reproduced. Send a chat completion from Playground; the provider receives the
  browser's `ocproxy_session` cookie.
- **Notes:** `forwardHeaders` strips only `authorization`, `x-api-key`, and
  `x-goog-api-key`. The session cookie is `Path=/` and Playground's `fetch` sends it by
  default. Strip `cookie` (and other browser-only headers) in `forwardHeaders`, and send
  Playground requests with `credentials: 'omit'`.

### BUG-002 — `?key=` API token is forwarded to providers and nodes
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts` (`usedPath`, mesh hops)
- **Severity:** blocker
- **Repro:** reproduced. A Gemini request authenticated with `?key=` reaches the provider
  with the same query string.
- **Notes:** `url.search` is copied onto native routes, convert routes, and both mesh
  hops. Remove the `key` parameter from every outbound URL.

### BUG-003 — Local control routes trust any loopback caller
- **Found:** 2026-12-29 · `apps/cli/src/commands/ui.ts`, `apps/cli/src/server.ts`
- **Severity:** blocker
- **Repro:** `/api/pair/mint`, `/api/sessions`, `/api/sessions/revoke-all`,
  `revoke-surface`, `revoke-host`, and `DELETE /api/sessions/:id` answer without a session
  whenever the peer is loopback.
- **Notes:** the unified server also reflects any `Origin` in CORS on dashboard routes, so
  a web page open in the user's browser can call these routes and read the result.
  Require a local control secret (stored 0600 next to the service record) for the CLI
  callers in `commands/pair.ts`, `commands/sessions.ts`, and `control/session.ts`, and
  apply CORS only to the data plane, `/health`, and `/api/node-info`.
- **Related:** BUG-006

### BUG-004 — `/api/config/key` exposes and rewrites secrets from remote sessions
- **Found:** 2026-12-29 · `apps/cli/src/api/settings.ts`
- **Severity:** blocker
- **Repro:** reproduced. A remote session reading `GET /api/config/key?key=upstreams`
  gets plaintext API keys.
- **Notes:** the host-level check runs only for non-GET, and the secret-key regex misses
  parent keys (`upstreams`, `clients`, `ui`) and custom headers. Make the whole route
  local-only, as `docs/endpoints.md` already says, and redact responses unless a reveal is
  explicitly requested.
- **Related:** BUG-020

### BUG-005 — Provider and inspector content runs on the dashboard origin
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts` (`outHeaders`),
  `apps/cli/src/api/data.ts` (media route)
- **Severity:** high
- **Repro:** provider responses keep their `content-type` and `set-cookie` headers, and
  inspector media is served inline with the MIME type the sender declared.
- **Notes:** the data plane shares an origin with the dashboard and none of these
  responses carry the dashboard's security headers. Drop `set-cookie` from outbound
  responses, add `content-security-policy: sandbox; default-src 'none'` and
  `x-content-type-options: nosniff` to data-plane and media responses, and serve any
  media type outside a small raster/audio/video allowlist as an attachment.

### BUG-006 — Two different definitions of "local"
- **Found:** 2026-12-29 · `apps/cli/src/api/local.ts`, `apps/cli/src/commands/ui.ts`
- **Severity:** high
- **Repro:** a loopback request with a non-local `Host` and no `x-forwarded-for` is
  treated as a remote surface by `remoteSurface` but as local by `isLocalControl`.
- **Notes:** use one check everywhere: loopback peer, local `Host`, and no forwarding
  headers. `ui.ts` also wraps it twice (`isLocalControl`, `canMint`).

### BUG-007 — Gemini model policy can be bypassed
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:613-632`
- **Severity:** high
- **Repro:** reproduced. With `denied_models: ['bad']`, a request to
  `/models/bad:generateContent` that also carries `"model": "ok"` in the body is allowed.
- **Notes:** on Gemini routes the URL model is authoritative. Also enforce the policy
  after alias stripping (`name/model`, `name-model`) and when the body is not parsed as
  JSON.

### BUG-008 — `catalog_url` sends every provider's credentials to one host
- **Found:** 2026-12-29 · `packages/proxy/src/upstreams/shared.ts` (`modelsAt`), Settings
- **Severity:** high
- **Repro:** set Catalog URL in Settings; each provider's model fetch goes to that URL
  with that provider's API key and custom headers.
- **Notes:** remove the global override or make it per provider. `updateSettings` does not
  validate it as a URL either.
- **Related:** checklist cleanup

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

## Dashboard API

### BUG-014 — Every dashboard POST loses its request body
- **Found:** 2026-12-29 · `apps/cli/src/api/settings.ts:27`
- **Severity:** blocker
- **Repro:** reproduced. `POST /api/failover` ignores the body and reports success;
  `POST /api/tokens` fails. This is also the Tunnel page failure described in
  [`sweep.md`](./sweep.md).
- **Notes:** `handleSettingsApi` reads the body of every POST and DELETE before
  `handleApi` runs. Read it only on routes that module owns. `readBody` in `api/util.ts`
  should reject malformed or already-consumed bodies with 400 instead of returning `{}`.
  Add tests that go through `createUnifiedHandler`; today no test calls
  `createDashboardHandler`.
- **Related:** [`sweep.md`](./sweep.md)

### BUG-015 — Service stop and restart from the dashboard are broken
- **Found:** 2026-12-29 · `apps/cli/src/api/index.ts:48-56`, `apps/web/src/pages/Overview.tsx`
- **Severity:** high
- **Repro:** Restart on Overview stops the proxy and never starts it again.
- **Notes:** `stopService` and `serviceStatus` are CLI printers that return `void`, so the
  response body is empty and stop kills the process before replying. Use
  `scheduleServiceRestart` for restart, reply before stopping, and drop `start` (the
  dashboard cannot be reached while stopped). Update the Overview confirm text.
- **Related:** BUG-045

### BUG-016 — Remote Overview and Playground fail on `/api/config`
- **Found:** 2026-12-29 · `apps/web/src/pages/Overview.tsx:33`, `Playground.tsx:155`
- **Severity:** high
- **Repro:** open the dashboard over a tunnel; Overview shows "raw config is local-only".
- **Notes:** read tokens from `listTokens` and expose the reload error on `/api/status`.
  `POST /api/config` also falls through to the duplicate handler in `api/config.ts`,
  which skips the local-only check; keep one handler.

### BUG-017 — Inspector clear is not local-only and leaves media on disk
- **Found:** 2026-12-29 · `apps/cli/src/api/data.ts`, `apps/cli/src/inspector/replay.ts`
- **Severity:** medium
- **Repro:** clear the inspector; `data/inspector-media/<traceId>/` stays.
- **Notes:** `clearTraces` calls `unlinkSync` on directories. Add a directory removal to
  the fs port, use it here and in trace rotation, and apply the local-only rule that
  `docs/endpoints.md` documents.

### BUG-018 — Unknown API routes return 405
- **Found:** 2026-12-29 · `apps/cli/src/api/index.ts` (`handlePolicies`)
- **Severity:** low
- **Repro:** `GET /api/nope` returns `405 method not allowed`.
- **Notes:** return 404 for unknown paths so the web client's not-implemented notice
  works. `api/config.ts` routes also answer any method.

### BUG-019 — Dashboard fonts are corrupted
- **Found:** 2026-12-29 · `apps/cli/src/commands/ui.ts:659`
- **Severity:** high
- **Repro:** every static asset is read with `readText`, which mangles the Inter `.woff2`
  files, and the result is cached as immutable.
- **Notes:** serve binary assets with `readBinary`. Add `.txt` to `CONTENT_TYPES` for
  `robots.txt`.

### BUG-020 — Config page can overwrite secrets and cannot unset arrays
- **Found:** 2026-12-29 · `apps/web/src/pages/Config.tsx`, `packages/core/src/config/store.ts`
- **Severity:** medium
- **Repro:** save a redacted custom header and `***` is stored; save an untouched secret
  field and an empty string is stored; unsetting `cors_origins` or `rules` does nothing.
- **Notes:** refuse `***` and blank secret writes in `setConfigKey`, and fix `deleteAt`
  (it tests the value being deleted instead of its parent). Dotted token or provider
  names cannot be addressed by `splitPath`. A broken config also hides the whole page
  because `validateConfig` fails inside the same `Promise.all`.

### BUG-021 — Config import drops failover settings
- **Found:** 2026-12-29 · `apps/cli/src/config/import.ts`
- **Severity:** medium
- **Repro:** import any config; `failover` is reset to defaults.
- **Notes:** leftover from when failover lived in `data/failover.json`. Keep
  `parsed.data.failover`.

### BUG-022 — Auto-refresh wipes unsaved form edits
- **Found:** 2026-12-29 · `Settings.tsx`, `Failover.tsx`, `Context.tsx`
- **Severity:** medium
- **Repro:** edit a field and wait 30 seconds; the soft reload resets the form.
- **Notes:** skip form resets while the form is dirty.

### BUG-023 — Some dashboard actions fail silently
- **Found:** 2026-12-29 · `Sessions.tsx`, `Settings.tsx`
- **Severity:** low
- **Repro:** the confirm handlers that call `void api.….then(…)` have no error path.
- **Notes:** catch and toast the error.

### BUG-024 — Policies weight field is ignored
- **Found:** 2026-12-29 · `apps/web/src/pages/Policies.tsx`, `apps/cli/src/api/upstreams.ts:120`
- **Severity:** low
- **Repro:** set an upstream weight; the save succeeds and nothing is stored.
- **Notes:** weight no longer exists in config. Remove the field, the column, and the
  `--weight 2` example in `apps/cli/src/help.ts`.

### BUG-025 — `/api/models` lists stale and phantom providers
- **Found:** 2026-12-29 · `apps/cli/src/api/config.ts`
- **Severity:** low
- **Repro:** after opening Models, `/api/models` includes `info-<name>` entries and
  entries for removed providers.
- **Notes:** iterate configured providers and read each one's cache file.

## Routing and translation

### BUG-026 — Upgrading from 0.4.0 stops all traffic
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:820`, `packages/core/src/migrations.ts`
- **Severity:** blocker
- **Repro:** reproduced. Any provider without a passed format returns
  `400 no usable upstream format`. New providers added without probing fail the same way.
- **Notes:** no migration seeds formats. Let a provider with no declared formats pass its
  adapter's native wire through, or seed that format on migration and on create.
  `packages/proxy/src/integration.test.ts:63` injects a passed format for `opencode-free`
  and hides this.
- **Related:** [`provider-presets.md`](./provider-presets.md)

### BUG-027 — Format probes do not match real traffic
- **Found:** 2026-12-29 · `packages/proxy/src/probe/format.ts`, `apps/cli/src/control/translation.ts`
- **Severity:** blocker
- **Repro:** probe an OpenAI provider with no model; it sends `gemini-2.5-flash`.
- **Notes:** the probe builds its own URL and auth, ignores custom headers, egress, and
  adapter auth (`opencode-free` identity), and uses `x-api-key` where real traffic sends
  `Bearer`. `catalogModel` reads a config field that does not exist. A 1-token budget can
  return an empty completion and fail a working provider. Build the probe from the same
  adapter path as `attemptUpstream`, pick the model from the cached catalog or a
  per-format default, and accept a valid finish without text. `probeUpstreamsForRefresh`
  skips providers with no formats, probes disabled ones, and records no audit entry.
- **Related:** BUG-028, BUG-029

### BUG-028 — Editing formats erases passed probes
- **Found:** 2026-12-29 · `apps/cli/src/upstream/control.ts:129`, `UpstreamEdit.tsx`
- **Severity:** high
- **Repro:** add a second format in the edit dialog and save; the already passed format
  goes back to `untested`.
- **Notes:** keep existing verdicts for formats that stay declared. Probing while a new
  base URL or key is typed but unsaved tests the old endpoint. `upstream set --formats
  openai:passed` silently stores `untested`, while `add` accepts it.

### BUG-029 — Cross-format URL and auth are wrong
- **Found:** 2026-12-29 · `packages/proxy/src/upstreams/index.ts`
- **Severity:** high
- **Repro:** reproduced. OpenAI to Gemini on an `openai-compatible` provider goes to
  `/v1beta/models/:generateContent` with `Bearer` auth. OpenAI to Anthropic on the same
  type sends no `anthropic-version`. Streaming to OpenAI on an `anthropic` provider adds
  `?stream=1`. A native `/v1/messages/count_tokens` on a non-Anthropic type is rewritten
  to `/v1/messages`.
- **Notes:** the wrapper ignores `incomingPath` and uses `default_model`. Use the path the
  handler already built, and choose auth and protocol headers from the target format.
  Drop the client query string on convert routes (`?alt=sse` leaks onto OpenAI).

### BUG-030 — Gemini URL model prefixes are not stripped
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts`, `packages/proxy/src/translate/gemini.ts`
- **Severity:** high
- **Repro:** reproduced. Native `/models/g:m1:generateContent` forwards `g:m1`; converting
  the same request to Anthropic sends model `g`.
- **Notes:** rewrite the URL model with `resolvedModel` on native routes and pass
  `resolvedModel` into decoding. Converted Gemini bodies also carry a stray `model` field.

### BUG-031 — Gemini streams drop middle chunks
- **Found:** 2026-12-29 · `packages/proxy/src/translate/gemini.ts:215`
- **Severity:** high
- **Repro:** reproduced. A three-chunk stream reaches a Gemini client with only the first
  and last chunks.
- **Notes:** emit `candidates` on every chunk and add a three-chunk test.

### BUG-032 — Translated streams are fully buffered
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1341`
- **Severity:** medium
- **Repro:** a streaming request on a convert route shows nothing until the provider
  finishes.
- **Notes:** translate SSE incrementally. Translated error responses are not recorded in
  the inspector.

### BUG-033 — Free-lane shaping runs before translation
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:791`
- **Severity:** high
- **Repro:** reproduced. An Anthropic request to `opencode-free` is shaped as OpenAI and
  then translated, and a non-streaming client gets SSE back. A Gemini request skips
  shaping entirely.
- **Notes:** translate to OpenAI first, then shape, then aggregate or re-encode.

### BUG-034 — Provider `id` prefix is advertised but not honored
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts` (`resolveUpstream`)
- **Severity:** high
- **Repro:** reproduced. For provider `my-prov` with id `myprov`, `myprov:m` fails with
  "Model not found" while `my-prov:m` works.
- **Notes:** accept both `id` and name as the prefix.

### BUG-035 — Proxy cannot read Gemini model catalogs
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts` (`loadModelIds`)
- **Severity:** high
- **Repro:** a `google` provider lists no models and cannot be matched by model name.
- **Notes:** share the parser from `apps/cli/src/commands/models.ts`. Legacy array caches
  never expire.

### BUG-036 — Failover settings are ignored by the proxy
- **Found:** 2026-12-29 · `packages/proxy/src/failover.ts`
- **Severity:** high
- **Repro:** reproduced. `failover.enabled: false` in `config.json` still reads as enabled.
- **Notes:** `loadConfig` is called on the config directory. Use `config.failover` from
  the handler's loaded config. Failover candidates are also not checked for the target
  format.

### BUG-037 — Allow and deny model globs are matched literally
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:630`
- **Severity:** high
- **Repro:** `--deny 'gpt-*'` blocks nothing.
- **Notes:** CLI help and the Tokens page both say globs. Use `globMatch`, and filter
  `/v1/models` with the same rule.

### BUG-038 — Output-token limit writes the wrong field on Anthropic and Gemini
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:732`
- **Severity:** medium
- **Repro:** reproduced. A `max_output_tokens` rule adds `max_completion_tokens` to
  Anthropic and Gemini bodies.
- **Notes:** write `max_tokens` for Anthropic and `generationConfig.maxOutputTokens` for
  Gemini. Context trimming also only sees `messages`.

### BUG-039 — Two alternative formats make a request unroutable
- **Found:** 2026-12-29 · `packages/proxy/src/translate/index.ts` (`selectFormat`)
- **Severity:** medium
- **Repro:** a provider with OpenAI and Anthropic passed refuses Gemini clients.
- **Notes:** pick deterministically (the adapter's native wire, else a fixed order).

### BUG-040 — Browser CORS rejects Anthropic and Gemini SDK headers
- **Found:** 2026-12-29 · `apps/cli/src/server.ts`, `packages/proxy/src/handler.ts`
- **Severity:** medium
- **Repro:** preflight does not allow `x-goog-api-key`, `anthropic-version`, or
  `anthropic-beta`.
- **Notes:** keep one CORS implementation. The server copy overwrites the proxy's
  `x-ocproxy-reason` exposure.

### BUG-041 — Mesh failover hop drops Anthropic headers
- **Found:** 2026-12-29 · `packages/proxy/src/handler.ts:1085`
- **Severity:** low
- **Repro:** the failover hop calls `forwardHeaders(req, 'openai')` for every route.
- **Notes:** pass `route.protocol` like the first hop.

### BUG-042 — Token view always reports no formats
- **Found:** 2026-12-29 · `apps/cli/src/control/token.ts:95`
- **Severity:** medium
- **Repro:** `formats` on every token is `[]`.
- **Notes:** `clientFormats` is given an empty `upstreams` map. Pass the real config and
  show the result on the Tokens page.

## Inspector

### BUG-043 — Replay ignores the request format
- **Found:** 2026-12-29 · `apps/cli/src/inspector/replay.ts`
- **Severity:** medium
- **Repro:** replaying a `/gemini/v1beta/...` or `/<provider>/v1/...` trace keeps the
  prefix in the provider URL; translated traces are replayed in the client format.
- **Notes:** reuse route parsing and format selection, and go through egress.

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

### BUG-050 — Removed config keys come back from schema defaults
- **Found:** 2026-12-29 · `packages/core/src/config.ts`
- **Severity:** low
- **Repro:** a config that had `nodes` or `expose` gets the defaults re-added after
  migration 4→5.
- **Notes:** drop `nodes`, `expose`, `ui.port`, and `proxy_token` from the schema with a
  migration.

### BUG-051 — Windows CI fails on a hardcoded `/tmp` path
- **Found:** 2026-12-29 · `apps/cli/src/control/translation.test.ts:378`
- **Severity:** blocker
- **Repro:** reproduced on CI for `54492cf`: `ENOENT /tmp/ocproxy-probe-refresh.json`.
- **Notes:** use a temp directory from `os.tmpdir()`.

### BUG-052 — Provider test ignores custom headers
- **Found:** 2026-12-29 · `apps/cli/src/upstream/control.ts` (`testUpstream`)
- **Severity:** low
- **Repro:** a provider that needs a custom header fails `upstream test` while model
  listing works.
- **Notes:** apply `cfg.headers` and egress like the data plane does.
