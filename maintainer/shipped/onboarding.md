# Shipped: onboarding wizard

First-pair setup page shipped across three slices:

- `onboarding-0` — `ui.onboarded` config key (`undefined`/`true` means already
  onboarded; only `false` triggers the wizard). Presets live as data in
  `apps/web/src/lib/onboarding.ts` (`local`, `tailnet`, `public`, `custom`),
  posting through the normal settings/config-key APIs. `ocproxy pair` marks
  `ui.onboarded=false` unless `--no-onboarding` is passed. `getSettings`
  exposes `onboarded`.
- `onboarding-1` — `#/onboard` route/page with preset cards, Skip, and Custom
  exposure/retention form; first sign-in redirects from Overview when
  `onboarded === false`; Settings → General has a Rerun setup button.
- `onboarding-2` — Custom links to Settings → Public surface access for the
  access matrix; rerun entry point in General.

Verified by web typecheck/build/tests and CLI tests, plus the full gate.
