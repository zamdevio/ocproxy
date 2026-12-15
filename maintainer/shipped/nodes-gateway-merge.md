# Nodes / gateway / sessions / SEO / one-port merge (phases 1–5 + on/off)

- **Phase 1 (CLI):** nodes `set` / aliases / TTY polish; local URL examples; docs
  aligned with worker placeholders.
- **Phase 2 (web):** nodes edit + status reasons share the API/CLI model;
  Overview gateway panel is pool attach/detach, not a second daemon story.
- **Phase 3 (sessions):** `sessions list` / `revoke all` / `revoke <id>`;
  `pair logout` = revoke-all; dashboard session limit + last-seen.
- **Phase 4 (SEO):** web `noindex`; docs `llms.txt` / `llms-full.txt`.
- **Phase 5 (merge):** node pool is in-process at **`/gateway`** on the main
  service (7410). Legacy 7412 daemon removed. Control is **`gateway on|off`**
  with `gateway.enabled` (default true); off → `/gateway*` 404. Deprecated
  `start`/`stop`/`restart` map to on/off. Autostart is `service enable` only.
- Durable map: [`../systems/nodes.md`](../systems/nodes.md).
