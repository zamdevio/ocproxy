# Paths, config store, services, policy, cross-platform CI

- Cross-platform path set: config/data/state/cache/logs/runtime for Linux XDG,
  macOS Library dirs, and Windows AppData, with `OCPROXY_HOME` and per-dir env
  overrides. Tests cover all three platforms.
- `createConfigStore`: zod-validated, atomic `tmp` + rename, `0600`, pid lock
  with stale-lock recovery. CLI `config path|paths|list|get|set|unset|validate|export`.
- Background services: `start` detaches by default and is idempotent (prints the
  running instance instead of starting another), `-fg/--foreground` attaches,
  `status`, `stop`, `restart`, `logs [--follow]`, `ui start|status|stop`.
  Ports default to 7410 (proxy) and 7411 (dashboard), with the next free port
  chosen automatically.
- `policy client|upstream|rule` edits config through the store; rules are
  enforced in the proxy (deny, rpm, max output tokens).
- `doctor` reports platform, paths, config, services, ports, and optional
  binaries. `doctor check` creates missing directories on first run;
  `doctor install` creates them explicitly when that fails.
- Cross-platform CI matrix (Ubuntu, macOS, Windows) plus multi-target release
  binaries.
