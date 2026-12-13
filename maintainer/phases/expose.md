# Phase: expose

`packages/core/src/expose`: reachability only. Tailscale is an exposure surface, never
an upstream or a node. A tailnet device becomes a node only if it runs ocproxy
and is registered with `ocproxy nodes add`.

```ts
interface ExposureProvider {
  name: 'local' | 'cloudflared' | 'tailscale';
  available(): Promise<boolean>;
  start(cfg): Promise<{ url: string; stop(): Promise<void> }>;
  status(): Promise<ExposureStatus>;
}
```

## CLI ownership

Three owners, no overlap:

- `ocproxy expose` chooses the surface and reports status.
  `expose use local|tailscale|cloudflared`, `expose status`.
- `ocproxy tailscale` manages the tailnet surface.
  `status|ip|serve|reset|on|off`.
- `ocproxy tunnel` manages cloudflared tunnels (binary checks live under
  `ocproxy cloudflare`).
  `login|check|list|use|create|set|clear|status|dns|route|url|rotate`.
- `ocproxy cloudflare` is the binary/dependency surface: `check|version|install`.
- `ocproxy service start --host <addr> --port <n>` controls the bind; the
  exposure mode (`ocproxy expose use <mode>`) decides which URL `pair` prints.

## cloudflared

- Quick tunnels by default (random `*.trycloudflare.com`).
- `tunnel rotate` issues a new quick-tunnel hostname. `pair start`, `pair rotate`,
  and `pair url` accept `--tunnel` to rotate before printing.
- Named tunnels: create if missing, self-heal credentials on a new machine
  (suffix + DNS rewrite), fresh ingress YAML on every start.
- Refuse named-tunnel start when not logged in; print recovery commands.
- Handle Cloudflare error 1033 (DNS points at a disconnected tunnel).

## tailscale

- Detect the binary and read `tailscale ip -4`.
- Modes: bind to the tailnet address, or `tailscale serve` in front of the
  local port.
- Two devices on the same tailnet reach each other with no public tunnel.

## Selection

Default is local-only. Exposing is explicit, per run or persisted in config.
