# UI/UX Tweaks — T1 through T5 (Temp/Work-in-Progress)

Decided 2026-12-31, tracked alongside the polish phase but separate from the canonical phase order.

## T1: `?section=` Deep Links Across All Pages
- Switch from `#<anchor>` deep links to `?section=<section>` (or `&section=...` if existing query params)
- Apply to: Settings sections (Inspector "Manage" → retention, pairing → network/exposure), dashboard pages, config page redirects (provider, tokens)
- Smart: uses `?section=` as base, `&section=` when other query params exist
- After page visit: should the param auto-clear? Leave as-is or reset? → **Decision: leave as-is** (pages don't need to reset; the URL state is the feature)

## T2: Dedicated Inspector Capture Settings Block
- In Settings, expand 'Inspector capture' block with clear Traces confirmation dialog
- Move ALL inspector retention data into this block (currently scattered)
- User gets full control over trace cap, retention window, clear action with confirmation
- **Manage button** from inspector page → `?section=inspector`

## T3: Dedicated Usage Section in Settings + Redesigned Usage Page
- Add Usage section **under** the 'Inspector capture' block in Settings
- Include all necessary usage settings there
- Redesign the Usage page with manage buttons like inspector has
- Go to this section → `?section=usage`

## T4: `?section=` into Config Page Redirects
- Config page should redirect using `?section=` smart pattern for specific fields
- Example: provider or tokens redirects
- **Question**: should redirected pages auto-reset the `?param` after visit, or leave them as is? → **Decision: leave as-is** (URL state is the feature)

## T5: Pairing Mint Dialog Surface Chooser
- Mint dialog at bottom-left (opposite of previous right-side buttons)
- Buttons: local / tailnet / tunnel surface chooser
- Reuses the same pair token with the pair param
- **Smart**: aware of surface exposure — unexposed (un-allowed) surfaces get their buttons disabled
- QR codes: smart and cache all three surfaces' QR codes while mint is open, reuse without regenerating
- Surfaces disabled if the settings page dashboard page is disabled (and mint should auto-disable those surface buttons)

---

## Decision Point: Tweaks vs Canonical Phases

**Option A: Do temp/slices.md tweaks first**
- Quick wins, surface-level UI improvements
- Don't block the canonical phase order
- Can be done in parallel with docs refresh
- Lower cognitive load per slice

**Option B: Do access-tier, onboarding, tailscale phases first**
- These are full phase docs with technical design, not just tweaks
- Access-tier: permission matrix per surface (local full access, public read-only by default with per-capability opt-in, disabled-with-reason dialogs, server-side 403s as boundary)
- Onboarding: first-pair setup page (`ui.onboarded` flag, presets: local only / tailnet / public tunnel / custom), Custom preset reuses the access matrix
- Tailscale: bind to the tailnet IP only (still open: tailnet IPs change on re-auth; WSL2 NAT); revisit if asked
- These are larger scope, gate behind full CI, but are the agreed phase order

**Current state:** Both D6 and session-affinity are committed. The polish phase slices (README, docs, install) are also done. What's left in `maintainer/temp/slices.md` is pure UI/UX tweaks (T1–T5), while `maintainer/phases/` has the remaining phase docs (access-tier, onboarding, tailscale).

**Question:** Do we tackle the temp/slices.md tweaks (T1–T5) next, or do we go to the canonical phases (access-tier, onboarding, tailscale)? Or do both interleaved?
