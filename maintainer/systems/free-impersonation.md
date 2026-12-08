# Free impersonation (second-class feature)

OpenCode's free tier is gated on the request looking like the official CLI. This lane
replays that fingerprint (UA, anonymous `Bearer st_…`, org/project/session/trace headers,
harness system prompt, tool roster, forced streaming) while swapping in the caller's
conversation. It is a spoof of an access control, not a supported API; OpenCode may
tighten the gate at any time.

- Runs under Bun (gate-sensitive to HTTP/TLS stack).
- Session ids minted with OpenCode's `Identifier.create` (6 timestamp bytes + 14 base62).
- Egress rotation + cooldown + health check; nodes router for quota pooling.
- Capture (`ocproxy capture`) refreshes harness/template/identity after CLI upgrades.

Disclaimer: using the free tier from third-party clients may violate OpenCode's terms;
this feature is provided as-is, not affiliated with OpenCode.
