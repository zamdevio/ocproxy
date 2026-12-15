# Upstreams

Adapter contract: `fetchModels`, `buildUrl`, `applyAuth`, `request`.

Types: `opencode-free`, `opencode-go`, `opencode-console`, `openai`, `anthropic`,
`google`, `openai-compatible`.

Routing: `<upstream>:<model>` forces upstream; provider-alias prefixes stripped;
otherwise first upstream whose catalog contains the model; no match → 400 with list.
Model catalogs cached 6h in `data/cache/models/`.
The cache shape is `{ v: 2, at, ids }`. A plain id array is still read.
`models --refresh` and `/api/models?refresh=1` fetch again. A failed refresh
keeps the previous catalog.

Custom upstream headers are sent on upstream requests and model fetches.
Secret-looking header values are redacted.

`opencode-free` lists only free models. When the catalog has no cost info,
the filter keeps `big-pickle` and ids ending in `-free`.

A client token lists models only for the upstreams it can use.
