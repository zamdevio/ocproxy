# BUG-056 verification — replay of an oversized captured body

**Verified 2026-12-31** on the primary instance (`~/.config/ocproxy`, port 7410,
running the console-polish-0 bundle).

## What was checked

- The largest captured free-lane trace in `state/ocproxy.db`
  (`req_myakbx2a_3e`) stores a **216,544-byte** JSON request body — past the
  old 32 KB preview cap and within `REPLAY_BODY_LIMIT` (256 KB).
- `JSON.parse` succeeds on the stored body with no truncation marker inside
  the JSON (the earlier `"body truncated"` phrase was quoted text inside a
  message string, not a cap marker).
- `ocproxy inspector replay req_myakbx2a_3e` sent the whole body to the
  recorded provider and returned **HTTP 200** with a real streamed completion
  (~11 s). Under v0.4.0 this failed with
  `captured body is truncated or not valid JSON`.

## Result

BUG-056 moved to the shipped index in this batch. The regression tests in
`packages/proxy/src/handler.replay.test.ts` cover the boundary cases
(≤256 KB stored whole, >256 KB preview with the replay-too-large marker,
non-JSON preview unchanged).
