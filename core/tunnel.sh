# Cloudflared tunnel configuration and account validation.
CF_CHECK_CACHE="$RUN_DIR/cf-check"

cf_cert() { echo "${CLOUDFLARED_CERT:-$HOME/.cloudflared/cert.pem}"; }

cf_cert_exists() { [[ -f "$(cf_cert)" ]]; }

cf_cert_valid() {
  cf_cert_exists || return 1
  if command -v openssl >/dev/null 2>&1; then
    openssl x509 -checkend 0 -in "$(cf_cert)" >/dev/null 2>&1 || return 1
  fi
  return 0
}

# 0 = valid, 2 = unauthorized, 3 = rate limited, 1 = other failure
cf_api_status() {
  local out rc
  out="$(cloudflared tunnel list 2>&1)" && rc=0 || rc=$?
  if grep -qi 'unauthorized' <<<"$out"; then echo "$out"; return 2; fi
  if grep -qiE '429|too many requests' <<<"$out"; then echo "$out"; return 3; fi
  echo "$out"
  return "$rc"
}

cf_cached_status() {
  local force="${1:-0}" now age cached
  now="$(date +%s)"
  if [[ "$force" -eq 0 && -f "$CF_CHECK_CACHE" ]]; then
    read -r cached age < "$CF_CHECK_CACHE" 2>/dev/null || { echo 1; return 1; }
    age=$((now - age))
    if (( age < 300 )); then echo "$cached"; return "$cached"; fi
  fi
  local out status
  out="$(cf_api_status)"; status=$?
  printf '%s\n' "$out" > "$RUN_DIR/cf-check.out"
  echo "$status" > "$CF_CHECK_CACHE"
  printf '%s %s\n' "$status" "$now" > "$CF_CHECK_CACHE"
  echo "$status"
  return "$status"
}

tunnel_name() { cfg_get cloudflared tunnel; }
tunnel_host() { cfg_get cloudflared hostname; }

normalize_host() { echo "$1" | sed -E 's#^https?://##; s#/.*$##; s#/$##'; }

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
      rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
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
      rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
      sty_ok "Using quick tunnels again (random trycloudflare.com URL)"
      ;;
    status|get)
      local t h status=0
      t="$(tunnel_name)"; h="$(tunnel_host)"
      sty_title "ocproxy tunnel"
      if [[ -n "$t" ]]; then
        sty_kv "mode" "named"
        sty_kv "tunnel" "$t"
        [[ -n "$h" ]] && sty_kv "hostname" "$(normalize_host "$h")"
        if cf_cert_exists; then
          status="$(cf_cached_status 0 2>/dev/null || true)"
          case "$status" in
            0) sty_ok "cloudflared login: OK" ;;
            2) sty_warn "cloudflared cert is unauthorized — run: ocproxy tunnel login" ;;
            3) sty_warn "Cloudflare API rate-limited (429) — wait a minute, then: ocproxy tunnel check" ;;
            *) sty_warn "cloudflared login could not be verified — run: ocproxy tunnel check" ;;
          esac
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
      local force=0
      while [[ $# -gt 1 ]]; do
        case "$2" in
          --force|-f) force=1; shift ;;
          --keep) force=0; shift ;;
          *) echo "Unknown option: $2"; exit 1 ;;
        esac
      done
      local backup=""
      if cf_cert_exists; then
        local status
        status="$(cf_cached_status 1 2>/dev/null || true)"
        if [[ "$status" == "0" ]]; then
          sty_ok "Already logged in and verified."
          return 0
        fi
        backup="$(cf_cert).bak.$(date +%Y%m%d%H%M%S)"
        mv "$(cf_cert)" "$backup"
        sty_dim "Moved old certificate to $backup"
      fi
      sty_dim "Opening cloudflared login in your browser..."
      cloudflared tunnel login || true
      if ! cf_cert_exists; then
        if [[ -n "$backup" && -f "$backup" ]]; then
          mv "$backup" "$(cf_cert)"
          sty_dim "Restored previous certificate after failed login."
        fi
        sty_err "No new certificate created at $(cf_cert). Run: ocproxy tunnel login --force"
        exit 1
      fi
      rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
      local new_status
      new_status="$(cf_cached_status 1 2>/dev/null || true)"
      case "$new_status" in
        0) sty_ok "Login verified: $(cf_cert)" ;;
        2) sty_err "Certificate created but still unauthorized. Check the Cloudflare account."; exit 1 ;;
        3) sty_warn "Created certificate; Cloudflare rate-limited verification (429). Retry: ocproxy tunnel check" ;;
        *) sty_warn "Certificate created; verification inconclusive. Run: ocproxy tunnel check" ;;
      esac
      ;;
    check)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local force=0
      while [[ $# -gt 1 ]]; do
        case "$2" in
          --force|-f) force=1; shift ;;
          *) echo "Unknown option: $2"; exit 1 ;;
        esac
      done
      if ! cf_cert_exists; then
        sty_err "cloudflared is not logged in. Run: ocproxy tunnel login"
        exit 1
      fi
      sty_ok "certificate found: $(cf_cert)"
      if command -v openssl >/dev/null 2>&1; then
        openssl x509 -in "$(cf_cert)" -noout -subject 2>/dev/null | sed 's/^/  /' || true
      fi
      local status out
      status="$(cf_cached_status "$force" 2>/dev/null || true)"
      out="$(cat "$RUN_DIR/cf-check.out" 2>/dev/null || true)"
      case "$status" in
        0)
          sty_ok "Cloudflare account reachable"
          echo "$out" | sed 's/^/  /'
          local t
          t="$(tunnel_name)"
          if [[ -n "$t" ]]; then
            sty_dim "Details for '$t':"
            cloudflared tunnel info "$t" 2>&1 | sed 's/^/  /' || sty_warn "Tunnel '$t' not found in this account."
          fi
          ;;
        2)
          sty_err "Certificate is unauthorized — run: ocproxy tunnel login"
          echo "$out" | sed 's/^/  /'
          exit 1
          ;;
        3)
          sty_warn "Cloudflare API rate-limited (429). Wait ~60s, then: ocproxy tunnel check --force"
          echo "$out" | sed 's/^/  /'
          exit 1
          ;;
        *)
          sty_err "Could not verify cloudflared login."
          echo "$out" | sed 's/^/  /'
          exit 1
          ;;
      esac
      ;;
    route)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      [[ $# -le 1 ]] || { echo "Usage: ocproxy tunnel route"; exit 1; }
      local t h status
      t="$(tunnel_name)"; h="$(normalize_host "$(tunnel_host)")"
      [[ -n "$t" && -n "$h" ]] || { sty_err "Set a named tunnel and hostname first: ocproxy tunnel set NAME --hostname URL"; exit 1; }
      cf_cert_exists || { sty_err "Not logged in. Run: ocproxy tunnel login"; exit 1; }
      status="$(cf_cached_status 0 2>/dev/null || true)"
      if [[ "$status" == "3" ]]; then
        sty_warn "Cloudflare is rate-limiting (429). Wait ~60s, then retry: ocproxy tunnel route"
        exit 1
      fi
      if [[ "$status" == "2" ]]; then
        sty_err "Certificate unauthorized. Run: ocproxy tunnel login"
        exit 1
      fi
      sty_dim "Creating DNS route: $h -> tunnel '$t'"
      cloudflared tunnel route dns "$t" "$h"
      cfg_set cloudflared route "$h"
      rm -f "$CF_CHECK_CACHE"
      sty_ok "DNS route requested for $h"
      ;;
    *)
      echo "Usage: ocproxy tunnel set|clear|status|get|login|check|route"
      exit 1
      ;;
  esac
}
