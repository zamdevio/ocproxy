# Tokens and policies

## API tokens (apps / playground)

API tokens authenticate the data plane on **`/v1`**. Scope is **`proxy`**
only. The plaintext is shown once; stored credentials are hashes.

```bash
ocproxy token add cursor --provider go --protocol openai
ocproxy token add ci --providers go,console
ocproxy token list
ocproxy token list --json
ocproxy token rotate cursor --grace 24
ocproxy token update cursor --rpm 60 --expires 30d
ocproxy token rename cursor cursor-laptop
ocproxy token audit cursor
```

Without `--providers`, `token add` gives the token the default provider, or
every enabled one when no default is set (leaving out `opencode-free` when
others exist). The dashboard's Create Token follows the same rule and says
which providers it picked.

`token update` changes any of providers, expiry, protocol, rpm, allow/deny
lists, body cap, and tools mode in one call; `--rpm none` and `--max-body none`
clear a limit, `--tools-mode default` clears the mode, and a bare `--allow` or
`--deny` clears that list. `token audit [name]` shows who changed what and
when, following a token through renames. The CLI and the dashboard (Edit,
History, Audit log) go through the same code, so they accept and refuse the
same values.

`token rotate` mints a new token; the old one keeps working for the grace
window (`--grace` hours, default 24; `--no-grace` cuts it off now). `token
list` shows `grace` while both work. The dashboard's Rotate uses the same
24-hour window.

`--expires` takes `never`, an ISO date, or a span such as `30d`, `12h`, or
`30m`, here, in `policy token`, and in the dashboard.

`--scopes` takes a comma list from `proxy` and `usage`. A `proxy` token
calls the data plane; a `usage` token reads only its own usage rollup via
`GET /v1/usage?since=7d` (totals, by-client, by-provider, by-day; no bodies,
no inspector traces). The scopes are separate: a `proxy` token cannot read
usage, and a `usage` token cannot call the proxy. `token list` prints name,
prefix, scopes, expiry, status, providers, and the formats inherited from
those providers. `--json` returns those same fields in `data.tokens`.
`token get` includes the same `formats` list.

`--providers` limits a token to those providers. An unknown name is dropped
when at least one requested name exists, and a close typo gets a suggestion.
If every name is unknown, the command fails.

A token sees models only for the providers it can use. `/v1/models` and the
playground model list follow that access. `--allow` and `--deny` take model
globs (`*` matches anything); a denied glob wins, and `/v1/models` hides
models the token cannot call.

## Enrollment tokens (mesh)

Worker node-session tokens are a different product surface: mint with
**`nodes rotate`** (new token each time; default 30d expiry), store on the
primary with **`nodes enroll`** (same `host_id` keeps one node with multiple
tokens). The browser never holds them. See [Nodes and mesh](./nodes.md).

The built-in `opencode-free` provider lists only free models: `big-pickle`
and ids that end in `-free`.

The free gate can reject a request because of the tools it carries. With
`tools_mode: merge` the caller's tools are added to the OpenCode roster, and a
roster shaped like another agent's (Cursor, for example) gets
`429 FreeUsageLimitError` even when the quota is fine. ocproxy labels these
responses `x-ocproxy-reason: free-gate-tools`, does not retry them on other
egress routes or nodes, and marks them "gate" in the inspector and
`ocproxy usage`. Chat-only clients can use the template roster:

```bash
ocproxy policy token set cursor --tools-mode template
```

The global default is `client`: only the caller's tools go out. `merge`
adds the caller's tools to the OpenCode roster; `template` sends the OpenCode
roster only. `free_lane.harness_prompt: true` adds the OpenCode harness (default is off, a clean model)
system prompt so the free lane answers as a clean model, but the gate may
reject those requests.

Clients that need their own tools to work should use a paid provider.

Policies can set rate limits, body caps, model allow/deny lists, and ordered
rules:

```bash
ocproxy policy token set cursor --rpm 60
ocproxy policy rule add --id deny-demo --action deny --model demo
ocproxy policy rule add --action limit --token 'ci-*' --rpm 30
```

`ocproxy policy rule set deny-demo --model 'demo-*'` edits a rule in place,
`policy rule move deny-demo --to 0` changes its place, and the dashboard's
Policies page does the same.

`--token` and `--model` take globs (`*` matches anything); leaving one out
matches every token or model. The first matching rule wins. `policy client`
and `--client` still work as older names for `policy token` and `--token`.

Failed token checks are throttled per caller after repeated failures.
