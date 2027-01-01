# T1 Implementation — `?section=` Deep Links

**Goal:** Replace `#<anchor>` deep links with `?section=<section>` (or `&section=...` if existing query params already present), starting with Settings inspector and dashboard guides.

## Where `#` anchor links exist

### 1. `apps/web/src/pages/Settings.tsx` — Hash-based section IDs
These `id=` attributes are set but there are no internal `#`-based navigation links in the current code; the TOC in the dashboard and the Settings Manage buttons use other patterns. The IDs themselves (`inspector-capture`, `retention`, `disk-usage`, `general`, `network-session`, `clear-store`, `clear-window`) are used for CSS targeting and could later receive `?section=` links.

**Action:** Add smart `?section=` navigation from the dashboard header or sidebar items. When a user clicks "Inspector Manage" → `?section=inspector`, the URL becomes `?section=inspector` instead of `#/settings#inspector`. If the URL already has other params (e.g., from a prior filter), append with `&section=inspector`.

### 2. `docs/guides/*.md` — Guide TOCs
These use `#`-anchors within the same page for internal navigation, not cross-page links. The polish-phase task actually asks to convert cross-page links, not internal TOC anchors. Per the decision: **leave internal TOC anchors as-is** (they're convenience for scrolling within a single page).

### 3. `docs/index.md` — Start-here page
No `#`-based cross-page links either; it lists pages with `./page.md` relative links.

## What to do

**Step 1: Add `?section=` navigation items.**

In `apps/web/src/pages/Settings.tsx`, add sidebar/header buttons that navigate using the query-parameter pattern. Example pattern for an "Inspector Manage" button:

```tsx
// In the Settings header or sidebar:
<Button onClick={() => {
  const url = new URL(window.location.href);
  if (url.searchParams.has('section')) {
    url.searchParams.set('section', 'inspector');
  } else {
    url.searchParams.set('section', 'inspector');
  }
  window.history.replaceState(null, '', url.pathname + url.search);
}}>Inspector Manage</Button>
```

Actually, a simpler helper:

```tsx
function navigateToSection(section: string) {
  const url = new URL(window.location.href);
  if (url.searchParams.has('section')) {
    url.searchParams.set('section', section);
  } else {
    url.searchParams.set('section', section);
  }
  window.history.replaceState(null, '', url.pathname + url.search);
}
```

The **smart** part: if the URL already has `?foo=bar`, the result is `?foo=bar&section=inspector`. If it's a clean URL, it becomes `?section=inspector`. The `replaceState` ensures no hash flicker.

**Step 2: Add `?section=` items to dashboard guides.**

In `docs/guides/exposure.md`, `docs/guides/pairing.md`, etc., add the top-level page links that use the new pattern if they cross-page. Per the decision in slices.md: **leave internal TOC anchors (`## Section` within a single .md) as-is**. Only add the `?section=` top-level navigation where pages link to each other.

**Step 3: Add to docs index if needed.**

The `docs/index.md` Start-here page lists pages with standard relative links — no conversion needed.

**Decision log (from slices.md):**
- After page visit: **leave as-is** (URL state is the feature; pages don't auto-reset the param)
- Smart pattern: `?section=` base, `&section=` when other params exist
- Apply to: Settings sections (Inspector "Manage" → retention, pairing → network/exposure), dashboard pages, config page redirects (provider or tokens)
- After page visit: **leave them as-is**

## Test points

1. Clean URL `https://ocproxy.example.com/` → click "Inspector Manage" → `https://ocproxy.example.com/?section=inspector`
2. URL already has `?foo=bar` → click → `https://ocproxy.example.com/?foo=bar&section=inspector`
3. Back button / history works (replaceState preserves this)
4. The param is **not** auto-cleared after the page loads — the URL retains it
