# Console layout — receipt

**Status: SHIPPED 2026-12-31.** Small-screen adjustments for the dashboard.
Phase plan: [`../phases/console-layout.md`](../phases/console-layout.md).

## What landed

- **Shell** — the main content area uses `px-4 sm:px-6 md:px-8` and
  `py-6 md:py-8` with tighter vertical rhythm (`space-y-6 md:space-y-8`) so
  content does not hug the edge under the bottom bar.
- **Toasts** — the stack sits above the mobile bottom bar (`bottom-20`), spans
  the viewport width with margins on phones and returns to `bottom-6 right-6`
  from `sm` up. The visible stack is capped at 3 (older toasts drop).
- **Settings** — Disk usage, Retention, Inspector capture, and Runtime paths
  cards use `p-4 sm:p-6`; header rows stack below `sm`; two-column field grids
  collapse to one column.
- **Remaining pages** — two/three-column grids on Context, Models, PolicyRules,
  ContextOverrides, Inspector, and provider header rows collapse to single
  columns below `sm`.
