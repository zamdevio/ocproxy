# Console close-out

The remaining done-when items landed: a live browser pass, and the production
service rebuilt and restarted on the new bundle.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17439):
unauthenticated `/` redirects to `/login`; `/health` is `{ ok: true }`; after
sign-in, every sidebar page loaded, including `#/upstreams`, `#/clients`, and
`#/cloudflared` aliases. Providers shows Add Provider; Settings shows
`ui.expose`. Light theme and the mobile More drawer (Monitor / Routing /
Access / Exposure / System) both worked. The production service on
`127.0.0.1:7410` was then started on that same rebuilt bundle and `/health`
returned `{ ok: true }`.
