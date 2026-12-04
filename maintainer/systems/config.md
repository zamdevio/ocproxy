# Config

Target shape (not yet implemented):

```json
{
  "upstreams": {
    "go": { "type": "opencode-go", "api_key": "oc_sk_...", "session": "ses_...", "requires_session": true },
    "console": { "type": "opencode-console", "api_key": "oc_sk_..." }
  },
  "clients": {
    "cursor": { "token": "...", "upstream": "go", "protocol": "openai" }
  }
}
```

- `config.json` is chmod 600 and gitignored.
- On migration, legacy `cursor_token` becomes client `cursor`.
- CLI and UI must use a single writer / lock to avoid races.
