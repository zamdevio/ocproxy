# Dashboard config — slice 1: naming (2026-12-28)

Phase: [`../phases/dashboard-config.md`](../phases/dashboard-config.md). Decision 1 applied:
the credential is an "API token" everywhere a person reads it. The config key `clients`
and its schema stay; JSON response keys (`clients`, `client`) stay so scripts keep working.

- **CLI.** The `token` group reads "Manage API tokens". `policy token` is the documented
  command; `policy client` still runs as a hidden alias. `policy rule add --token <glob>`
  with `--client` kept as the older name. Human output says `token` (policy, rule list,
  inspector show, usage table); errors say `token 'x' not found`. Group summaries now match
  the dashboard: "Context budget and trimming", "Proxy nodes (shared quota pool)", "Egress
  endpoints (exit rotation)", "Pair a browser with the dashboard". Help snapshots
  regenerated; `policy_client.txt` replaced by `policy_token.txt`.
- **API.** `/api/tokens` and `/api/policies/tokens/:name` are the routes.
  `commands/api-aliases.ts` maps `/api/clients…` and `/api/policies/clients…` onto them at
  the top of `handleApi` (one release). Error bodies say "token".
- **Dashboard.** Page and nav: "API Tokens" (`#/tokens`, `Tokens.tsx`) and "Tunnel" /
  "Cloudflare Tunnel" (`#/tunnel`, `Tunnel.tsx`); `#/clients`, `#/cloudflared`, and
  `#/expose` still open them. Policies has a Tokens tab (old `type=clients` deep links
  work). Buttons and toasts: Create Token, Remove (was Revoke, matching `token remove`),
  Edit Token, Token match. Scope fallback shows `proxy` (was `chat`); the expiry field
  says what it accepts. Nodes: "Enroll" (was Scan / paste). "Egress Endpoints" and
  "Context Budget & Trimming" titles. Overview and Usage break traffic down "by token".
  `api.ts` methods: `createToken`, `deleteToken` (now URL-encodes), `rotateToken`,
  `setTokenPolicy`, `getTokens`.
- **Docs.** README, install, cli, endpoints, dashboard, tokens, playground, exposure,
  nodes, the docs site index, and llms text use "API token" and the new routes.

"client" still means the calling app where that is what it says (client tools, chat-only
clients, `tools_mode: client`).

**Verified live** with the rebuilt global CLI on an isolated home (port 7497):
- `policy token alpha`, `policy client set alpha --rpm 40` (alias), `rule add --token 'al*'`
  and `--client beta` (no unknown-flag warning); rule list prints `token=`.
- API: `GET /api/tokens` and `/api/clients` match; create through the alias stored a 30d
  date; duplicate → "token exists"; PATCH `/api/policies/clients/beta` worked; unknown token
  on the new path → "token not found"; rotate on `/api/tokens/…`; delete through the alias.
- Browser: `#/clients` opened API Tokens; the policy chip opened Policies → Tokens and a
  save wrote rpm 55; `#/cloudflared` and `#/expose` opened Cloudflare Tunnel; Create Token
  with `12h` stored a date.

Found for slice 2: dashboard token create with no upstreams picked stores none, while
`token add` falls back to the default upstream or every enabled one. `token-control.ts` add will own one rule.
