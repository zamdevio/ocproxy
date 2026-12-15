# Queue

Ordered slices. An agent takes the first unchecked slice, finishes it end to
end (checks, commit, push), ticks it, and continues. Group headers are not
gates; order is.

Shipped slices are folded into [`../shipped/README.md`](../shipped/README.md)
and the phase docs keep the durable notes. Only what is still open lives here.

## Remaining

- [x] **CLI polish**: remaining status and list commands use the shared
  formatter, and `--json` returns the same fields as the human output
  inside the core envelope. Phase doc: [`cli-polish.md`](./cli-polish.md).
  Nested help examples can still be filled in later.

- [x] **Config permission check**: refuse to read a group/world-readable
  `config.json` / `secrets.json` with a chmod hint (promised in
  `phases/auth.md`; needs a mode read on the fs port).
- [x] **Dashboard session revocation**: list/revoke sessions over the API so
  one can be dropped without stopping the service.
- [x] **HTTPS-aware cookie**: set `Secure` only behind a genuinely TLS surface;
  do not trust `x-forwarded-proto` from an arbitrary caller.
- [x] **Policy rule CLI**: `policy rule list|add|rm` with help leaves,
  validation (positive numbers, limit needs a cap, duplicate ids, unknown id
  on rm), a readable list, and `--json`. Also fixed the action dispatch (it
  read the wrong arg, so `add` silently listed) and flag handling: known
  flags now come from the command tree, and a bare `--rpm` can no longer
  read as 1.
- [ ] **Public docs site**: VitePress app under `apps/docs/` (scaffolded:
  nav/sidebar generated from the synced content, local search, home page;
  `pnpm --filter @ocproxy/docs build` passes). Remaining: content, then
  deploy to Cloudflare Pages (needs wrangler + CF credentials). Phase doc:
  [`../phases/docs.md`](../phases/docs.md).
- [ ] **npm publish gate** (parked: needs the owner's npm credentials).
  Package is prepared and `npm pack --dry-run` passes; `prepack` builds.

## Exact next step

CLI polish for the remaining status and list commands, then the public docs
site when Cloudflare credentials are available.
