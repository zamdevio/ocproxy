# Dashboard

`ocproxy pair` prints a single-use link. It checks the dashboard files first.
`ocproxy pair assets --install` reinstalls them when they are missing. Opening it sets an HttpOnly session
cookie. Later visits use that cookie until the session expires or is revoked.

## Pages

| Page | What it does |
|------|----------------|
| Overview | Traffic, upstream share, managed services, and a node-gateway panel (`http://{host}:{port}/gateway`, on/off attach, node counts with reasons). Stopping or restarting the proxy asks for confirmation because the dashboard goes offline with it. |
| Inspector | Recent requests, timing, headers, and bodies. Copy the request JSON or headers. Copy a response as JSON, and as markdown when a model reply can be extracted. |
| Models | Catalog per upstream. Refresh asks upstreams again and keeps the previous list when every refresh fails. Each card can copy the model id. Details open in a side panel. |
| Playground | Sends a prompt with a client token. The model list comes from that token. Use default token creates or replaces `default` and assigns every configured provider. |
| Clients | Create, rotate, and remove client tokens. Rotate asks for confirmation. |
| Upstreams | Add providers and more than one custom header. |
| Cloudflared | Start, stop, and rotate quick tunnels, plus named-tunnel actions. A stopped tunnel hides its previous URL. Stopping the tunnel asks for confirmation, and warns when this browser is using that tunnel. |
| Tailscale | Status, serve start and stop, and tailscale on or off. Stopping serve asks for confirmation, and warns when this browser is using the serve address. |
| Sessions | Active dashboard sessions, last seen, request count, and a label. The default limit is 5. Presets are 3, 5, 10, and 20, or a custom number from 1 to 50. Going over the limit revokes the oldest idle sessions. |
| Settings | Port, host, metrics, dashboard exposure, and CORS origins. |
| Nodes | Add, edit (URL, label, soft cap, token replace), enable/disable, probe, wake, rotate counters, and remove. Soft-cap default is **150**. Host fingerprint (`os`/`arch`/`hostname`/`user`) after probe. Node tokens are write-only (`has_token`); the secret is never shown again. Same model as `ocproxy nodes set` / probe / enable. |
| Egress | Add, edit, remove, reset to direct (empty allowlist), and probe. Same store as `ocproxy egress`. |
| Policies, context, failover, usage, logs | The same controls as the matching CLI commands. |

The Overview gateway panel points at `/gateway` on the same service as the
dashboard (on/off attach; no second process or pair/tunnel story).

Visited pages keep their last state while the dashboard stays open. Refresh
reloads the current page. The current page also refreshes 30 seconds after
its last refresh.

If the service, Tailscale serve, or the tunnel goes away, the dashboard keeps
the session and shows how to start that surface again. Check connection
retries the current page.

Theme is stored in the `theme` and `theme_resolved` cookies so a dark reload
paints the dark background before the page loads.
