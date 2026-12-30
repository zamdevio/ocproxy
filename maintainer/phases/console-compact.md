# Phase — Compact console controls

**Status: PROPOSED 2026-12-30.** Replace repeated text actions with icon buttons so
tables and headers stay tight. Labels stay available as `title` and `aria-label`.

## Why this is its own phase

Console slice 3 finished the visual system. The remaining clutter is control chrome:
desktop Refresh is still a text button, Providers rows say Edit / Test / Delete, Tokens
rows carry a strip of text actions. Mobile already uses an icon Refresh. This is a
dedicated pass, not a reopen of [`console.md`](../shipped/console.md).

## Goal

A Providers or Tokens table row shows icon actions that fit without wrapping. Header
Refresh is an icon on desktop too. Primary verbs (Create, Save, Sign in) stay text.

## Rules

- Icon + accessible name. Never icon-only without `aria-label` and `title`.
- Keep text for primary and destructive confirms (`Create provider`, `Delete`, dialog
  Save / Cancel).
- Row actions become icons: edit, test/probe, delete, rotate, copy, enable/disable.
- One icon set already in `apps/web` — reuse it. No new icon library.
- Hit target stays at least 28px. Disabled and local-only states stay obvious.
- Both themes, keyboard focus, mobile.

## Slices

- **Slice 0 — inventory.** Every text button in Shell and in table/header actions.
  Mark each as icon, keep-text, or confirm-text. Land the table here.
- **Slice 1 — Shell + page headers.** Refresh, theme already mixed, Command stays.
  Page-header secondary actions (`Show Runtime Paths` can stay text).
- **Slice 2 — Routing tables.** Providers, Tokens, Nodes, Policies.
- **Slice 3 — remaining pages.** Inspector, Sessions, Tunnel, Settings, Models.

Each slice includes a browser pass on the changed pages.

## Parallel safety

Owns the same `apps/web` pages as [`dashboard-cache.md`](./dashboard-cache.md) and
[`sweep.md`](./sweep.md). Run after the cache slices for a page group, or split pages
so two phases never edit one page at once.

## Not doing

- A new visual language.
- Hiding actions behind a mystery overflow unless a row still cannot fit on mobile
  after icons land.
