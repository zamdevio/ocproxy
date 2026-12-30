# Agent handoff — ocproxy (2026-12-31)

You are continuing work on **ocproxy** at `/home/amf/Tools/ocproxy` (Bun monorepo:
`packages/core`, `packages/proxy`, `apps/cli`, `apps/web`; dashboard talks to the CLI
over `/api/*` routes; user-facing docs in `docs/`, internal plans in `maintainer/`).

## Where the work stands

Last batch landed **2026-12-31** as commit `2c53a6f` — receipt
`maintainer/shipped/console-polish-0.md`. It covered:

- Config page: key editor in a dialog, token/provider cards dropped, managed keys
  read-only with `Edit on {page}` redirects.
- Import dry-run: git-style hunk diff (`apps/web/src/lib/diff.ts` + `DiffView.tsx`);
  unknown schema keys detected server-side (`/api/import` returns `unknown`), warned
  in the UI, dropped on import.
- Backup restore preview dialog with the file plan.
- Settings: config export card removed, `formatBytes` (B/KB/MB/GB) disk usage,
  one **Clear data** retention dialog (store + 7d–6mo + loss warnings), inspector
  section with capture switch and Clear traces.
- Inspector header: Clear → **Manage** (routes to Settings retention).
- Toasts: countdown holds on pointer enter/down or focus, restarts on leave.
- Inspector replay: JSON request bodies up to 256 KB (`REPLAY_BODY_LIMIT`) stored
  whole (`replayRequestBody` in `packages/proxy/src/handler.ts`), so replay no
  longer dies with "captured body is truncated or not valid JSON" (BUG-056).
- Free lane: `tools_mode` default changed to `client`; OpenCode free-lane badge on
  the global setting; new `free_lane.harness_prompt` (default `true`) drops the
  OpenCode harness system prompt when off (`buildFreeBody(..., { harness })`).

Everything is verified: biome clean, tsc clean, 95 core / 139 proxy / 455 CLI /
38 web tests green, build + `bun scripts/smoke-artifact.ts` 14/14, live smoke done,
and the primary instance restarted atomically on the new bundle.

## Work order from here (one track at a time)

The canonical order lives in `maintainer/phases/README.md` ("Now" list). Current
order:

1. `storage.md` — slices 0–6 done; open lows BUG-041, BUG-044, BUG-054
   (`maintainer/phases/bugs.md`). BUG-056 is fixed but still listed — verify it on a
   real replay once, then move it to `maintainer/shipped/README.md`.
2. `usage-read.md` — `GET /v1/usage` for API tokens with a new `usage` scope.
3. `console-compact.md` — icon buttons for Refresh and table row actions.
4. `console-tables.md` — shared table + server-backed pagination (Overview tables
   noted in its Deferred list).
5. `console-layout.md` — small-screen layout per sidebar group; its Deferred list
   still has the toast stack cap (max 3, above bottom bar) and Settings card reflow
   from the last batch.
6. `dashboard-cache.md` — shared page cache so navigation reuses payloads.
7. `sweep.md` — route/page contract sweep.
8. `non-chat-passthrough.md`, `provider-presets.md`, `session-affinity.md`,
   `polish.md` — later.

Small tweaks and cleanup live in `maintainer/phases/checklist.md`; open defects in
`maintainer/phases/bugs.md` (next free ID BUG-057). Deferred architecture review
rows are in `maintainer/phases/README.md`.

## Working rules

- One track at a time. Do not start a proposed phase while the current one is open.
- TDD per slice: write the failing test, implement, then run the full gate.
- Gate between slices (must be green before the next slice starts):
  `pnpm exec biome check` (run from repo root), per-package `tsc --noEmit`,
  `bun test` in `packages/core`, `packages/proxy`, `apps/cli`, `apps/web`,
  `pnpm build`, `bun scripts/smoke-artifact.ts`.
- Commit each slice locally. Push only at a natural batch boundary with the gate
  green, then watch the remote workflows.
- Docs move with the work: user-facing pages in `docs/` (dashboard.md,
  configuration.md, endpoints.md, guides/) and receipts in `maintainer/shipped/`
  (add one per landed slice, index it in `maintainer/shipped/README.md`).
- Naming rule: UI copy says **provider**, never "upstream" —
  `apps/cli/src/dashboard-naming.test.ts` enforces it.

## Environment rules (do not break these)

- The **primary instance** runs on port **7410** from `~/.config/ocproxy`. This
  Cursor IDE routes its model traffic through it. Never kill or stop it; the only
  allowed restart is an atomic `ocproxy service restart` after `pnpm build`.
- The **cloudflared tunnel** (oc.zamdev.dev) is live and used in real time. Never
  stop or disable it.
- For isolated smoke tests use a throwaway `OCPROXY_HOME`-style sandbox on port
  7411 (`XDG_CONFIG_HOME/XDG_DATA_HOME/XDG_STATE_HOME/XDG_CACHE_HOME` under
  `/tmp`), run it detached with `setsid`, and delete it afterwards. Note:
  `capture` and `pair token --new` inside a sandbox need `XDG_DATA_HOME` pointed at
  the real `~/.local/share` for the OpenCode identity.
- Config schema: `packages/core/src/config.ts` (zod, `schema_version` 6, managed by
  migrations). Secrets split into `secrets.json` (0600) on write; `***` in exports
  is restored from the current config on import.

Start by reading `maintainer/phases/README.md` and the phase doc for the slice you
pick, confirm the plan in one short message, then begin the slice.
