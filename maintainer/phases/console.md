# Phase — Console

**Status: DONE.** Receipt: [`../shipped/console-close.md`](../shipped/console-close.md).
Merged on 2026-12-29 from the dashboard-config and console-ui
phases. The original designs are kept in
[`../shipped/dashboard-config.md`](../shipped/dashboard-config.md) and
[`../shipped/console-ui.md`](../shipped/console-ui.md).

## Goal

One console where everything the CLI can do is manageable in the browser, through the
same control layer and under the same names, with a consistent OpenCode Console look.
Someone who never opens a terminal can run ocproxy end to end.

## What has landed

| Work | Receipt |
|------|---------|
| Broken controls | [`dashboard-config-0`](../shipped/dashboard-config-0.md) |
| API token naming | [`dashboard-config-1`](../shipped/dashboard-config-1.md) |
| Tokens | [`dashboard-config-2`](../shipped/dashboard-config-2.md) |
| Providers | [`dashboard-config-3`](../shipped/dashboard-config-3.md) |
| Policies and context | [`dashboard-config-4`](../shipped/dashboard-config-4.md) |
| Nodes and egress | [`dashboard-config-5`](../shipped/dashboard-config-5.md) |
| Console restyle | [`console-ui`](../shipped/console-ui.md) (`b7544e9`) |

The settings, sessions, pairing, service, and data work also landed in code (`ce1895e`,
`5fc7c86`, `fa5e436`, `9b04b4b`, `77fd2d7`) but has no receipt yet. Slice 1 below
finishes it.

## Rules

- **Three layers together.** A change lands in the CLI command, the API, and the
  dashboard in the same slice. Writes go through a control module (`apps/cli/src/control/`,
  `upstream/control.ts`, `tunnel/control.ts`, or a core function) that throws
  `ControlError` and never prints. The CLI calls it through `controlOrFail`; the API maps
  `ControlError` to 400 or 404.
- **Parity both ways.** A dashboard feature the CLI lacks gets a CLI command.
- **One API module per area** in `apps/cli/src/api/`, dispatched by path prefix from
  `api/index.ts`.
- **Page-level choices get one control.** Picking one item out of a list is a single
  header button that opens a chooser. Rows keep only actions about that row.
- **Host-level actions stay local-only.** Over a tunnel or tailnet the dashboard shows
  them disabled with the reason.
- **Every UI control has a mock** in `apps/web/src/api/mock/`.
- **Verify through the real server.** Unit tests, a test through `createUnifiedHandler`,
  then the rebuilt CLI on an isolated `OCPROXY_HOME` and a spare port, plus a browser pass
  on the changed page. Every `service` and `pair` command in that test must carry the
  same `OCPROXY_HOME`.
- **Pin the working directory** for batch edits over file globs.

## Design

Token values come from the OpenCode Console design system (`packages/ui` in
`sst/opencode`, `src/styles/theme.css` and `base.css`), adapted to ocproxy's variable
names. No CSS is copied wholesale.

| ocproxy var | dark value | light value | OC-2 name |
|-------------|------------|-------------|-----------|
| `--bg` | `#101010` | `#f8f8f8` | `--background-base` |
| `--surface` | `#1c1c1c` | `#fcfcfc` | raised surfaces / inputs |
| `--surface-2` | `rgba(255,255,255,.059)` | `#f3f3f3` | `--background-weak` |
| `--ink` | `rgba(255,255,255,.936)` | `#171717` | `--text-strong` |
| `--muted` | `rgba(255,255,255,.494)` | `#666666` | icon-base / text-base; light value darkened from `#6f6f6f` so 12px muted copy clears AA on `--surface-2` |
| `--rule` | `#282828` | `#e5e5e5` | `--border-weak-base` |
| `--rule-strong` | `rgba(255,255,255,.195)` | `rgba(11,6,0,.162)` | `--border-base` |
| `--accent` | `#9dbefe` | `#034cff` | selected/interactive |
| `--live` / `--danger` / `--warn` | `#12c905` / `#fc533a` / `#f5b238` | `#2dba26` / `#ed4831` / `#95671b` | success / critical / warning |
| `--hover-fill` | `rgba(255,255,255,.039)` | `rgba(0,0,0,.031)` | `--button-secondary-hover` |
| `--btn-primary-bg/ink` | `#ededed` / `#171717` | `#171717` / `#fcfcfc` | inverted primary button |

Inter Variable is self-hosted through `@fontsource-variable/inter`, at weights 440, 530,
560, and 670. Mono is only for code and IDs. Content cards use a 12px radius, lists and
tables 8px, and code insets 4–6px.

## Slices

### 1. Finish configuration parity

Fix the dashboard entries in [`bugs.md`](./bugs.md) first, starting with BUG-014.

- [x] Settings: add `ui.expose` to the form and a CLI `settings show|set` over
      `control/settings.ts`.
- [x] Sessions: add revoke-all to the page.
- [x] Pairing: one control module for the dashboard token, shared by `pair token` and
      `/api/pair/token`. Allow clearing the token from the page.
- [x] Service: working stop and restart from Overview (BUG-015).
- [x] Tunnel: "create and use" in one step, and cloudflared install as a local-only
      action.
- [x] Move tunnel list/create and tailscale serve reset into their control modules.
- [x] Config page: safe key edits (BUG-004, BUG-020).
- [x] Remove the remaining dead config keys (BUG-050) and `/api/expose`.
- [x] Show local-only controls disabled on remote surfaces (Overview service buttons,
      Settings autostart and import/export, Tunnel, Inspector replay and clear). Only
      Tailscale does this today.
- [x] Write the parity table in `systems/dashboard.md`: every CLI operation → API route →
      dashboard control → control module.

### 2. Provider naming

Apply decision D1 from [`checklist.md`](./checklist.md) across the CLI, API, dashboard,
and docs. Receipt: [`../shipped/console-2.md`](../shipped/console-2.md).

### 3. Final UI pass

Receipt: [`../shipped/console-3.md`](../shipped/console-3.md).

- [x] Shared page-header block (H1 20px/670 and a one-line muted description) on every
      view.
- [x] Restyle the login page in `apps/cli/src/commands/ui.ts` to the console tokens and
      Inter, and add its favicon and an `apple-touch-icon`.
- [x] Update the anti-flash colors in `ui.ts` (`stampTheme`) and `apps/web/public/theme.js`,
      which still use `#0E0F12` and `#FAF9F5`.
- [x] Consistent table row padding (10–12px).
- [x] Softer focus-visible ring on dark.
- [x] Light-mode contrast audit on every page, especially `--muted`.
- [x] Light-mode scrollbar styling.
- [x] One chip style (11px, hairline, sentence case) for provider, node, and tunnel
      states.
- [x] Playground and Inspector: mono only for code and payloads, Inter with tabular
      numbers for counts and timings.
- [x] Reduced-motion and keyboard-focus audit per component.
- [x] Mobile "More" drawer follows the sidebar grouping.

## Done when

- The parity table in `systems/dashboard.md` has no empty cells, except host-level
  actions marked local-only.
- No API or `ui.ts` write path skips a control module.
- The dashboard, CLI help, and docs use one name per entity.
- The final UI pass is complete in both themes and on mobile.
- Each slice has a receipt in `shipped/`, and `docs/dashboard.md`, `docs/cli.md`, and
  `docs/endpoints.md` are updated with it.
- The production service is rebuilt and restarted on the new bundle.

## Not doing

- Renaming config keys or the config schema for naming alone.
- Remote access to host-level actions.
- Dashboard features that write config directly instead of through a control module.
