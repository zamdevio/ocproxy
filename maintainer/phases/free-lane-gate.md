# Phase — Free-lane gate rejections (done)

**Status: DONE (2026-12-28) — scope 1, 2, 4, 5, 6 shipped; cross-type fallback (3) decided
not to build.** The `free-gate-tools` label and per-client `tools_mode` are the answer.
Revisit only if protocol translation makes a cross-wire fallback cheap.

## Done (2026-12-28)

- `packages/proxy/src/free-lane/gate.ts`: a `429 FreeUsageLimitError` on a request with
  client tools merged is a gate rejection (`free-gate-tools`). Without client tools it
  keeps today's meaning (may be real per-IP quota, so egress/failover still walk).
- Gate rejections stop the egress walk and same-type failover, set no egress cooldown,
  and mesh hops honor a node's `x-ocproxy-reason` (no node cooldown).
- Client sees the upstream body unchanged plus `x-ocproxy-reason: free-gate-tools`
  (exposed via CORS). Audit `warn` with the merged counts; usage `reason` +
  `rejected` totals (`ocproxy usage` "gate" column); trace `reason` + `tools`
  {total, client}; inspector "gate" badge, filter, and hint.
- Per-client `tools_mode` (`ocproxy policy client NAME --tools-mode
  merge|template|client|default`, Policies page select).
- Live probe through the repo build: plain 200; 18 Cursor tools in merge → 429
  labelled; same tools with client `tools_mode: template` → 200.

Scope 3 (cross-type fallback) was decided against on 2026-12-28; open questions below are kept for history.

---

Original plan (measured 2026-12-28):

Durable map: [`../systems/impersonation.md`](../systems/impersonation.md). Receipt for the
current lane: [`../shipped/free-lane.md`](../shipped/free-lane.md).

## Why

Some clients get `429 FreeUsageLimitError` on `opencode-free` (`big-pickle` and others)
while the OpenCode CLI, the dashboard playground, and other ocproxy clients keep working.
The 429 is not quota and not context size. It is the gate rejecting the request body.

### Evidence

From `usage/*.jsonl` + `logs/proxy.jsonl` (2026-12-09 → 2026-12-27, `big-pickle`):

| Client | 200 | 429 | Notes |
|--------|-----|-----|-------|
| `Grok Bot` | 382 | 2 | median rewritten body 113 KB |
| `deepseek-harness` | 227 | 13 | median 465 KB, max 902 KB |
| `artex` | 14 | 36 | the *same* 112,136-byte body retried 36× in 2 min, 429 every time |
| `cursor` | 2 | 6 | 27 KB bodies 200, 120 KB body 429 — interleaved within one minute |

Size is ruled out (large bodies pass for other clients). Time-based rate limiting is
ruled out (cursor alternates 200/429 by body within the same minute). Identical body →
identical verdict.

Controlled A/B through the running proxy (temporary token, `big-pickle`, stream:false,
4 s spacing):

| Probe | Result |
|-------|--------|
| plain system + user | 200 |
| 91 KB neutral system prompt | 200 |
| Cursor identity system prompt ("You operate in Cursor…") | 200 |
| Cursor identity + 91 KB | 200 |
| 1 foreign tool (`codebase_search`) | 200 |
| 3 tools with OpenCode names (`read`, `grep`, `shell`) | 200 |
| 18 generic foreign names (`tool_0`…`tool_17`) | 200 |
| 6 Cursor tool names (`todo_write` … `glob_file_search`) | 200 |
| 12 Cursor tool names | 200 |
| **15 Cursor tool names** | **429** (~640 ms, `FreeUsageLimitError`) |
| **18 Cursor tool names** | **429** |

Conclusion: the gate scores the **merged tool roster**. With `tools_mode: merge` the
caller's tools are appended after the CLI template, and a roster that looks like another
agent's (Cursor's) is rejected; count alone and the system prompt alone are not enough.
The exact rule is upstream-private and can change. Treat it as a classifier, not a
threshold.

### Current handling makes it worse

- **Template fallback skips 429.** `handler.ts` retries with `FREE_TEMPLATE.tools` only
  on 400/403 (`freeLaneMergedTools && (status === 400 || 403)`). The gate answers 429.
- **No cross-type failover.** Failover candidates are filtered to the same upstream type
  (`handler.ts`, `candidates … type === upstreamType`). `cursor`/`artex` also hold
  `Venice`, but a free-lane rejection can never reach it. The audit still logs
  `failed over after 429` with nothing to fail over to.
- **Rejections are booked as rate limits.** The egress loop sets `coolingUntil` and
  `n429++` on every 429 and moves on to the *next egress with the same doomed body*;
  mesh hops `markMeshInstanceCooldown` on 429. A content rejection multiplies upstream
  calls by the egress/node count and cools healthy exits for `EGRESS_COOLDOWN_MS`.
- **Inspector loses the evidence.** Failing traces are recorded, but the 200-line ring
  rolled them out within days; there is no filter or pin for gate rejections.

## Scope

1. **Classify the 429.** Parse the upstream error body: `FreeUsageLimitError` (and any
   sibling types found) = *gate rejection*; everything else keeps today's 429 meaning.
   Carry the class through audit, usage, inspector, and failover decisions.
2. **Don't burn exits on a rejection.** A gate rejection stops the egress walk and the
   mesh node walk for that request; no egress/node cooldown, no `n429` increment.
3. **Cross-type fallback for gate rejections** (opt-in per client or global): when the
   client lists another upstream that can serve a requested model alias, try it once.
   Model mapping is the hard part — see open questions.
4. **Visibility.** Inspector badge + filter for "gate rejected", the tool count / names
   that were merged, and a short hint ("client tool roster rejected by the free gate").
   `usage` and dashboard show rejections separately from real 429s.
5. **Clear client error.** Return the upstream 429 body unchanged (clients key on it) plus
   an `x-ocproxy-reason: free-gate-tools` header; no silent body rewrite.
6. **Per-client `tools_mode`.** Today it is global (`config.tools_mode`). Allow the
   client token to override (`template` for chat-only clients, `merge` default).

## Not doing

- **Tool-name obfuscation / roster laundering** (renaming Cursor tools to OpenCode names,
  splitting rosters, padding to dodge the classifier). That is actively defeating
  OpenCode's abuse detection, an arms race the lane can't win, and it breaks client tool
  calls on the response side. Documented here so the idea isn't re-litigated.
- Retrying the same rejected body (it is deterministic; retries only add gate-visible
  traffic).
- Dropping client tools silently in `merge` mode: agentic clients (Cursor, Claude Code)
  would get answers that can't call their tools.

## Affected

- `packages/proxy/src/handler.ts` — egress loop, failover candidate filter, template
  retry condition, audit/usage fields.
- `packages/proxy/src/failover.ts` — `shouldFailOver` needs the rejection class.
- `packages/proxy/src/free-lane/body.ts` — per-client `tools_mode`.
- `packages/proxy/src/inspector.ts` — rejection class on `TraceRecord`.
- `packages/core/src/config.ts` — client-level `tools_mode` (schema change; needs
  migration note).
- `apps/web` inspector + usage pages; `ocproxy inspector` / `usage` CLI output.
- Docs: `docs/guides/tokens.md` (free lane caveats), `systems/impersonation.md`.

## Risks

- The classifier is upstream-private. Any rule we infer is a snapshot; tests must not
  hard-code "15 tools fails".
- Cross-type fallback changes which provider (and cost) serves a request. It must be
  explicit, audited, and off by default.
- ToS: the lane already carries a disclaimer; this phase must not widen what it spoofs.

## Testing

- Unit: error-body classifier (gate vs quota vs unknown 429), egress walk stops on
  rejection, failover filter with cross-type opt-in.
- Integration (mock upstream): merged roster → 429 `FreeUsageLimitError` → no egress
  cooldown, one fallback attempt when enabled, correct audit/usage/trace fields.
- Live smoke (manual, few requests, spaced): Cursor-shaped roster reproduces the
  rejection and surfaces the new hint; OpenCode-shaped request still 200.

## Done when (implementation)

- A gate rejection is labelled as such everywhere it appears (audit, usage, inspector,
  response header) and never cools an egress or node.
- Opt-in cross-type fallback works for at least one configured pair and is audited.
- Per-client `tools_mode` exists with docs and a help snapshot.
- `systems/impersonation.md` records the tool-roster finding.

## Open questions

1. Cross-type fallback model mapping: explicit per-client map (`big-pickle → venice/…`),
   a policy rule, or "same model id if the fallback advertises it" only?
2. Should gate rejections count against the client's rate limit / quota?
3. Keep the 200-line inspector ring, or pin rejected traces separately (count cap)?
