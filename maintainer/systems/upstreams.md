# Upstreams

Adapter contract: `fetchModels`, `buildUrl`, `applyAuth`, `request`.

Types: `opencode-free`, `opencode-go`, `opencode-console`, `openai`, `anthropic`,
`google`, `openai-compatible`.

Routing: `<upstream>:<model>` forces upstream; provider-alias prefixes stripped;
otherwise first upstream whose catalog contains the model; no match → 400 with list.
Model catalogs cached 6h in `data/cache/models/`.
