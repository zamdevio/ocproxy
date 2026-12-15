# Secrets split and token model

## Secrets split (P3.1)

- `packages/core/src/secrets.ts`: `config.json` is redacted by construction —
  every store write moves plaintext secrets (upstream `api_key`/`session`,
  legacy client/admin tokens, `proxy_token`, `identity.authorization`) into a
  `0600` `secrets.json` beside the config, and `loadConfig` overlays them back
  before validation. Verified: new writes land in the secrets file, legacy
  configs migrate on first write, unsetting removes the secret, `config
  export`/`list` stay redacted, and the proxy still sees effective values.

## Token model (P3.2)

- Scopes (`proxy`, `gateway`) on every client credential: the data plane
  requires `proxy`, the gateway requires `gateway`; missing scopes get a clear
  403. `token add|update --scopes`.
- Rotation with a grace window: `token rotate NAME --grace 24` keeps the old
  hash valid until `grace_expires_at` (`--no-grace` kills it immediately);
  `token list` shows the `grace` status. Verification checks the primary hash
  first, then the previous hash inside its window.
- Audit trail without secrets: `<state>/audit.jsonl`, one JSONL line per token
  or upstream mutation (`token.created`, `token.rotated`, `upstream.enabled`,
  …) with credential prefixes only. `token audit [NAME]` reads it back.
