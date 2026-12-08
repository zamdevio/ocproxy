# Queue

## Current slot

Foundation: runtime ports, then the CLI skeleton.

## Ordered

1. ~~Runtime ports~~ (shipped)
2. ~~Build + CLI skeleton~~ (shipped)
3. Config store + `config` command (active)
4. Auth: hashed tokens, expiry, admin login
5. Data plane: fetch handler, limits, streaming, logging
6. Policies: token expiry, rules, per-model limits
7. ~~Upstreams adapters, routing, discovery~~ (shipped; upstream CLI pending)
8. Free-tier lane: fingerprint, capture, egress, selftest
9. ~~Nodes registry, gateway router, egress~~ (shipped)
10. ~~Expose: cloudflared tunnels + tailscale~~ (shipped)
11. ~~Usage counters~~ (shipped; metrics pending)
12. Context management (optional)
13. Web dashboard (v1 shipped; CRUD pending)
14. Testing hardening
15. Install, doctor, service, upgrade (service + doctor shipped; upgrade pending)
16. CI + releases
17. npm publish (packaged and ready; not published)

## Exact next step

Finish the runtime port bundle and route `config`/`paths` through it.
