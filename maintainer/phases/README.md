# Phases

Open work only. Shipped phase notes are folded into [`../shipped/README.md`](../shipped/README.md).

**Locked program (2026-12-15):** nodes / gateway / egress / sessions / SEO / one-port merge.

Product decisions + architectural principles (gateway = policy / state, one-port routes, failure reasons, local-first, session control plane) live in [`nodes-gateway.md`](./nodes-gateway.md). Execute in order:

1. [`phase1-cli.md`](./phase1-cli.md) — CLI flags, aliases, TTY, local URLs, docs
2. [`phase2-web.md`](./phase2-web.md) — Web edit + API (CLI stays remove+add)
3. [`phase3-sessions.md`](./phase3-sessions.md) — `sessions list` / `revoke all` / `revoke <id>`
4. [`phase4-seo.md`](./phase4-seo.md) — web noindex; docs `llms.txt` / `llms-full.txt`
5. [`phase5-merge.md`](./phase5-merge.md) — merge gateway into service at `/gateway` on 7410

Fresh chat: read `nodes-gateway.md` first. Do not re-litigate locked decisions. Commit/push only when asked.
