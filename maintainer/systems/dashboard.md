# Dashboard parity

Every CLI operation that the console covers, with the API route, dashboard
control, and control module. Host-level actions are marked local-only.

| CLI | API | Dashboard | Control | Local-only |
|-----|-----|-----------|---------|------------|
| `service stop\|restart` | `POST /api/service` | Overview stop/restart | `stopServiceQuiet`, `scheduleServiceRestart` | yes |
| `service enable\|disable` | `GET/POST /api/service/autostart` | Settings autostart | autostart helpers | yes |
| `settings show\|set` | `GET/POST /api/settings` | Settings form | `control/settings.ts` | no |
| `cors list\|get\|set\|add\|remove\|reset` | `GET/POST /api/cors` | Settings CORS | `control/settings.ts` | no |
| `config get\|set\|unset` | `GET/POST/DELETE /api/config/key` | Config page; token and provider keys are read-only and Edit opens `#/tokens?item=` or `#/providers?item=` | `control/settings.ts` | yes |
| `config export` | `GET /api/export` | Settings export | `redactConfig` | yes |
| `config import` | `POST /api/import` | Settings import | `config/import.ts` | yes |
| `token add\|list\|get\|update\|rename\|rotate\|remove\|audit` | `/api/tokens*` `/api/audit` `/api/playground/token` | API Tokens, Playground | `control/token.ts` | no |
| `provider add\|set\|get\|list\|enable\|disable\|default\|test\|remove` | `/api/providers*` | Providers | `upstream/control.ts` | no |
| `policy token\|provider\|rule` | `/api/policies*` `/api/rules*` | Policies | token/upstream/rules control | no |
| `context show\|set\|reset` | `GET/POST/DELETE /api/context` | Context | `control/context.ts` | no |
| `failover show\|set` | `GET/POST /api/failover` | Failover | `control/failover.ts` | no |
| `models` | `GET /api/models` | Models | models cache + mesh | no |
| `usage` | `GET /api/usage` | Usage | `readUsage` | no |
| `nodes add\|rm\|set\|list\|probe\|wake\|status\|enable\|disable\|rotate\|enroll\|reset` | `/api/nodes*` `/api/node-links*` | Nodes, Sessions node tokens | `control/nodes.ts` | rotate/enroll as documented |
| `egress add\|set\|remove\|list\|probe\|reset` | `/api/egress*` | Egress | `control/egress.ts` | no |
| `inspector list\|show\|replay\|clear` | `GET/DELETE /api/inspector`, `POST /api/inspector/replay` | Inspector | `inspector/replay.ts` | replay, clear |
| `config set storage.inspector.enabled` | `POST /api/config/key` | Settings capture switch | `control/settings.ts` | yes |
| `sessions list\|revoke` | `/api/sessions*` | Sessions | session store + `control/session.ts` | revoke all |
| `pair token` | `POST/DELETE /api/pair/token` | Pairing token | `control/pair.ts` | yes |
| `pair rotate\|url\|logout` | `/api/pair/status`, `/api/pair/mint`, `/logout` | Pairing, sign out | pairing helpers | mint |
| `tunnel start\|stop\|url\|rotate\|use\|create\|clear\|route` | `GET/POST /api/tunnel` | Tunnel | `tunnel/control.ts`, `tunnel/hostname.ts` | yes |
| `cloudflare install\|login\|check` | `POST /api/tunnel/install`, `POST /api/tunnel/login`, `GET /api/tunnel/checks` | Tunnel | `tunnel/control.ts` | install, login |
| `tailscale status\|serve\|serve-start\|serve-stop\|reset\|on\|off` | `GET/POST /api/tailscale` | Tailscale | `control/tailscale.ts` | on, off, reset, login |
| `backup export\|import` | `/api/backup*` | Backup | backup module | secrets/nodes |
| `storage status\|sweep\|clear` | `GET /api/storage`, `POST /api/storage/sweep`, `POST /api/storage/clear` | Settings disk usage and retention | `control/storage.ts` | sweep, clear, retention |
