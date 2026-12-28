# Phase — Console-style dashboard UI (proposed)

**Status: IN PROGRESS.** The dashboard is being restyled to match the OpenCode Console
(`opencode.ai/console`) design language. All work happens on the
[`web/console-style`](https://github.com/zamdevio/ocproxy/tree/web/console-style) branch,
in the `/tmp/ocproxy/console-style` worktree — the main checkout and the production
service stay untouched until the branch merges.

This file collects the design decisions shipped so far, the bugs and gaps found along the
way, and the backlog for the final UI/UX pass. CLI/API findings discovered during the UI
work live here too, because they surfaced from testing the dashboard against a real
service.

## Goal

The dashboard should feel like the OpenCode Console: flat near-neutral chrome, raised
content surfaces, Inter typography with variable weights (440/530/670), hairline borders,
one accent used sparingly, and data rendered as designed numbers rather than terminal
output — while keeping ocproxy's own information architecture (20 views, node tokens,
mesh, policies) intact.

## Design source

The Console's design system is open source: `packages/ui` in the opencode repo
(`sst/opencode`), specifically `src/styles/theme.css` (OC-2 tokens) and
`src/styles/base.css`. We extract **token values only** — no CSS is copied wholesale —
and adapt them to ocproxy's existing CSS-variable names so page components keep working.

Adopted token mapping (dark / light):

| ocproxy var | dark value | light value | OC-2 name |
|-------------|------------|-------------|-----------|
| `--bg` | `#101010` | `#f8f8f8` | `--background-base` |
| `--surface` | `#1c1c1c` | `#fcfcfc` | raised surfaces / inputs |
| `--surface-2` | `rgba(255,255,255,.059)` | `#f3f3f3` | `--background-weak` |
| `--ink` | `rgba(255,255,255,.936)` | `#171717` | `--text-strong` |
| `--muted` | `rgba(255,255,255,.494)` | `#6f6f6f` | icon-base / text-base |
| `--rule` | `#282828` | `#e5e5e5` | `--border-weak-base` |
| `--rule-strong` | `rgba(255,255,255,.195)` | `rgba(11,6,0,.162)` | `--border-base` |
| `--accent` | `#9dbefe` | `#034cff` | selected/interactive |
| `--live` / `--danger` / `--warn` | `#12c905` / `#fc533a` / `#f5b238` | `#2dba26` / `#ed4831` / `#95671b` | success / critical / warning |
| `--hover-fill` (new) | `rgba(255,255,255,.039)` | `rgba(0,0,0,.031)` | `--button-secondary-hover` |
| `--btn-primary-bg/ink` (new) | `#ededed` / `#171717` | `#171717` / `#fcfcfc` | inverted primary button |

Typography: Inter Variable self-hosted via `@fontsource-variable/inter` (bundler-imported,
works offline on Tailscale). Weights 440 regular / 530 medium / 560 semibold / 670 bold
(Tailwind `@theme` overrides). Console's mono is their own "OpenMono" — we keep ocproxy's
mono stack for code/IDs only.

## Shipped so far

- **Commit `4e4cc15`** — token remap + Inter typography: OC-2 color values in both
  themes, `font-weight` scale, heading tracking, primary button inverted (light-on-dark),
  borderless secondary/ghost buttons with 4%-fill hovers, hairline inputs, layered
  subtle shadows, flat sidebar with raised active pill (blue left-bar indicator removed),
  flat header with ghost action buttons, light theme adopted.
- **Commit `6cd5b2a`** — structural refactor:
  - Sidebar grouped into **Monitor / Routing / Access / Exposure / System** with
    sentence-case 11px labels (no ALL-CAPS); 32px nav rows at 13px text; collapsed mode
    shows hairline separators instead of labels.
  - **Search pill** under the brand ("Search ⌘K") opening the command palette; icon-only
    when collapsed.
  - Card radius normalized: content cards **12px** (`rounded-xl`), list/table containers
    and stacks **8px**, code/mono insets keep 4–6px. Sweep applied across all pages.
  - **Stat numbers demoted from mono to Inter** (`text-2xl font-semibold tabular-nums`);
    stat labels de-monoed and de-uppercased. Data reads as designed numbers, not terminal.
  - Dialogs: flat header (no tinted band), 12px radius, hairline border, `[ESC]` → `Esc`,
    body copy 13px.
  - Toasts: status **dot** instead of the 3px color bar, raised pill, quieter close.
  - Empty states: solid raised card (dashed border removed), primary-button CTA.
  - Command palette: sans input, hairline card at 12px, quieter rows (fill-on-select, no
    border chips), sans footer hints.
  - Header page title: 14px medium (was semibold ALL-CAPS-ish mono context); nav labels
    sentence-cased ("API tokens", "Service logs").
- **Commit `0447701`** — table and label polish:
  - Table header rows: de-monoed, de-uppercased, de-tracked; 11px medium sentence case on
    the weak hairline (was mono uppercase with tracking and a strong border).
  - Body-row hovers lightened to the Console's 4% fill (`--hover-fill`), was the heavy
    `--surface-2` fill.
  - Accent chips ("default", traffic badges): solid accent bg with white text (broken
    contrast in dark, where accent is pale `#9dbefe`) → tinted `accent/15` bg + accent
    text, matching the Console's tinted-chip recipe.
  - Section labels (Playground, Models): sentence case, medium weight; ALL-CAPS
    tracking-wider removed.
- **Commit `257b177` extras** — `public/favicon.svg` (BrandMark mark, works dark and
  light), per-view `document.title` via Shell (one effect, all views), meta description,
  dual `theme-color` metas, stale anti-flash hexes fixed.

## Bugs and gaps found (not yet fixed)

These were found while testing the worktree build against a live service. They are CLI /
serving issues, not web-app styling, so they are listed here for triage rather than fixed
on this branch.

1. **Pair subcommands disagree about the port.** `pair url` resolves the port from the
   running service record (`record?.port ?? 7410`), but `pair start` / `pair rotate`
   resolve it from flags/config (`ctx.flags.port ?? cfg.port ?? 7410`) in
   `apps/cli/src/commands/pair.ts` (~line 213, the `start()` closure). When a service is
   already running on a non-config port (e.g. started with `--port 7450`), a bare
   `pair rotate` tries to start/restart on the **config** port and collides with whatever
   holds it — instead of reusing the port of the service it just found. Expected rule:
   **explicit `--port` wins, then the running record's port, then config, then 7410.**
   One-line fix on the `preferredPort` line; `pair url` already behaves correctly.

2. **`pair rotate` help text says "no restart" but the rebind path restarts.** When
   remote resolution picks `tailscale`, pair wants the server bound to `0.0.0.0`; if the
   running service is on `127.0.0.1`, pair stops it and starts a new process (new pid,
   dashboard sessions invalidated). The `--help` line "Print a fresh pairing link (no
   restart)" is misleading in that path. Either reword the help ("no restart **unless the
   bind address must change**") or avoid the restart when the tunnel/serve surface can
   reach the existing loopback bind.

3. **Pair silently widens the bind to `0.0.0.0` (all interfaces).** After `pair rotate`
   with an auto-resolved tailscale remote, the service listens on every interface, not
   just the tailnet IP. `service status` does surface it ("bind 0.0.0.0 (opened for the
   tailnet by pair); ocproxy service restart returns it to 127.0.0.1"), which is good,
   but the `pair` command itself never mentions the widening. It should print a line
   ("listening on all interfaces for the tailnet; restart to return to loopback").

4. **Dashboard has no favicon.** `apps/web/public/` has only `robots.txt` and
   `theme.js`; `index.html` declares no icon. Browsers show the default globe/blank
   icon. Needed: an SVG favicon (BrandMark mark) + `apple-touch-icon`, referenced from
   `index.html`; the CLI's static file server then ships them with the SPA. A
   `?pair=…` login page served separately (server-rendered in the CLI) needs its own
   link tag.

5. **HTML head is stale and static.** `apps/web/index.html`:
   - The inline anti-flash `<style>` still hard-codes the **old** hex values
     (`#faf9f5` / `#0e0f12`) from before the token remap — update to `#f8f8f8` /
     `#101010`.
   - `<title>` is the static string "ocproxy" for every view. The SPA should set
     `document.title` per active view ("Overview · ocproxy", "API tokens · ocproxy", …)
     — navigation already funnels through one place (`Shell`), so this is cheap.
   - No `<meta name="description">` and no `<meta name="theme-color">` for mobile
     browser chrome. Both belong in `index.html` (theme-color dark/light variants via
     `media`).

6. **Login/pair page is a separate inline-CSS document.** It renders correctly but uses
   its own hand-rolled palette (`#0b0b0c`, `#141416`, system-ui font) that doesn't match
   the OC-2 tokens or Inter. Low priority, but it is the first screen a paired phone
   sees — worth aligning in the final pass.

## Backlog for the final console pass

After the worktree branch proves out and merges:

- [ ] Per-view `document.title` (see gap 5) and shared page-header block (H1 20px/670 +
      one-line muted description) normalized across all 20 views.
- [ ] Favicon + touch icon + theme-color metas (gap 4–5).
- [ ] Login/pair page restyle to tokens (gap 6).
- [x] Row hover on list/table stacks (`hover-fill`), consistent row padding (10–12px).
      (Hover done in `0447701`; padding audit still open.)
- [ ] Focus-visible ring tuning on dark (2px accent ring currently reads bright on
      near-black; consider 60% mix).
- [ ] Light-mode audit: every page checked with the new alpha-based tokens (white-alpha
      text on `#f8f8f8` needs contrast spot-checks, esp. `--muted` #6f6f6f).
- [ ] Scrollbar styling in light mode (currently tuned for dark only).
- [ ] Status/badge vocabulary: one chip style (11px, hairline, sentence case) reused for
      provider states, node states, tunnel states instead of per-page variants.
      (Accent chips tinted in `0447701`; per-state semantic chips still vary by page.)
- [ ] Playground and Inspector get the data-surface treatment (mono only for actual code
      and payloads, Inter + tabular for counts/timings).
- [ ] Reduced-motion and keyboard-focus audit per component (page-enter animation
      already respects `prefers-reduced-motion`).
- [ ] Mobile: the grouped sidebar collapses to icon rows — verify the bottom bar's
      "More" drawer matches the new grouping order.

## Verification used during this phase

- `pnpm --filter @ocproxy/web typecheck && pnpm --filter @ocproxy/web build` after every
  pass.
- The worktree CLI (`apps/cli/dist/cli.js`) ships the built SPA in
  `apps/cli/dist/web`; rebuild with `bun run apps/cli/scripts/build.ts`.
- Live test service isolated via `OCPROXY_HOME=/tmp/ocproxy/home` (snapshot of the real
  config/secrets/data/state copied in; service on port 7450) so the experiment never
  writes to the production state dir that the 7410 service is actively using.
  `service stop`/`status`/`pair` for the experiment **must** carry the env var, or they
  act on the production runtime record instead.
