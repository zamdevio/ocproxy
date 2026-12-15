# Phase 4 — SEO / robots / llms

**Depends on:** none strictly; ship anytime.  
**Next:** [`phase5-merge.md`](./phase5-merge.md).

## Goal

Private dashboard stays uncrawlable. Public docs are discoverable and LLM-friendly.

## `apps/web` (private per-user dashboard)

- `apps/web/public/robots.txt`: `User-agent: *` / `Disallow: /`
- [`apps/web/index.html`](../../apps/web/index.html): meta `robots` = `noindex, nofollow, noarchive`
- Bland private title; do not invite indexing with marketing OG

## `apps/docs` (public site `https://theocproxy.pages.dev`)

- `apps/docs/public/robots.txt`: allow + `Sitemap:`
- VitePress head (og/twitter) in [`.vitepress/config.mts`](../../apps/docs/.vitepress/config.mts)
- `apps/docs/public/llms.txt` — short product map + canonical doc links
- `apps/docs/public/llms-full.txt` — longer: install, pair, service, nodes/gateway, endpoints
- Fix deploy project name to **`theocproxy`** in [`apps/docs/package.json`](../../apps/docs/package.json) when redeploying (today it still says `ocproxy`)

## Done when

- Dashboard responses/assets discourage crawling.
- After deploy: `/robots.txt`, `/llms.txt`, `/llms-full.txt` on the docs site.
