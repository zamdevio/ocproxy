# Shipped receipts

| Date | Slice | Receipt |
|------|-------|---------|
| 2026-12-04 | Initial proxy + Go guide | `8e38818` |
| 2026-12-05 | Relocation + installer | `fb9c1f9` |
| 2026-12-05 | Hardening | 3a356ca |

## Post-phase refinements (2026-12-05)

| Slice | Receipt | Notes |
|-------|---------|-------|
| lib split + style + clean run logs | `61da405` | `lib/`, `core/style.sh`, `logs/<run_id>/`, underscore IDs, separate cloudflared log |
| Dependency-free UI rebuild | `ef667b8` |
| Tightened helpers, completions, UI lifecycle, docs | eaa466b | token-in-URL login, HttpOnly cookie, tabs, separate server modules |

| Subcommand help, logs delete ranges, full UI CRUD + theme | 4e37ea5 |

| Tunnel create/use/list, React UI, UI token prefix, start overrides | 393cf5f |

| Restart CLI, tunnel DNS check, UI routes, resilient state | 633115a |

| Self-healing tunnel config, DNS overwrite, proxied DNS checks | e3adc24 |

| Cross-machine tunnel credentials auto-recovery | 7c32610 |

| Multi-upstream model routing + Venice setup support | ae06f80 |
