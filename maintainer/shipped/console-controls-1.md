# Console controls — slice 1: Config deep links (2026-12-30)

Token and provider keys on the Config page are read-only. The page lists each API
token and each provider with Edit. Edit opens `#/tokens?item=` or
`#/providers?item=`, including names with spaces. The destination opens that
item's edit dialog when it exists, skips a missing name, then drops `item` from
the address bar. Secrets stay hidden.

**Verified** on the `/tmp/ocproxy` copy: a token key showed read-only with no
Set/Unset. Edit opened the named token and a provider whose name contains spaces.
A missing name stayed on the list page, cleared the query, and did not toast.
Reload did not reopen the editor.
