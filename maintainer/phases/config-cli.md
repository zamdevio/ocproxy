# Phase: config command

`ocproxy config get|set|unset|list|path|paths|validate|export|import|edit|migrate`

Shipped: `path`, `paths`, `list`, `get`, `set`, `unset`, `validate`, `export`.

Pending:

- `import` with a dry-run diff.
- `edit` through `$EDITOR`.
- `migrate` with `schema_version` and a backup.
- Hot reload: the proxy re-reads on mtime change and applies atomically; an
  invalid file is rejected and the last good config stays active.
- `list --sources` showing whether a value came from file, env, or flag.
- `export` redacts secrets unless `--include-secrets`.
