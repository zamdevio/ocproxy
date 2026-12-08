# Phase: config command

`ocproxy config get|set|unset|list|path|edit|validate|migrate|export|import`

- `validate` runs the zod schema and prints every problem with its path.
- `export` redacts secrets by default; `--include-secrets` is explicit.
- `import` merges or replaces with a dry-run diff first.
- Hot reload: the proxy re-reads on mtime change and applies atomically; an
  invalid file is rejected and the last good config stays active.
- Env overrides are listed in `config list --sources`, showing which value
  came from file, env, or flag.
