# Console slice 2 — provider naming

Decision D1: every label, command, page, and message a person reads says
**provider**. Config keys and JSON response keys stay (`upstreams`,
`defaults.upstream`, `upstreams_defaulted`). Internal modules stay.

- CLI: `ocproxy provider` and `policy provider`. `upstream` and
  `policy upstream` remain hidden aliases. `--providers` / `--provider` are
  the documented flags; `--upstreams` / `--upstream` still work.
- API: `/api/providers*` and `/api/policies/providers/:name`. Older
  `/api/upstreams*` paths rewrite onto the new ones.
- Dashboard: `#/providers`, with `#/upstreams` aliased. Policies tab
  `type=providers`; old `type=upstreams` still opens it. Models labels the
  vendor separately from the configured provider.
- Docs, help snapshots, and completions use the new names.
- Guards: visible CLI help fails on "upstream" except older-name lines;
  dashboard copy fails on leftover Upstream labels.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17422):
`provider list` and hidden `upstream list`, `policy provider` and
`policy upstream`, `token add --providers|--provider|--upstreams`, help lists
`provider` and hides the alias, paired `GET /api/providers` and
`GET /api/upstreams` both return `{ types, upstreams }`, and the served bundle
includes Providers / Add Provider / `#/providers` plus the `upstreams → providers`
hash alias. Browser click-through was not available in this session.
