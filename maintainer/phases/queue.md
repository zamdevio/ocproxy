# Queue

## Current slot

Web slices, grouped.

## Groups

**G1 · Web foundation** (W1 shipped)
- W1 tokens + themes ✅
- W2 shell: top bar, responsive nav, command palette, toasts, confirm host
- W3 primitives: Button, Input, Select, Switch, Badge, Card, Table, Tabs,
  Dialog, Drawer, Tooltip, Skeleton, EmptyState, ErrorState + `/kitchen-sink`

**G2 · Web pages**
- clients CRUD (add, rotate, remove, limits)
- upstreams CRUD (add, test, default, remove)
- policies editor (ordered rules + test box)
- nodes CRUD ✅, egress, expose/tunnel, models, usage, context, settings,
  logs viewer, playground

**G3 · Web auth + polish**
- login page styling, session expiry, CSRF client, 401 redirect
- motion, a11y, responsive, error boundaries, lazy routes, CSP headers

**G4 · Remaining core**
- free-lane `capture` (parked: needs a live OpenCode session)
- `config migrate`, hot reload
- npm publish (packaged and ready)

## Exact next step

G2 clients CRUD, then G1 shell/primitives.
