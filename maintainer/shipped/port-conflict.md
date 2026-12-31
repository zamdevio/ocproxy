# Port conflicts across Windows and WSL

**Landed 2026-12-30.** WSL networking claims were verified on this machine before
coding: WSL2 NAT (`wslinfo --networking-mode` is `nat`), localhost forwarding on, and
`ss` showing `bun.exe` because the Linux Bun binary is named `bun.exe`, not because
the holder is Windows. Windows `localhost:7410` is held by `wslrelay.exe` and reaches
the WSL listener. WSL can still bind 7410 while Windows holds 7410. WSL1 and
mirrored-mode real conflicts were not available here.

- **Bind still fails fast. No port fallback.**
- After address-in-use, `/health` is probed. The body stays `{ ok: true }`.
  Headers `x-ocproxy: 1` and `x-ocproxy-side` name the occupant.
- From Windows the message can say the other ocproxy is on WSL; from WSL it
  can say Windows. Same-side conflicts keep the pid and stop instructions.
- `--yes` stops only a same-OS ocproxy. It never stops `wslrelay` or the other side.
- `doctor check` reports `7410 in use by ocproxy on WSL` (or Windows).

**Verified live** on isolated homes: same-side second start names the other
ocproxy and keeps the `config set port` hint; doctor names WSL; `--yes`
replaced the isolated holder; Windows localhost reached the WSL listener and
saw `x-ocproxy-side: wsl2`. Cross-side start failure on this NAT host does
not happen, which matches the verified networking.
