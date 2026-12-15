# Sessions

Dashboard sessions are HttpOnly cookies. The server stores a SHA-256 hash of
the cookie value in `<state>/sessions.json`, mode `0600`. The file keeps the
hash, CSRF token, public id, created time, last seen time, request count, and
a truncated user-agent label. The list API returns the public id, not the
cookie.

`ui.session_max` defaults to 5 and accepts 1 through 50. When a new session
would exceed the limit, the oldest idle sessions are revoked. Sessions survive
a service restart.

`GET /api/sessions` lists public id, created, seen, requests, label, and
whether the row is the current session, plus the limit and presets 3, 5, 10,
and 20. `POST /api/sessions/limit` saves the limit. `POST
/api/sessions/revoke-others` keeps the current session. `DELETE
/api/sessions/:id` revokes one public id. `POST /api/sessions/revoke-all`
(and loopback `GET`/`DELETE` of the same routes) are local CLI control:
loopback peer only, no `x-forwarded-for`. Remote surfaces still require a
paired dashboard session.

CLI: `ocproxy sessions list`, `sessions revoke all`, `sessions revoke <id>`.
`pair logout` is revoke-all and leaves the service running.
