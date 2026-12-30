# Backup and restore

`ocproxy backup` writes selected parts of an install to one archive and
restores them on the same or another machine.

```bash
ocproxy backup bundles
ocproxy backup export
ocproxy backup export --all --save-to ~/ocproxy.ocbackup
ocproxy backup import ~/ocproxy.ocbackup --dry-run
ocproxy backup import ~/ocproxy.ocbackup --only config,secrets --yes
```

## Bundles

| Bundle | Contents | Password |
|--------|----------|----------|
| `config` | `config.json`: settings, clients (token hashes), policies | optional |
| `secrets` | `secrets.json`: provider keys and the free-lane identity | required |
| `nodes` | `nodes.json`: mesh nodes and their tokens | required |
| `state` | `state/ocproxy.db`, leftover usage JSONL, dashboard sessions, tunnel timing | optional |
| `logs` | service logs, leftover audit and inspector JSONL, inspector media | optional |

Usage, audit, and inspector live in `state/ocproxy.db`. A backup that includes that
file restores those rows. An older backup that only has the JSONL files is imported
on the next read.

`export` writes `config` and `state` by default. `--include` picks bundles
(`--include config,secrets,nodes`), and `--all` takes every bundle.

## Passwords

Bundles that hold credentials need a password. The whole archive is then
encrypted (scrypt and AES-256-GCM) and saved as `.ocbackup`. Without
credentials it is a plain `.zip`, unless `--encrypt` asks for a password anyway.
`--plaintext` writes credentials without a password and prints a warning.

The password comes from `--password-file`, then `OCPROXY_BACKUP_PASSWORD`,
then a hidden prompt in a terminal. Archives are written with owner-only
permissions. A lost password cannot be recovered.

## Restore

`import` overwrites only the bundles it restores: every bundle in the archive,
or the ones named with `--only`. `--dry-run` lists each file as `create`,
`overwrite`, or `unchanged`. Without `--yes` the command asks in a terminal and
refuses otherwise.

Before writing, files that will be replaced are saved to
`state/backups/pre-import-<time>.zip`. If the restored config does not load,
every change is rolled back. Only files that belong to a known bundle are
restored, so an archive cannot write elsewhere on disk.

A running service picks up a restored config on its next request. Run
`ocproxy service restart` to load restored secrets, nodes, and sessions.

## Dashboard

The Backup page offers the same bundles, passwords, dry run, and restore.
Secrets and nodes can only be backed up or restored from the local dashboard
(127.0.0.1). Over a tunnel or the tailnet those bundles are not offered, and
the API refuses them.

`ocproxy config export` still prints a redacted config for scripts and diffs.
`ocproxy config import FILE` (and Settings → Import in the dashboard) reads it
back: every `***` keeps the value this config already has at that path, so
token hashes and provider keys survive the round trip. A `***` for a token or
provider this config doesn't have is refused. The CLI replaces the whole
config unless you pass `--merge`; the dashboard merges unless you tick
"Replace the whole config".
