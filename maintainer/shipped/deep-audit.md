# Shipped: deep bug audit round

A second repo-wide audit covered proxy/core, CLI/service/exposure, and the
dashboard API/UI. Fixed issues:

- **Proxy/core** — Node HTTP adapter request abort, path-forced provider
  allowlist enforcement, ordered rules/context before mesh dispatch and mesh
  usage recording, expired mesh token selection, IPv4-mapped metadata guard,
  unlimited inspector orphan sweep, secret header split into `secrets.json`,
  config-loader cache key including secrets/legacy failover, concurrency-exhaustion
  429, context content-truncation application and truncate-middle overlap,
  Gemini thought decoding and `systemInstruction` encoding, translated SSE
  ending after error events, stale versioned catalog fallback, native Google
  streaming path encoding, malformed expiry fail-closed, and detached spawn log
  fd cleanup.
- **CLI/service** — binary upgrade downloads/stages before stopping services,
  POSIX `.old` backup, awaited rollback with original plan, semver prerelease
  comparison, tunnel restart mode preservation in upgrades, stopped-service
  revoke-all clearing persisted sessions, tailnet rebind to configured host,
  stale serve port detection, tunnel foreground target port recording, shared
  Cloudflare login cert backup/restore, consistent check exit semantics, backup
  header/KDF validation and state-DB rollback snapshot, boolean `--flag=false`
  parsing, missing `--no`/`-n` flags, doctor invalid-config fallback, installer
  without HOME, log truncate/follow reset, and autostart config persistence.
- **Dashboard/web** — onboarding retention ordering, provider icon CSRF and
  delete error handling, per-format endpoint overrides preserved, Tailscale
  unexpose session default respected, tunnel switch confirmations for create/use
  and quick→named, named-tunnel Overview restart, log snapshot service names and
  backlog merge, local-only DELETE revoke-all, Playground capability gating and
  deep-link selection, local-only raw settings controls, public `view` default,
  CORS preflight origin check, capability remedy deep link, token/provider
  hash-item fetch, paged table clamping, preset wire-format selection, command
  palette Config/Pairing, node enrollment copy, dynamic model quickstart origin,
  and mock settings/models/presets/rules fixes.
