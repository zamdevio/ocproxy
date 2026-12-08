# Phase: runtime ports

Goal: the **CLI is Bun-only** (one runtime, full package for the user), while
the **packages are runtime-agnostic**: another client can supply Node or edge
adapters and reuse them.

## Ports

```ts
interface RuntimeFsPort { exists; readText; writeText; statKind; listDir; mkdirp; deleteFile }
interface RuntimePathPort { join; resolve; isAbsolute; dirname; basename; extname }
interface RuntimeSystemPort { cwd(); now(); homedir(); env(key); platform; argv; exit(code); pid }
interface RuntimeNetworkPort { fetch(input, init) }
interface RuntimeServerPort { serve({ port, host, fetch }): ServerHandle }
```

## Layout

```
packages/core/src/runtime/
  contracts/   port types
  bun/         Bun adapters (server: Bun.serve)   <- used by the CLI
  node/        Node adapters (server: node:http)  <- for other clients
  factory/     createRuntimeAdapters(kind)
  guards/      assert each port is complete
  exports/     bun.ts | node.ts entry points
```

## Rules

- No `node:*` or `bun:*` import outside `runtime/*` and tests.
- The universal entry exports contracts and factory only.
- The proxy is written against the Fetch API (`Request`/`Response`) and gets
  the server and network ports from the runtime bundle.
- The CLI selects the Bun adapter at startup. It never selects Node.
- `packages/*` stay private. SDK-shaped for cloning, not a published library.

## Acceptance

- `grep -r "node:" packages/*/src` is empty outside `runtime/`.
- The same proxy handler runs under the Bun and Node adapters in tests.
