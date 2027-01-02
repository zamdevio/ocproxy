# Security policy

## Reporting a vulnerability

Please do not open a public issue for security problems. Report them privately
through the repository's **Security → Report a vulnerability** form (GitHub
Security Advisories) at:

https://github.com/zamdevio/ocproxy/security/advisories/new

Include the affected version or commit, your platform, reproduction steps, and
the impact. We will acknowledge the report and coordinate a fix and disclosure.

## Handling secrets

Provider keys and secrets live in `secrets.json` with owner-only permissions
(`0600` on Linux and macOS). When sharing logs, config exports, or screenshots,
redact tokens and provider keys. `ocproxy doctor check --json` is safe to share
for environment diagnosis, but review it for hostnames and paths if your setup
is sensitive.
