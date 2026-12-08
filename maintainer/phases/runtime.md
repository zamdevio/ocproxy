# Phase: runtime ports

Make packages runtime-agnostic so Node can be added later without touching call
sites. Bun is the only adapter for now.

## Ports

```ts
interface RuntimeFsPort { exists; readText; writeText; statKind; listDir; mkdirp; deleteFile }
interface RuntimePathPort { join; resolve; isAbsolute; dirname; basename }
interface RuntimeSystemPort { cwd(); now(); platform; homedir(); env(key) }
interface RuntimeNetworkPort { fetch(input, init) }
interface RuntimeServerPort { serve(opts): ServerHandle }
```

## Layout

```
packages/core/src/runtime/
  contracts/   port types
  bun/         Bun adapters (server uses Bun.serve)
  node/        later: node:fs, node:path, node:http
  factory/     createRuntimeAdapters(kind)
  guards/      assert each port is complete
  exports/     bun.ts | node.ts entry points
```

## Rules

- No `node:*` or `bun:*` import outside `runtime/*` and tests.
- Universal entry (`packages/core/src/index.ts`) exports contracts and factory
  only. Runtime-specific code is imported from `runtime/exports/<kind>`.
- The proxy receives a server port; it never imports `Bun.serve` directly.
- The CLI picks the adapter at startup: Bun now, Node later.
- `packages/*` stay private. This is SDK-shaped for cloning, not a published
  library.

## Acceptance

- A grep for `node:` / `bun:` in `packages/*/src` (excluding `runtime/`) is empty.
- Swapping the adapter in tests changes no call site.
