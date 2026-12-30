# Schema version guard

`schema_version` is read-only on the Config page. `ocproxy config set`,
`ocproxy config import`, and `POST /api/config/key` refuse to change or unset
it while the file loads.
A hand-edited newer number makes the file unloadable, so the same command can
restore this CLI's version, and the Config page offers Restore supported schema.

**Verified** on a copy of this machine's config, share, and state under
`/tmp/ocproxy`, with a separate runtime dir and port 17443: setting
`schema_version` to 8 was refused and the copy stayed at 6. After the copy was
hand-edited to 8, other writes failed, the Config page showed the reload error
and the restore button, and restore wrote 6 and cleared the error. Production
`127.0.0.1:7410` stayed on schema 6 and `/health` returned `{ ok: true }`.
