# Architecture

```text
ocproxy.sh          thin entry; sources core/*.sh
core/*.sh           config, tokens, upstreams, deps, process, logs, models
proxy.mjs           HTTP data plane: auth, rewrite, normalize, forward
install.sh          symlink + shell completions
```

Client request path:

```text
client --Bearer client-token--> proxy.mjs
  -> resolve client -> resolve upstream -> auth rewrite -> upstream
```

The proxy never performs full cross-protocol translation; it supports native
pass-through for OpenAI / Anthropic / Gemini and relies on OpenCode's gateway
for translation when those models are used through it.
