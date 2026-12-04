# Cloudflared tunnel configuration and account validation.
cf_cert() { echo "${CLOUDFLARED_CERT:-$HOME/.cloudflared/cert.pem}"; }

cf_logged_in() {
  [[ -f "$(cf_cert)" ]]
}

tunnel_name() { cfg_get cloudflared tunnel; }
tunnel_host() { cfg_get cloudflared hostname; }

normalize_host() {
  echo "$1" | sed -E 's#^https?://##; s#/.*$##; s#/$##'
}

tunnel_explain() {
  cat <<'EOF'
  ! Named tunnels need three things:
    1. cloudflared logged into the Cloudflare account that manages the domain
       → ocproxy tunnel login
    2. A DNS record for the hostname pointing at the tunnel
       → ocproxy tunnel route
    3. The tunnel name must exist in that account
       → ocproxy tunnel check
EOF
}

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
      [[ -n "$name" ]] || { echo "Usage: ocproxy tunnel set NAME --hostname https://host.example.com"; exit 1; }
      if [[ "$name" == *.* ]]; then
        sty_warn "'$name' looks like a hostname. Use a short tunnel name, e.g. 'oc-proxy'."
      fi
      cfg_set cloudflared tunnel "$name"
      [[ -n "$hostname" ]] && cfg_set cloudflared hostname "$(normalize_host "$hostname")"
      sty_ok "Tunnel set to '$name'"
      if [[ -n "$hostname" ]]; then
        sty_kv "hostname" "$(normalize_host "$hostname")"
        tunnel_explain
        sty_dim "Quick tunnels (trycloudflare.com) are random and cannot be custom-named."
      fi
      ;;
    clear)
      cfg_remove cloudflared tunnel
      cfg_remove cloudflared hostname
      cfg_remove cloudflared route
      sty_ok "Using quick tunnels again (random trycloudflare.com URL)"
      ;;
    status|get)
      local t h
      t="$(tunnel_name)"; h="$(tunnel_host)"
      sty_title "ocproxy tunnel"
      if [[ -n "$t" ]]; then
        sty_kv "mode" "named"
        sty_kv "tunnel" "$t"
        [[ -n "$h" ]] && sty_kv "hostname" "$(normalize_host "$h")"
        if cf_logged_in; then
          sty_ok "cloudflared login: OK ($(cf_cert))"
        else
          sty_warn "cloudflared login: MISSING — run: ocproxy tunnel login"
        fi
        tunnel_explain
      else
        sty_kv "mode" "quick"
        sty_dim "Quick tunnel URLs are random. Use: ocproxy tunnel set NAME --hostname URL"
        sty_dim "A chosen *.trycloudflare.com name is not possible; use a domain you control."
      fi
      ;;
    login)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      sty_dim "Opening cloudflared login in your browser..."
      cloudflared tunnel login
      if cf_logged_in; then sty_ok "Login OK: $(cf_cert)"; else sty_err "No certificate created at $(cf_cert)"; exit 1; fi
      ;;
    check)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      if ! cf_logged_in; then
        sty_err "cloudflared is not logged in. Run: ocproxy tunnel login"
        exit 1
      fi
      sty_ok "certificate found: $(cf_cert)"
      if command -v openssl >/dev/null 2>&1; then
        openssl x509 -in "$(cf_cert)" -noout -subject 2>/dev/null | sed 's/^/  /' || true
      fi
      sty_dim "Cloudflare account tunnels:"
      if cloudflared tunnel list 2>&1 | sed 's/^/  /'; then
        local t
        t="$(tunnel_name)"
        if [[ -n "$t" ]]; then
          sty_dim "Details for '$t':"
          cloudflared tunnel info "$t" 2>&1 | sed 's/^/  /' || sty_warn "Tunnel '$t' not found in this account."
        fi
      else
        sty_err "Could not list tunnels. The certificate may be expired — run: ocproxy tunnel login"
        exit 1
      fi
      ;;
    route)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local t h
      t="$(tunnel_name)"; h="$(normalize_host "$(tunnel_host)")"
      [[ -n "$t" && -n "$h" ]] || { sty_err "Set a named tunnel and hostname first: ocproxy tunnel set NAME --hostname URL"; exit 1; }
      cf_logged_in || { sty_err "Not logged in. Run: ocproxy tunnel login"; exit 1; }
      sty_dim "Creating DNS route: $h -> tunnel '$t'"
      cloudflared tunnel route dns "$t" "$h"
      cfg_set cloudflared route "$h"
      sty_ok "DNS route requested for $h"
      ;;
    *)
      echo "Usage: ocproxy tunnel set|clear|status|get|login|check|route"
      exit 1
      ;;
  esac
}
