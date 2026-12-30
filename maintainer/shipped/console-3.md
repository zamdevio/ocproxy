# Console slice 3 — final UI pass

The dashboard, login page, and chrome now share one console look.

- Every view uses the shared page header: H1 20px/670 and a one-line muted
  description.
- Login uses the console tokens and Inter, plus favicon and apple-touch icon.
  `/favicon.svg`, `/apple-touch-icon.png`, `/inter.woff2`, and `/theme.js`
  are public so the login page can load them. Hashed dashboard assets still
  need a session.
- Anti-flash colors in `stampTheme` and `theme.js` are `#101010` and
  `#f8f8f8`.
- Table row padding is 10–12px. Light muted is `#666666` so 12px copy clears
  AA on `--surface-2`. Light scrollbar thumb is `--scroll-thumb`.
- Dark focus-visible ring is a softer mix of the accent. Reduced-motion
  disables animation and transition globally.
- Provider, node, tunnel, and Tailscale states use one 11px hairline sentence
  case chip. Playground and Inspector keep mono for code and payloads; counts
  and timings use Inter tabular numbers.
- The mobile More drawer follows the sidebar groups.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 34719):
unauthenticated `/login` includes favicon, apple-touch icon, Inter, and the new
tokens; those four login assets return 200 without a session; `/` still
redirects to `/login` without a session; `/health` is `{ ok: true }`; after
pairing, the served CSS/JS includes the page header, chip, focus ring,
scrollbar, and grouped More drawer. Browser click-through was not available
in this session.
