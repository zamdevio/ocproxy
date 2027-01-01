# Phase — Inspector capture block restructure (T2)

**Status: PROPOSED, NOT STARTED** (follow-up to D6 trace cap and session affinity). Scope: consolidate all inspector settings into a single 'Inspector capture' block in the Settings UI, with a clear confirmation dialog for clearing traces.

## Problem

Inspector settings are scattered across the Settings page:
- `Inspector capture` section only has the `enabled` toggle
- `Retention` section has the inspector retention period
- No confirmation dialog before clearing traces
- User has to hunt across sections to find all inspector settings

## Goal

Consolidate all inspector settings into a single 'Inspector capture' block that contains:
- `enabled` toggle (true/false)
- `trace_cap`: number input (default 200; `null` disables count cap; retention window still applies)
- Retention period selector (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`)
- **Clear traces** button with **confirmation dialog** (don't just silently delete)
- All data stays in this block; other sections no longer repeat inspector settings

## Resolution order

1. **Move retention into the block** — the retention period selector currently lives in a general Retention section; move it into the Inspector capture block
2. **Add confirmation dialog** for the "Clear traces" action
3. **Remove duplicate inspector settings** from other sections after the block is consolidated
4. **Update UI layout** to present everything in one place

## Acceptance criteria

- Page loads with all inspector settings in one block
- Changing `trace_cap` updates config; `null` disables count cap (retention window still applies)
- Retention period changes are respected
- Clicking "Clear traces" without confirming does nothing
- Clicking "Clear traces" after confirming clears traces and shows success toast
- After clearing, inspector list is empty (until new traces are captured)

## Dependencies

- D6: `storage.inspector.trace_cap` already exists in config (optional `number|null`, default 200)
- Session affinity: no direct dependency, but both are part of the polish phase
- UI: `apps/web/src/pages/Settings.tsx` needs restructure
- Dialog: existing `ConfirmDialog` component or new variant

## Open questions

- **Confirmation dialog copy**: "Are you sure you want to clear all inspector traces? This will permanently delete all captured request/response bodies and media from this machine's disk. This action is only available from the local dashboard (http://127.0.0.1:7410)." vs more concise?
- **Trace cap input**: number input with `min: 1`, or a select with presets + "null" option?
- **Retention values**: keep the same enum (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`) or add/remove options?

## Acceptance test

1. Page loads with inspector settings consolidated into one block
2. Enabled toggle reflects current config
3. Trace cap input shows 200 (or null), changing it updates config
4. Retention period selector matches config and changes are respected
5. "Clear traces" button shows confirmation dialog on click
6. Confirming clears traces, cancelling does nothing
7. After clearing, inspector traces list is empty
