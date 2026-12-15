# CLI

The registry in `apps/cli/src/registry.ts` is the command tree. Help,
completions, and snapshots are generated from it.

Human output goes through `apps/cli/src/style.ts` and `apps/cli/src/output.ts`.
`--json` wraps the same facts in the core envelope from
`packages/core/src/output-contract.ts`.

The service uses one port. Default `7410`, or config `port`, or `--port`.
A busy port fails and names the holder. `--yes` stops that holder only when
it is ocproxy. Default host is `127.0.0.1`. Tailscale pairing binds `0.0.0.0`
unless `--host` is set.

`pair start`, `rotate`, `restart`, and `url` accept `--tunnel` and `--serve`.
Tunnel progress uses the shared `[ocproxy]` lines. After the public URL
appears, DNS and health checks stop after 15 seconds.

Fish completions describe commands and flags. Right arrow accepts a unique
match or the shared prefix. `completions auto` detects the shell, and
`install` remains an alias.

A missing Tailscale binary is treated as unavailable, so local pairing works
on machines without Tailscale.
