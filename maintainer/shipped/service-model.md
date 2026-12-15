# Service surface + systemd removal (S3, 2026-12-09)

- Owner decision: systemd is gone (cross-platform CLI) and the service model
  follows opencode — start once, connect/reconnect after that.
- `ocproxy service start|stop|restart|status|logs [--port --host --fg]` is
  the single service surface (dashboard + data plane, one port); top-level
  `start|stop|restart|status` and `logs` are removed.
- `pair` / `pair rotate` mint fresh single-use links over the loopback-only
  `POST /api/pair/mint` control route without restarting the service —
  dashboard sessions survive; restarts only happen when the bind address
  must change (tailscale needs 0.0.0.0).
- Verified live: stop/start/status, mint-without-restart (pid survives),
  single-use link (2nd use → /login), forwarded mint → 403, completions
  regenerated from the command tree.
