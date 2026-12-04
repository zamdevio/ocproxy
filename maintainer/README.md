# Maintainer hub — ocproxy

Contributor-only docs. User docs live in [`../README.md`](../README.md).

## Start here

| Doc | Role |
|-----|------|
| [`phases/focus.md`](./phases/focus.md) | Current phase + ordered backlog + rules |
| [`systems/README.md`](./systems/README.md) | Durable engineering maps |
| [`agents/README.md`](./agents/README.md) | Agent onboarding and rules |
| [`shipped/README.md`](./shipped/README.md) | Closed work receipts |

## Guiding rules

- The runtime stays in `proxy.mjs` (Node); shell only orchestrates.
- CLI is thin: `ocproxy.sh` sources `core/*.sh`.
- Secrets never enter logs or `/health`.
- One upstream registry, many named clients.
- Phases land one at a time; each has a `focus.md`.

Session noise goes in `maintainer/temp/` (gitignored).
