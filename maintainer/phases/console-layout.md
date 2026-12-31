# Phase — Console layout on small screens

**Status: SHIPPED 2026-12-31.** Receipt: [`../shipped/console-layout.md`](../shipped/console-layout.md). The console works on a phone through the bottom
bar and the More drawer. Page bodies still assume a wide table and a desktop
header. There are too many pages to restyle in one pass.

This stays proposed until [`console-tables.md`](./console-tables.md) lands, so
the shared table is what each page adapts.

## Goal

Each page stays usable from a narrow phone width through a wide desktop.
Tables, forms, and headers reflow. No page invents its own breakpoint rules.

## Slices

One slice per sidebar group, in this order:

- **Slice 0 — shell.** Header, profile menu, bottom bar, More drawer, and the
  collapsed sidebar at the `md` breakpoint. Search already lives in the header
  next to Refresh and is icon-sized below `md`.
- **Slice 1 — Monitor.** Overview, Inspector, Service logs, Usage.
- **Slice 2 — Routing.** Tokens, Providers, Models, Nodes, Failover, Policies,
  Context, Egress.
- **Slice 3 — Access and exposure.** Sessions, Pairing, Playground, Tunnel,
  Tailscale.
- **Slice 4 — System.** Settings, Config, Backup.

Each slice checks a phone width and a tablet width in the browser, both themes.

## Not doing

- A separate mobile app.
- Hiding Routing pages on small screens.

## Deferred UI work (2026-12-31)

Done already inside earlier slices: dialog forms (token/provider, config key
editor, import diff, backup restore preview, retention clear) fit the screen
and scroll, and sit above the bottom bar on narrow widths. Still open:

- **Slice 4 additions.** Settings Disk usage / Retention / Inspector cards and
  the toasts stack still assume desktop spacing; reflow them at the `md`
  breakpoint when that slice runs.
- Toast stack: max 3 visible with older toasts collapsing, and the stack sits
  above the bottom bar on small screens.
