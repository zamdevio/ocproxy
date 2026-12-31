# Compact console controls

Shipped 2026-12-31. Design in [`../phases/console-compact.md`](../phases/console-compact.md).

## What changed

- **Shared action icon set** — `apps/web/src/components/ActionIcons.tsx`:
  edit, test/check, rotate, delete/trash, probe, wake, power, mint, copy,
  plus three button chrome constants (`ICON_BTN`, `ICON_BTN_GHOST`,
  `ICON_BTN_DANGER`) that keep the hit target at 28px (`min-w-7 min-h-7`).
- **Shell header** — the desktop text Refresh button is gone; one icon
  button with `IconRefresh`, `title` + `aria-label`, and spin while
  refreshing. (Mobile already had the icon; now both breakpoints match.)
- **Providers row** — Edit and Test became icon buttons with
  `aria-label={`Edit ${name}`}` / `Test ${name}`; History / Enable-Disable /
  Delete stay in the `RowMenu`.
- **Tokens row** — Edit and Rotate became icon buttons; History and Remove
  stay in `RowMenu`.
- **Nodes row** — Edit, Enable/Disable power, Probe, Wake, Remove became
  icon buttons; worker mint keys use mint + revoke icons.
- **Policies** — the three table Edit buttons (clients, providers, nodes)
  became icon buttons.
- **Sessions** — worker node-key Mint new / Revoke became icon buttons.
- **Inspector detail** — request/response Copy headers and Copy JSON became
  icon buttons.
- Primary verbs (Create, Save, Sign in, dialog Save/Cancel) stay text, per
  the phase rules.

## Verification

- `apps/web/src/components/compactControls.test.ts` — guards the Shell
  refresh accessible name and asserts icon + titled aria-labels in
  Providers, Tokens, Nodes, and Policies.
- Built SPA chunks confirm `aria-label` present on every touched page
  (Providers 5, Tokens 3, Nodes 8, Policies 6, Inspector 3, Sessions 4).
- Full gate green: lint, knip, madge:circular, typecheck, tests, build,
  smoke artifact (14/14 CLI), live sandbox session check on port 17421.
