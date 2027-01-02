# Demo recording

The demo uses a throwaway home and a local fake provider; it never touches your
real ocproxy home or provider keys.

```bash
export OCPROXY_HOME=/tmp/ocproxy-demo-$$ 
OCPROXY_DEMO_PORT=7410 OCPROXY_DEMO_PROVIDER_PORT=7421 bun scripts/demo/seed.ts
DEMO_PROVIDER_PORT=7421 bun scripts/demo/fake-provider.ts &
bun apps/cli/src/index.ts service start --remote local
bun apps/cli/src/index.ts pair start --remote local
```

The seed prints a throwaway API token. Send a few requests to
`http://127.0.0.1:7410/v1/chat/completions` with that token, then record the
dashboard pages: Overview, API tokens, Providers, Playground, Policies, Usage.

Before publishing, check every frame for real usernames, hostnames, home
paths, tailnet names, tunnel URLs, emails, browser tabs, notifications, and
terminal history. Delete the temporary home and stop the fake provider and
service when finished.
