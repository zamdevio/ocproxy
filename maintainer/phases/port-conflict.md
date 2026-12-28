# Phase — Port conflicts across Windows and WSL (proposed)

**Status: QUEUED 2026-12-28 — third in the work order, after dashboard-config and
protocol translation. Do not start before both are done.** Pick up as its own phase. Verify the WSL
networking claims below on a real machine before writing code.

## Problem

ocproxy defaults to port 7410 on Windows and on Linux, so a Windows install and a WSL
install on the same PC both reach for 7410. When they clash, the error should say who
holds the port (another ocproxy, and on which side), not just "address in use".

## Rules

- **Fail fast, never fall back.** Bind the configured port. On address-in-use, stop with
  a message that names the port and says how to pick another one (`ocproxy config set
  port N`). Never move to a different port on your own.
- **Name the other occupant when it is ocproxy:**
  - from Windows: "another ocproxy is using port 7410 from WSL";
  - from WSL: "another ocproxy is using port 7410 from Windows";
  - platform unknown: "another ocproxy is using port 7410".
- **`--yes` never stops a process on the other side.** It can only stop an ocproxy it
  can see and own on the same OS (as today).

## What exists today

`claimPort` in `apps/cli/src/services.ts` already fails fast with no fallback. It lists
the holders it can find on the same OS (`findPortOwners`), says whether a holder is
ocproxy, prints stop instructions, and offers `--yes` to stop an ocproxy holder.
It cannot see across the Windows/WSL boundary. A holder on the other side comes out as
"the owning process could not be identified", or as a relay process.

## Networking context (verify before building)

- **WSL1** shares the Windows network stack. Both instances contend for the same port.
  This is the case where detection matters most.
- **WSL2, NAT mode** (the default; this machine uses `networkingMode=nat`): its own
  virtual network and interfaces, so binding 7410 inside WSL2 does not collide with
  Windows binding 7410 on its own interfaces. Two edges to check:
  - With `localhostForwarding` (on by default), a WSL2 listener is relayed to Windows
    `localhost:7410` (`wslrelay`). Windows ocproxy may then get address-in-use on
    127.0.0.1, or the relay may lose to the Windows process.
  - Either way, a Windows browser opening `localhost:7410` reaches whichever instance won,
    which may not be the one the user meant.
- **WSL2, mirrored mode** (`networkingMode=mirrored`): WSL shares the Windows interfaces
  and ports, so it behaves like WSL1 for conflicts.
- **The real friction is reachability**: reaching the WSL instance from a Windows browser
  or from the LAN, where a port clash, the relay, or a firewall rule gets in the way. The
  detection and the clear error message are the mitigation.
- Observed on this machine (2026-12-28): `ss -ltnp` inside WSL lists the user's service
  as `bun.exe` (pid 409127) on `0.0.0.0:7410`. Work out why a Windows binary appears in
  WSL's socket table before relying on `ss` or `/proc` to tell the sides apart.

## Detection sketch

1. **Probe the port, don't guess from processes.** After address-in-use, request
   `GET http://127.0.0.1:<port>/health` (and the host address when it isn't loopback).
   A response that identifies ocproxy (for example an `x-ocproxy-instance` header or a
   `platform` field: `win32`, `wsl1`, `wsl2`, `linux`, `darwin`) names the occupant and
   its side. Nothing secret is exposed; the probe needs no auth. This works the same in
   both directions.
2. **Know your own side.** WSL via `/proc/sys/fs/binfmt_misc/WSLInterop` or `WSL_DISTRO_NAME`;
   WSL1 vs WSL2 from the kernel release (`microsoft-standard` = WSL2); NAT vs mirrored from
   `wslinfo --networking-mode` when available.
3. **Process lookup is a fallback** on the same OS (today's `findPortOwners`). Crossing
   via `powershell.exe Get-NetTCPConnection` from WSL is slow; use it only when the probe
   gets no answer.
4. If nothing identifies ocproxy, keep today's message ("held by pid N (name)" or "could
   not be identified") and the `config set port` hint.

## Surfaces

- `service start`, `pair start`, foreground `start`: the claimPort message.
- `doctor`: the port check shows the occupant and side ("7410 in use by ocproxy on WSL").
- Dashboard: nothing new. The service is already running when the dashboard is up.

## Done when

- Unit tests for side detection and message selection (fake probe, fake platform).
- Live check on WSL1 or mirrored mode (real conflict), and on WSL2 NAT with
  `localhostForwarding` (relay case), both directions.
- `docs/guides/service.md` gets a "Windows and WSL on the same PC" note: pick different
  ports, and which instance `localhost:7410` reaches.
