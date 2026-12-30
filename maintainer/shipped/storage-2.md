# Storage — slice 2: retention presets and clear (2026-12-30)

Each store has a retention preset: `never`, `7d`, `14d`, `30d`, `90d`, or `6mo`.
Defaults are usage `30d`, logs `14d`, audit `30d`, and inspector `7d`. `never`
skips the age prune. Inspector traces still stop at 200. The service applies the
windows at start, and writes prune the store they touch. Settings and
`ocproxy storage clear` can drop records older than a window, or empty a store.
Clear and retention writes are local-only.

**Verified** on a copy of this machine's config, share, and state under
`/tmp/ocproxy`, port 17444: `never` kept a 2020 usage day across service start,
`storage clear usage --older-than 30d` removed that day, and the signed-in
Settings page saved usage retention to `never` and cleared a reseeded old day.
Production `127.0.0.1:7410` stayed on schema 6 and `/health` returned `{ ok: true }`.
