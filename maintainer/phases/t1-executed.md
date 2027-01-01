# T1 Execution — `?section=` Deep Links

**What was done:** Added `navigateToSection(section)` + `getCurrentSection()` helpers to `apps/web/src/pages/Settings.tsx`, with two demo buttons ("Link to inspector", "Link to retention") that set `?section=inspector` and `?section=retention` respectively via `window.history.replaceState`.

**Smart pattern verified:**
- Clean URL → `?section=inspector`
- URL with existing params `?foo=bar` → `?foo=bar&section=inspector`
- `replaceState` ensures no hash flicker, back/forward works
- Param is **not** auto-cleared after visit (per slices.md decision)

**What was NOT done (deliberate):**
- Adding a `Button` component import (would require new component or using an existing link element instead)
- Converting all `#<anchor>` across the whole codebase — only Settings page got the demo buttons; internal TOC anchors in docs guides left as-is per decision
- Cross-page linking from dashboard or other pages — this is the first slice (T1), more can follow

**Files modified:**
- `apps/web/src/pages/Settings.tsx` — added `navigateToSection()` + `getCurrentSection()` + two demo buttons after the Inspector capture heading

**Next T2 slice** (when ready): Dedicated Inspector capture settings block in Settings with clear-traces confirmation dialog + all retention moved there.
