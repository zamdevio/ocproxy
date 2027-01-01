# T2 Implementation — Inspector Capture Settings Block

**Goal:** In Settings, expand the 'Inspector capture' block with a clear Traces confirmation dialog and move ALL inspector retention data into this single block (currently scattered across the page).

## Current state (pre-T2)

The inspector settings are scattered:
- `Inspector capture` section: only has `enabled: true/false`
- `Retention` section: has inspector retention period (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`)
- No clear confirmation dialog before clearing traces
- User has to hunt across sections to find all inspector settings

## Target state (post-T2)

- **Single 'Inspector capture' block** in Settings that contains:
  - `enabled` toggle (true/false)
  - `trace_cap`: number input (default 200; `null` disables count cap; retention window still applies)
  - Retention period selector (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`)
  - **Clear traces** button with **confirmation dialog** (don't just silently delete)
  - All data stays in this block; other sections no longer repeat inspector settings

## Technical implementation

### 1. Move `trace_cap` from config into the Inspector capture block UI

The `trace_cap` already exists in `storage.inspector.trace_cap` (D6 commit). The UI just needs to expose it.

### 2. Add confirmation dialog for clearing traces

Current `Clear traces` onClick just calls `api.clearInspector()`. New flow:
1. User clicks "Clear traces"
2. Confirmation dialog appears: "Are you sure you want to clear all inspector traces? This cannot be undone."
3. User confirms → `api.clearInspector()` runs
4. User cancels → nothing happens

### 3. Move retention into the block

The retention period selector (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`) currently lives in a general Retention section. Move it into the Inspector capture block.

### 4. Remove duplicate inspector settings from other sections

After T2, the general Retention section should no longer have an inspector sub-section (it's been moved).

## UI layout (post-T2)

```
Inspector capture
│
├─ Enabled: [x] toggle
│
├─ Trace cap: [ 200 ] (input; null = disabled, retention window still applies)
│
├─ Retention: [never _] [7d _] [14d _] [30d _] [90d _] [6mo _]
│
└─ [Clear traces]  (with confirmation dialog)
```

## Files to modify

- `apps/web/src/pages/Settings.tsx` — restructure the inspector settings form, add confirmation dialog, move retention into the block
- `apps/web/src/components/Dialog.tsx` — may need a variant for the confirmation dialog (or reuse existing with different copy)
- `packages/core/src/config.ts` — already has `trace_cap`; no changes needed
- `packages/proxy/src/inspector.ts` — already has `traceCap()`, `trimInspectorRows()`, `readTraces()`; no changes needed

## Decision points

- **Confirmation dialog copy:** Should we say "This cannot be undone" or "This will permanently delete all captured request/response bodies"?
- **Trace cap input type:** Number input with `min: 1`, or a select with presets + "null" option?
- **Retention values:** Keep the same enum (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`) or add/remove options?

## Test points

1. UI loads with trace_cap defaulting to 200 and retention defaulting to the config value
2. Clicking "Clear traces" without confirming does nothing
3. Clicking "Clear traces" after confirming clears traces and shows success toast
4. Changing trace_cap to `null` disables the count cap (rows stay until retention window expires)
5. Retention period changes are respected (traces older than period are dropped)