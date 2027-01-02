# Shipped — pending tweaks and manual checkout

The 2027-01-01 `maintainer/temp/tweaks.md` list and the manual-checkout guide
are both complete and were removed from `temp/` before v0.6.0.

- **1/3 — `?section=` deep links**: section scrolling runs on load and redirect,
  including Settings/Pairing/Config targets (`shipped/ui-tweaks.md`).
- **2/7 — Orphan sweep confirmation**: `/api/storage` reports
  `orphan_media: { count, bytes }`; the confirm dialog shows folder count and
  bytes to remove (plus total inspector media) before sweeping.
- **4 — Policies Rules actions**: Rules tab uses the shared `RowMenu` actions.
- **5 — Models cards**: whole-card click, pointer cursor, copy-ID action, and
  provider-prefixed model targeting in Playground.
- **6 — Nodes worker allowlist**: Nodes and Sessions mint forms use the provider
  picker plus an allowed-models picker drawn from the selected providers.
  `POST /api/node-links` persists provider and model allowlists; `PATCH
  /api/node-links/:name` edits providers, allowed models, and expiry without
  replacing the token secret. Minted node tokens keep the same controls in both
  pages' tables. Picker summaries show selected/enabled provider and allowed
  model totals instead of listing every chip; node cards show live
  probing/waking/enabling/disabling/resetting/removing states, cooling countdown,
  unreachable state, and disabled styling, and refresh their node state directly
  from each action response. Inputs use stronger contrast; credential name/URL
  fields explain optional/blank behavior; allowlist cells show counts with full
  lists on hover; single-node probe results now persist `lastProbe`/cooldown.
  The node edit dialog shows supported providers/models from the shared node
  capability probe (same control function and cache used by CLI
  `nodes capabilities`), drops the redundant clear-token toggle, and labels
  fall back to the probed hostname/user. The Add Node dialog tests connectivity
  and lists providers/models before saving (with Refresh), and the worker
  minted-token and registered-node lists both have titles and pagination.
  Model allow-all defaults on when models are available and switches off when
  none are available.

## Manual checkout (isolated sandbox, 2027-01-02)

Verified on an isolated home/port (`7435`) against the v0.6.0 build; production
config was not changed. Checks covered onboarding presets, remote capability
denial/opt-in/view denial, deep links, Models card affordances, provider create
dialog with default probe model and post-create probe offer, Providers list
"no usable format", Nodes/Sessions provider and model pickers, node-token
mint/edit PATCH behavior, Failover copy, token API without protocol, provider
probe with default model, node-token default allowlist, and config migration
v7→9 (`protocol` dropped, `requires_session` → `session_mode`).
