# onboarding — first-pair setup wizard

Status: PLANNED · no code yet · agreed 2026-12-31 · depends on access-tiers presets (see below)

## Why

The first `ocproxy pair` run drops the user into a fully-configured
dashboard with no orientation: exposure off on every remote surface,
retention at defaults, tools mode at `client`, and — after access-tiers —
public surfaces read-only unless changed. That is the right *secure*
default and the wrong *first-run* experience: people either leave
everything off and think the product is broken, or toggle everything on
blind. A one-page onboarding at first pair solves both.

## Flow

1. `ocproxy pair` (CLI) mints the pairing link as today, and marks
   `ui.onboarded = false` in the config store (new key).
2. The first successful dashboard sign-in with that link lands on
   `#/onboard` instead of Home when `ui.onboarded` is false.
3. One page, three preset cards + "custom":
   - **Local only** (recommended) — leave exposure off everywhere; the
     dashboard answers on the host only. Nothing changes.
   - **Tailnet** — `ui.expose_tailscale: true`; the rest stays off.
   - **Public tunnel** — `ui.expose_cloudflared: true` +
     `ui.expose: true`; shows the lockout warning inline (same copy as
     the existing expose confirmation) since you are likely pairing
     *from* the remote surface.
   - **Custom** — expands the exposure toggles plus the access-tiers
     quick row (which capabilities public surfaces get) and retention
     window. Everything optional; "Skip — use defaults" is a first-class
     action.
4. Choices POST through the existing settings endpoints in one batch,
   then `ui.onboarded = true` is written and the dashboard lands on
   Home with a toast confirming what was turned on.
5. Re-running onboarding later: Settings → General → "Rerun setup"
   (or `#/onboard` directly), purely a convenience page at that point.

## Presets as data

- Presets live in one exported table (`apps/web/src/lib/onboarding.ts`):
  `{ id, label, blurb, changes: ConfigPatch[] }` where each patch is the
  same shape the Settings autosave posts. The server validates through
  the normal settings path — onboarding is *not* a second write API.
- The CLI `ocproxy pair` output gains one line: "First sign-in opens a
  short setup page. Presets: local only (default), tailnet, public
  tunnel." — set expectations before the browser opens.
- `ocproxy config set ui.onboarded true` (or the dashboard skip) clears
  it; `ocproxy pair --no-onboarding` mints a link without the flag for
  scripted/CI pairing.

## Edge cases

- Sign-in from `local` while the remote surface set up onboarding: same
  page, same presets — onboarding is a state, not a surface.
- `ui.onboarded` missing (pre-existing installs after upgrade): treated
  as `true`, nobody gets an uninvited wizard.
- Pairing token expires mid-onboarding: the page keeps the current
  session; only the *first* sign-in after pair triggers it.
- The onboarding page itself must work on a blocked surface? No — it
  only renders for an authenticated session on an *exposed* surface;
  a blocked surface still gets the recovery card first.

## Slices

1. `onboarding-0` — `ui.onboarded` config key + pair flag + preset
   table module (no UI), CLI output line.
2. `onboarding-1` — `#/onboard` route + page + first-sign-in redirect;
   presets post through `/api/settings`; skip writes the flag.
3. `onboarding-2` — access-tiers quick row inside Custom (depends on
   access-tiers-3's card shipping its schema), rerun entry point in
   General, docs digest.

## Not doing

- Multi-step wizard; one page, one decision, done.
- Account/email collection — there are no accounts.
- Importing an existing config file as a preset (that is
  `ocproxy config import`, already shipped).

## Decisions

- 2026-12-31: presets are client-side data posting through the normal
  settings API — no parallel write path to secure.
- 2026-12-31: onboarded flag is per install, not per token.
