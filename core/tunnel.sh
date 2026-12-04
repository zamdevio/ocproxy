cmd_tunnel() {
  ensure_config
  case "${1:-status}" in
    set)
      local name="${2:-}" hostname=""
      shift 2 || true
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --hostname) hostname="${2:-}"; shift 2 ;;
          *) echo "Unknown option: $1"; exit 1 ;;
        esac
      done
      [[ -n "$name" ]] || { echo "Usage: ocproxy tunnel set NAME [--hostname https://...]"; exit 1; }
      cfg_set cloudflared tunnel "$name"
      [[ -n "$hostname" ]] && cfg_set cloudflared hostname "$hostname"
      sty_ok "Tunnel set to '$name'"
      ;;
    clear)
      cfg_remove cloudflared tunnel
      cfg_remove cloudflared hostname
      sty_ok "Using quick tunnels again"
      ;;
    status)
      local t h
      t="$(cfg_get cloudflared tunnel)"
      h="$(cfg_get cloudflared hostname)"
      if [[ -n "$t" ]]; then
        sty_kv "mode" "named"
        sty_kv "tunnel" "$t"
        [[ -n "$h" ]] && sty_kv "hostname" "$h"
      else
        sty_kv "mode" "quick"
        sty_dim "Quick tunnel URLs are random. Use: ocproxy tunnel set NAME --hostname URL"
      fi
      ;;
    *)
      echo "Usage: ocproxy tunnel set|clear|status"
      exit 1
      ;;
  esac
}
