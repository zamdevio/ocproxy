# Dashboard

`ocproxy pair` prints a single-use link. It checks the dashboard files first.
`ocproxy pair assets --install` reinstalls them when they are missing. Opening it sets an HttpOnly session
cookie. Later visits use that cookie until the session expires or is revoked.

## Pages

| Page | What it does |
|------|----------------|
| Overview | Traffic, provider share, traffic by token, managed services, and busiest token errors. Provider share and traffic by token sort by request count and link to Usage. Managed services reports the proxy that is serving this dashboard as running, even when it was started in the foreground. Stopping the proxy asks for confirmation because the dashboard stays offline until `ocproxy service start`. Restart also asks, then the dashboard comes back. Start is CLI-only. |
| Inspector | Recent requests, timing, headers, and bodies, once capture is on. Capture is off until `storage.inspector.enabled` is set. The empty page says how to turn it on. Timeline shows first byte (TTFB) and Total, which is measured when the response body ends. Copy the request JSON or headers. Copy a response as JSON, and as markdown when a model reply can be extracted. Replay re-sends the trace on the provider path and format; JSON bodies up to 256 KB are stored whole so replay always works, bigger ones are preview-only and replay says so. The header has Manage, which opens Settings retention where traces are cleared; the header Refresh reloads the list. Gate-rejected traces can be filtered from the captured-traces list. |
| Config | Raw `config.json` keys, validation, and an import dry-run. Local-only. Secret values stay hidden; blank or `***` secret writes are refused. Keys that have their own page are read-only. Edit opens that page: tokens and providers use `#/tokens?item=` or `#/providers?item=`, and tunnel, settings, pairing, policies, context, failover, and egress keys open those pages. A missing token or provider name is skipped and the query is cleared. Clicking a key opens a dialog editor with Set and confirmed Unset. Import dry-run renders a git-style diff (hunks, +/-, gap markers) and lists unknown keys the schema will drop. |
| Models | **Merged** catalog: local providers plus probed node backends, keyed by `(providerType, modelId)`. Cards show `via local:…` / `via node:…`. Refresh re-probes; stale node lists are kept when a probe fails. |
| Playground | Talks only to this machine’s `/v1` with a **primary** API token (`proxy` scope). Mesh is automatic: the primary picks local or node backends; you do not paste a worker token here. Optional **Backend pin** (debug) forces local-only or a named node via `x-ocproxy-pin-node`. Model list comes from that token’s `/v1/models` view. The page prepares a hidden playground token. Try in Playground opens `#/playground?playground=true&provider=&model=`. That token is omitted from `ocproxy token list` and the API Tokens page. See [Playground and auto mesh](./guides/playground.md). |
| API Tokens | Create, edit (rename, protocol, providers, expiry, limits, tools mode), rotate, and remove API tokens (`ocproxy token`). The name cell shows the token prefix and wire-format glyphs; the providers cell stacks up to three provider icons with a `+N` chip whose dialog deep-links to each provider's edit dialog. Rows show last used and expiry ("No expiry" when unbounded). Status was removed — expiry and the grace note live in the edit dialog. History shows one token's changes; Audit log shows all of them. Create with no providers picked uses the default, like the CLI. Rotate asks for confirmation. Old `#/clients` links still open it. Create and edit dialogs stay inside the screen and scroll; on a narrow screen they sit above the bottom bar so Save and Generate stay reachable. |
| Providers | Add, edit (base URL, per-format endpoint overrides, API key replace or remove, session, context window, rpm, concurrency, enabled, custom headers, custom icon upload), test, and remove providers; the Default button next to Add Provider picks the default provider or none (`ocproxy provider`). Presets bake in brand icons; custom providers fall back to a two-letter monogram until an icon is uploaded. Built-ins (`opencode-free`) cannot be created, only toggled. Old `#/upstreams` links still open it. Stored keys and secret headers never come back to the browser. Add and edit dialogs use the same screen fit and scroll as the token dialogs. |
| Tunnel | `ocproxy tunnel` in the browser (old `#/cloudflared` links still open it). Start the configured tunnel, start a quick one instead, stop, and rotate quick tunnels, plus named-tunnel actions including create-and-use and a local-only cloudflared install check. A stopped tunnel hides its previous URL. Stopping asks for confirmation, warns when this browser is using that tunnel, and can end tunnel sessions. Preview route shows the zone, the existing record, and what Route DNS would do. Switching to another tunnel or hostname asks first, because sessions on the old hostname are signed out. |
| Tailscale | Tailnet state, serve URL and target, dormant or stale handlers, and the proxy bind. Start or stop serve, turn the tailnet on or off (off removes serve first), move the proxy back to the configured host, switch the bind between loopback and `0.0.0.0` (each writes `host` in config and restarts the proxy), and reset all serve. Stopping asks for confirmation and warns when this browser is using the serve address. |
| Sessions | **Dashboard** tab: browser sessions with the surface each was created on (limit presets 3/5/10/20 or custom 1–50), revoke one, others, all remote, or all (local-only). | **Node tokens** tab (worker): node-session tokens — allowlist, last used, expiry, mint new / revoke. Distinct from sidebar **Nodes** inventory. |
| Settings | Port, host, metrics, dashboard exposure (`ui.expose`, tailscale, cloudflared), session limits, timezone, CORS origins, disk usage, retention, and the inspector capture switch (`storage.inspector.enabled`). Same fields as `ocproxy settings`. Boolean switches and timezone save on change and stay disabled until the server answers. Port, host, session limits, and tools mode keep Save Settings. The capture switch, retention, Sweep orphans, and clear are local-only. Disk usage sizes use B/KB/MB/GB. Global tools mode carries an OpenCode free-lane badge and defaults to `client`; `free_lane.harness_prompt` (off by default) adds the OpenCode harness system prompt; off, the free lane behaves like a clean model. Retention has one Clear data button that opens a dialog to pick the store (usage, logs, audit, inspector, everything) and window (7d–6mo) with a warning about what is lost; each store also has its own dropdown, and inspector has its own section with Clear traces. Sweep orphans removes inspector media folders whose traces are gone. |
| Pairing | Pairing links and the dashboard token (`ocproxy pair`). Minting, setting, and clearing the token are local-only. |
| Backup | Download a backup of chosen bundles and restore one after a dry run. Restore shows a file plan (overwrite/create/unchanged, sizes) before it writes, keeps replaced files, and rolls back if the config does not load. Secrets and nodes only from the local dashboard. |
| Nodes | Primary remote inventory rendered as device cards: status chip, host fingerprint, endpoint, today-vs-cap usage meter, and per-card probe / wake / power / edit / remove. Enroll by scan or paste (multi-token per `host_id`), add/edit, soft caps (**150** default), one **Reset** header button with a node chooser for usage counters (not credentials). Worker dual-role: mint node sessions (show once + QR). Stored tokens are write-only (`has_token` / `token_count`). Ongoing worker list lives under **Sessions → Node tokens**. |
| Egress Endpoints | Card grid of allowed outbound destinations with scheme badges (https/http/socks5), inline probe verdicts (HTTP status + latency), per-card probe/edit/remove menu, a mode banner (direct vs allowlist enforced), and reset to direct. Same store as `ocproxy egress`. |
| Policies | Rules tab: add, edit (id, action, token and model globs, limits), reorder (one Reorder button opens the order), and remove, first match wins (`ocproxy policy rule`). Token, provider, and node limits on the other tabs; provider rows carry brand icons, token rows stack their allowed providers as icons, and node rows show a today/cap usage meter. |
| Context | Budget and trimming, with "use provider window" for no fixed budget, plus per-token overrides: each field either follows the global settings or has its own value (`ocproxy context --token`). |
| Failover, usage, logs | Same controls as the matching CLI. |

Visited pages keep their last state while the dashboard stays open. Refresh
reloads the current page. The current page also refreshes 30 seconds after
its last refresh.

If the service, Tailscale serve, or the tunnel goes away, the dashboard keeps
the session and shows how to start that surface again. Check connection
retries the current page.

Each sidebar page has its own icon. Search sits in the header next to Refresh
and shrinks to an icon on a narrow screen. Ctrl+K still opens it. Collapsed,
the collapse button stays icon-sized, and the nav scrollbar does not take a
column.
Sign out, Settings, and Theme live in the header profile menu, which also shows
the machine hostname, OS icon, version, bind, and port. Theme is a side menu with
`system`, `light`, and `dark`. The OS icon uses a known Linux distro mark when
`/api/status` reports one, otherwise a generic Linux, Windows, macOS, Android, or
iOS mark. An undetected host keeps the letter avatar. Theme is stored as `system`, `light`,
or `dark` in the `theme` cookie, with `theme_resolved` so a dark reload
paints the dark background before the page loads. The login page uses the same
tokens, Inter, favicon, and apple-touch icon. `/favicon.svg`,
`/apple-touch-icon.png`, `/inter.woff2`, and `/theme.js` are served without a
session so the login page can render them. Hashed dashboard assets still need a
session.
