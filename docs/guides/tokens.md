# Tokens and policies

## Client tokens (apps / playground)

Client tokens authenticate the data plane on **`/v1`**. Scope is **`proxy`**
only. The plaintext is shown once; stored credentials are hashes.

```bash
ocproxy token add cursor --upstream go --protocol openai
ocproxy token add ci --upstreams go,console
ocproxy token list
ocproxy token list --json
ocproxy token rotate cursor --grace 24
```

`token list` prints name, prefix, scopes, expiry, status, and upstreams.
`--json` returns those same fields in `data.tokens`.

`--upstreams` limits a token to those providers. An unknown name is dropped
when at least one requested name exists, and a close typo gets a suggestion.
If every name is unknown, the command fails.

A token sees models only for the upstreams it can use. `/v1/models` and the
playground model list follow that access.

## Enrollment tokens (mesh)

Worker node-session tokens are a different product surface: mint with
**`nodes rotate`** (new token each time; default 30d expiry), store on the
primary with **`nodes enroll`** (same `host_id` keeps one node with multiple
tokens). The browser never holds them. See [Nodes and mesh](./nodes.md).

The built-in `opencode-free` upstream lists only free models: `big-pickle`
and ids that end in `-free`.

Policies can set rate limits, body caps, model allow/deny lists, and ordered
rules:

```bash
ocproxy policy client set cursor --rpm 60
ocproxy policy rule add --id deny-demo --action deny --model demo
```

Failed client-token checks are throttled per caller after repeated failures.
