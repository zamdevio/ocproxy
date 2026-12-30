# Storage — slice 5: audit and inspector on SQLite (2026-12-30)

Audit reads come from `state/ocproxy.db`. Inspector list, replay, media lookup,
and the live event snapshot read `inspector_traces`. The first read imports the
current JSONL files, and later JSONL lines are upserted so a trace written only
to the file still shows up. `appendAudit` and `recordTrace` still write JSONL.
Retention and clear delete the matching rows. Dropping an inspector row also
removes that trace's media folder. Bodies and media stay files. Config
`schema_version` stays 6.

**Verified:** on a copy under `/tmp/ocproxy`, audit JSONL and SQLite both held
1271 rows, and inspector JSONL and SQLite both held 200 traces. Temp-home tests
imported audit and inspector JSONL, and pruning an old trace removed its row
and media folder. The rebuilt CLI served that copy on `127.0.0.1:7410`, and the
Inspector page listed the imported traces.
