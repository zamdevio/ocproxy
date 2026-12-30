# Storage — slice 1: inspector capture defaults (2026-12-30)

New homes leave `storage.inspector.enabled` unset, and unset means off. Usage,
service logs, and audit still record. Turning capture on is local-only:
Settings **Record inspector traces**, or
`ocproxy config set storage.inspector.enabled true`. The Inspector page stays
available and says how to enable capture. Existing traces stay until cleared.

**Verified live** with the rebuilt CLI on an isolated `OCPROXY_HOME` (port 17441):
a chat with the key unset wrote a usage line and service logs, and wrote no
inspector trace. After enabling the key, the next chat recorded one trace.
The signed-in Settings switch turned capture off; a further chat left the
trace count unchanged, and Inspector showed the enable instructions. Production
`127.0.0.1:7410` stayed up and `/health` returned `{ ok: true }`.
