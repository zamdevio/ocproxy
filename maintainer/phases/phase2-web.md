# Phase 2 — Web edit + API

**Depends on:** Phase 1.  
**Next:** [`phase3-sessions.md`](./phase3-sessions.md).

## Goal

Dashboard can edit/change nodes and egress the way operators need. Shared model with CLI/API (thin CLI `set`/`update` allowed; same PATCH semantics).

**Steer by** [`nodes-gateway.md`](./nodes-gateway.md) principles: shared API/CLI/web model; prefer status fields that explain **why** (probe detail, cooldown, lastError, enabled) over presence-only “online/offline”; gateway panel is status of pool policy, not a second product story.

## Work

### API

- [`apps/cli/src/commands/ui-api.ts`](../../apps/cli/src/commands/ui-api.ts):
  - Nodes: enough PATCH/POST for enable/disable, field change (URL, label, cap, token replace), probe/wake/rotate.
  - Tokens write-only (`has_token`; never return secret).
  - Egress: probe endpoint; align reset with CLI (empty allowlist = direct).
- Soft-cap default **150** everywhere (UI form today wrongly defaults high).

### Web

- [`apps/web/src/pages/Nodes.tsx`](../../apps/web/src/pages/Nodes.tsx): edit/change UI + probe/wake/rotate actions.
- [`apps/web/src/pages/Egress.tsx`](../../apps/web/src/pages/Egress.tsx): edit where useful + probe.
- [`apps/web/src/api.ts`](../../apps/web/src/api.ts): client bindings.
- Gateway panel (Overview or small page): local URL, start/stop/restart, node counts. No pair/tunnel story. After Phase 5 this panel points at `/gateway` on the same service.

### Docs

- [`docs/dashboard.md`](../../docs/dashboard.md), [`docs/endpoints.md`](../../docs/endpoints.md).

## Done when

- Web can change a node without delete+recreate.
- CLI docs still say remove+add for field changes.
- Probe available from the dashboard for nodes (and egress).
