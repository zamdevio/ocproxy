# AGENTS.md

Guide for AI coding agents (and humans in a hurry) working in this repo.
Internal handoff state: [`maintainer/HANDOFF.md`](maintainer/HANDOFF.md) — read
that first for where the work stands; it carries a freshness anchor (last commit
hash) so you can tell instantly whether it is stale.

## What this is

**ocproxy** — a local-first LLM proxy gateway. One Bun binary (`ocproxy`) runs a
single-port server that fronts many model providers (OpenAI, Anthropic, Gemini
wire formats, translated between on the fly), authenticates clients with named
tokens, tracks usage, enforces policies/limits, and can be exposed over
Cloudflare tunnels or Tailscale. Ships with a web dashboard served by the same
process.

## Monorepo layout (pnpm workspace, Bun runtime)

| Path | Package | Role |
|------|---------|------|
| `packages/core` | `@ocproxy/core` | Config (zod + schema migrations), paths, logger, errors, runtime ports. Runtime-agnostic: code imports ports, never `node:*`/`bun:*` directly — adapters live in `runtime/bun/`. |
| `packages/proxy` | `@ocproxy/proxy` | Data plane: request handler, provider adapters (`upstreams/`), protocol translation (Anthropic ⇄ OpenAI ⇄ Gemini), format probes, free-lane impersonation. |
| `apps/cli` | `@zamdevio/ocproxy` (published, bin `ocproxy`) | CLI commands + unified server. Thin composition root; business logic belongs in packages. Hosts `/api/*` routes consumed by the dashboard. |
| `apps/web` | `@ocproxy/web` | Vite + React + TS dashboard (private). Talks only to `/api/*`. |
| `apps/docs` | docs site | Mirrors `docs/`. |
| `docs/` | — | User-facing documentation. |
| `maintainer/` | — | Contributor docs: phase plans, shipped receipts, systems maps, agent guides. |
| `scripts/` | — | Installers + release tooling. |

## Commands

```bash
pnpm install                 # workspace deps (pnpm owns installs; never bun install)
pnpm build                   # build every workspace project
pnpm dev                     # run the CLI from source
pnpm exec biome check .      # lint + format (biome; also --write to fix)
bun test                     # per package dir: packages/core, packages/proxy, apps/cli, apps/web
pnpm exec tsc --noEmit       # per package dir, typecheck
bun scripts/smoke-artifact.ts  # built-CLI smoke, part of the release gate
```

Full pre-land gate (all must be green before a slice is done):
biome → knip → `madge:circular` → expgov export checks → typecheck → tests →
build → smoke artifact. See `maintainer/phases/README.md`.

## Conventions that get enforced (don't fight them)

- **Runtime isolation**: package code goes through
  `packages/core/src/runtime/` ports. New IO? Extend a port + adapter, don't
  import `Bun.*` or `node:*` outside `runtime/bun/`.
- **Vocabulary**: UI copy and API docs say **provider**, never "upstream" —
  `apps/cli/src/dashboard-naming.test.ts` scans the web source and fails on
  violations.
- **UI contract tests** pin structural choices (which pages use `DataTable`,
  which use card grids, `RowMenu` menus, accessible names). Changing a page's
  structure means updating its chrome test in the same commit — that's intended
  friction.
- **Conventional commits** (`feat:`, `fix:`, `docs:`, `chore:`, `refactor:`,
  `test:`), roughly one logical slice per commit. Scope hints like
  `feat(web,cli):` are welcome.
- **Config is zod-schema'd with migrations** (`packages/core/src/config.ts`,
  `schema_version` 7 currently). Never bump the version without a migration;
  imports reject unknown keys by design.
- **Secrets discipline**: keys/headers are write-only through the API
  (`has_api_key` booleans, `***` placeholders round-trip on export/import);
  secrets live in `secrets.json` (0600). Nothing secret in logs;
  `/health` returns only `{"ok":true}`.
- **Free lane is second-class**: the built-in `opencode-free` provider is
  opt-in, never a default, and can be disabled but not removed.
- No `.sh` scripts in the runtime path (installers under `scripts/` are the
  exception). No new runtime dependencies without discussion.

## Working here as an agent

1. Read `maintainer/HANDOFF.md` → `maintainer/phases/README.md` → the phase doc
   for your slice. State the plan in one message, then execute.
2. One track at a time; TDD per slice (failing test first).
3. Docs move with code: user-facing changes update `docs/`, completed phases
   get a receipt in `maintainer/shipped/` (one file per area).
4. Durable architectural knowledge goes in `maintainer/systems/`.
5. A `v*` git tag triggers the release workflow (npm + GitHub release). Never
   tag without being asked.

## Live-environment cautions (this checkout often runs on the operator's box)

- A **production instance** usually runs on port **7410** and actively serves an
  IDE. Do not stop/kill it; restarts are `ocproxy service restart` only, after a
  successful build.
- A **Cloudflare tunnel** may be live (oc.zamdev.dev). Do not stop it.
- Integration/smoke experiments go in a throwaway sandbox: dedicated
  `XDG_CONFIG_HOME`/`XDG_DATA_HOME`/`XDG_STATE_HOME`/`XDG_CACHE_HOME` under
  `/tmp`, port 7411, detached, deleted afterward.

More detail: `maintainer/agents/architecture.md` (topology + product rules),
`maintainer/agents/rules.md` (hard constraints), `maintainer/agents/git.md`
(commit norms), `docs/` (user-visible behavior).
