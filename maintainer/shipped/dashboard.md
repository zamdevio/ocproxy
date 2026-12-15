# Dashboard

## v1

- Server API: `/api/status`, `/api/config` (redacted), `/api/nodes`,
  `/api/usage`, `/api/logs`, `/api/service` (start/stop/restart proxy or
  gateway, CSRF-protected), plus `/api/session`.
- React app: tabbed dashboard with service cards and controls, paths,
  config viewer, node table, log tail, usage summary, theme toggle, logout.
- First run generates the dashboard token automatically and prints it once.
- Verified: token auto-generation, cookie login, every API route, and proxy
  start/stop through the dashboard.

## Node CRUD

- `POST /api/nodes` and `DELETE /api/nodes/:name` (CSRF-protected) plus an add
  form and per-row remove in the Nodes tab.
- Later expanded to PATCH / probe / wake / rotate and edit UI (see
  [`nodes-gateway-merge.md`](./nodes-gateway-merge.md)).
- Verified: add returns the node, list shows it, delete empties the list.

## Client CRUD

- `POST /api/clients`, `POST /api/clients/:name/rotate`,
  `DELETE /api/clients/:name` (CSRF-protected) and a Clients tab with add,
  copy-once secret, rotate and remove.
- Verified: add returns a token, rotate returns a new one, delete clears it.
