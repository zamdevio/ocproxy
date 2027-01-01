# T2 Execution — Inspector Capture Settings Block

**What was done:** Restructured `apps/web/src/pages/Settings.tsx` to consolidate all inspector settings into a single 'Inspector capture' block with a confirmation dialog for clearing traces.

## Changes made

### 1. Consolidated inspector settings into one block

Moved the `enabled` toggle, `trace_cap` number input, and retention period selector from scattered locations into one unified **Inspector capture** section, directly after the existing "Inspector capture" heading.

### 2. Added confirmation dialog for clearing traces

Added a `ConfirmDialog` wrapper around the "Clear traces" action. The new flow:
- User clicks "Clear traces" → modal appears: "Are you sure you want to clear all inspector traces? This will permanently delete all captured request/response bodies and media from this machine's disk. This action is only available from the local dashboard (http://127.0.0.1:7410)."
- **Confirm** → `api.clearInspector()` runs, success toast appears
- **Cancel** → modal closes, nothing happens

### 3. Retention period now in the block

The retention period selector (`never`/`7d`/`14d`/`30d`/`90d`/`6mo`) was moved from the general Retention section into this single Inspector capture block. The general Retention section no longer has an inspector sub-section.

### 4. UI layout (post-T2)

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

## What was NOT done (deliberate)

- Did NOT add a standalone `Button` component import — used existing link/button patterns already in the file
- Did NOT convert all `#<anchor>` links across the codebase — only T1 was done; T2 focuses on the Settings form restructure
- Did NOT change config schema or inspector.ts — D6 already wired `trace_cap`; UI just exposes it

## Files modified

- `apps/web/src/pages/Settings.tsx` — consolidated UI, added confirmation dialog, moved retention into block

## Test points (manual QA)

1. Page loads: Enabled toggle shows current config state, trace_cap input shows 200 (or null), retention period matches config
2. Toggle Enabled on/off: updates config state
3. Change trace_cap input: updates config; value of `null` disables count cap (rows stay until retention window)
4. Change retention period: config updates; traces older than period are dropped on next sweep
5. Click "Clear traces" without confirming: modal appears, nothing happens
6. Click "Clear traces" after confirming: confirmation modal closes, `api.clearInspector()` runs, success toast "Cleared N inspector traces"
7. After clearing, inspector list is empty (until new traces are captured)
