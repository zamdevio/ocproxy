# Queue

Ordered slices. An agent takes the first unchecked slice, finishes it end to
end (checks, commit, push), ticks it, and continues. Group headers are not
gates; order is.

Shipped slices are folded into [`../shipped/README.md`](../shipped/README.md)
and the phase docs keep the durable notes. Only what is still open lives here.

## Remaining

- [x] **Policy rule CLI**: `policy rule list|add|rm` with help leaves,
  validation (positive numbers, limit needs a cap, duplicate ids, unknown id
  on rm), a readable list, and `--json`. Also fixed the action dispatch (it
  read the wrong arg, so `add` silently listed) and flag handling: known
  flags now come from the command tree, and a bare `--rpm` can no longer
  read as 1.
- [ ] **Public docs site**: VitePress app under `apps/docs/`, `docs/*` synced
  (never hand-copied), deploy to Cloudflare Pages. Phase doc:
  [`../phases/docs.md`](../phases/docs.md).
- [ ] **npm publish gate** (parked: needs the owner's npm credentials).
  Package is prepared and `npm pack --dry-run` passes; `prepack` builds.

## Exact next step

Public docs site (VitePress), then publish when credentials are available.
