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
  local force="${1:-0}" now saved_at saved
  now="$(date +%s)"
  if [[ "$force" -eq 0 && -f "$CF_CHECK_CACHE" ]]; then
    read -r saved saved_at < "$CF_CHECK_CACHE" 2>/dev/null || { echo 1; return 1; }
    if (( now - saved_at < 300 )); then echo "$saved"; return "$saved"; fi
  fi
  local out status
  out="$(cf_api_status)"; status=$?
  printf '%s\n' "$out" > "$RUN_DIR/cf-check.out"
  printf '%s %s\n' "$status" "$now" > "$CF_CHECK_CACHE"
  echo "$status"
  return "$status"
}

cf_tunnel_exists() {
  local name="$1" out
  out="$(cloudflared tunnel info "$name" 2>&1)" || return 1
  ! grep -qiE 'neither the ID nor the name|error parsing tunnel ID|not found' <<<"$out"
}

cf_dns_target() {
  local host="$1" cname a
  if command -v dig >/dev/null 2>&1; then
    cname="$(dig @1.1.1.1 "$host" CNAME +short 2>/dev/null | head -n1)"
    if [[ "$cname" == *cfargotunnel.com* ]]; then echo "$cname"; return 0; fi
    a="$(dig @1.1.1.1 "$host" A +short 2>/dev/null | head -n1)"
    if [[ -n "$a" ]]; then echo "proxied:$a"; return 0; fi
  elif command -v host >/dev/null 2>&1; then
    cname="$(host -t CNAME "$host" 1.1.1.1 2>/dev/null | awk '/alias for/ {print $NF; exit}')"
    [[ "$cname" == *cfargotunnel.com* ]] && { echo "$cname"; return 0; }
    a="$(host "$host" 1.1.1.1 2>/dev/null | awk '/has address/ {print $NF; exit}')"
    [[ -n "$a" ]] && { echo "proxied:$a"; return 0; }
  else
    python3 - "$host" <<'PY'
import socket, sys
try:
    print(sorted({i[4][0] for i in socket.getaddrinfo(sys.argv[1], None)})[0])
except Exception:
    print('')
PY
  fi
  return 0
}

cf_dns_ok() {
  local target="$1" expected="$2"
  [[ "$target" == "$expected" || "$target" == "${expected}." || "$target" == proxied:* ]]
}

cf_route_apply() {
  local name="$1" host="$2" out rc
  out="$(cloudflared tunnel route dns "$name" "$host" 2>&1)"; rc=$?
  if [[ "$rc" -ne 0 ]] && grep -qiE 'already exists|1003' <<<"$out"; then
    echo "$out"
    sty_dim "Record already exists — retrying with --overwrite-dns"
    out="$(cloudflared tunnel route dns --overwrite-dns "$name" "$host" 2>&1)"; rc=$?
  fi
  echo "$out"
  return "$rc"
}

cf_dns_wait() {
  local host="$1" expected="$2" seconds="${3:-30}" target="" i=0
  while (( i < seconds )); do
    target="$(cf_dns_target "$host")"
    if cf_dns_ok "$target" "$expected"; then
      echo "$target"
      return 0
    fi
    i=$((i + 2))
    sleep 2
  done
  echo "$target"
  return 1
}

cf_ensure_route() {
  local name="$1" host="$2" id expected target
  host="$(normalize_host "$host")"
  [[ -n "$name" && -n "$host" ]] || return 0
  id="$(cfg_get cloudflared id)"
  [[ -n "$id" ]] || { sty_warn "No tunnel id stored; run: ocproxy tunnel use $name"; return 1; }
  expected="${id}.cfargotunnel.com"
  target="$(cf_dns_target "$host")"
  if cf_dns_ok "$target" "$expected"; then
    sty_ok "DNS ready: $host -> $target"
    return 0
  fi
  sty_dim "Fixing DNS route: $host -> $expected"
  if ! cf_route_apply "$name" "$host"; then
    sty_warn "Could not update DNS route. Run: ocproxy tunnel route $name --hostname https://$host"
    return 1
  fi
  cfg_set cloudflared hostname "$host"
  cfg_set cloudflared route "$host"
  rm -f "$CF_CHECK_CACHE"
  if cf_dns_wait "$host" "$expected" 40 >/dev/null; then
    sty_ok "DNS ready: $host -> $expected"
    return 0
  fi
  sty_warn "DNS update requested but not visible yet. Cloudflare may still be propagating."
  return 1
}

cf_dns_report() {
  local host expected target
  host="$(normalize_host "${1:-$(tunnel_host)}")"
  [[ -n "$host" ]] || { sty_dim "No hostname configured."; return 0; }
  local id
  id="$(cfg_get cloudflared id)"
  expected="${id}.cfargotunnel.com"
  target="$(cf_dns_target "$host")"
  if [[ -z "$target" ]]; then
    sty_warn "DNS: '$host' does not resolve. Create the proxied CNAME record."
    echo "  Expected target: $expected"
  elif cf_dns_ok "$target" "$expected"; then
    if [[ "$target" == proxied:* ]]; then
      sty_ok "DNS: $host -> Cloudflare proxied (${target#proxied:})"
      echo "  Tunnel target (hidden by proxy): $expected"
    else
      sty_ok "DNS: $host -> $target"
    fi
  else
    sty_warn "DNS: $host -> $target (expected $expected)"
    echo "  Run: ocproxy tunnel route"
  fi
}

cf_create_tunnel() {
  local name="$1" out id
  out="$(cloudflared tunnel create "$name" 2>&1)" || { echo "$out"; return 1; }
  echo "$out"
  id="$(grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' <<<"$out" | head -n1 || true)"
  [[ -n "$id" ]] && cfg_set cloudflared id "$id"
  return 0
}

CF_RESOLVED_NAME=""
cf_creds_path() { echo "${HOME}/.cloudflared/${1}.json"; }

cf_tunnel_id() {
  cloudflared tunnel info "$1" 2>/dev/null \
    | grep -oE '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}' \
    | head -n1 || true
}

# Ensures the named tunnel has usable credentials on THIS machine.
# If the tunnel exists in the account but its credentials are not here,
# create a fresh tunnel with a unique name and save it as the active one.
cf_ensure_credentials() {
  local name="$1" id
  CF_RESOLVED_NAME="$name"
  if cf_tunnel_exists "$name"; then
    id="$(cf_tunnel_id "$name")"
    if [[ -n "$id" && -f "$(cf_creds_path "$id")" ]]; then
      return 0
    fi
    sty_dim "Tunnel '$name' exists in the account but its credentials are not on this machine."
    local suffix
    suffix="$(python3 -c 'import uuid;print(uuid.uuid4().hex[:6])')"
    local new_name="${name}-${suffix}"
    cf_create_tunnel "$new_name" || return 1
    cfg_set cloudflared tunnel "$new_name"
    rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
    CF_RESOLVED_NAME="$new_name"
    sty_ok "Created local tunnel '$new_name' for this machine"
    return 0
  fi
  cf_create_tunnel "$name" || return 1
  CF_RESOLVED_NAME="$name"
  return 0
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
       → ocproxy tunnel list
EOF
}

cmd_tunnel() {
  ensure_config
  case "${1:-status}" in
    set|use|create)
      local action="$1"
      local name="${2:-}" hostname="" no_save=0 no_create=0
      shift 2 || true
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --hostname) hostname="${2:-}"; shift 2 ;;
          --no-save) no_save=1; shift ;;
          --no-create) no_create=1; shift ;;
          *) echo "Unknown option: $1"; exit 1 ;;
        esac
      done
      [[ -n "$name" ]] || { echo "Usage: ocproxy tunnel use|create NAME [--hostname https://host.example.com]"; exit 1; }
      if [[ "$name" == *.* ]]; then
        sty_warn "'$name' looks like a hostname. Use a short tunnel name, e.g. 'oc-proxy'."
      fi
      if [[ "$no_create" -eq 0 ]]; then
        cf_ensure_credentials "$name" || {
          sty_err "Could not prepare tunnel '$name'. Run: ocproxy tunnel check"
          exit 1
        }
        name="$CF_RESOLVED_NAME"
      fi
      if [[ "$no_save" -eq 0 ]]; then
        cfg_set cloudflared tunnel "$name"
        [[ -n "$hostname" ]] && cfg_set cloudflared hostname "$(normalize_host "$hostname")"
        rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
        sty_ok "Tunnel set to '$name'"
      else
        sty_dim "Using tunnel '$name' for this action only (not saved)."
      fi
      if [[ -n "$hostname" ]]; then
        sty_kv "hostname" "$(normalize_host "$hostname")"
        tunnel_explain
        echo "  Next: ocproxy tunnel route"
      fi
      ;;
    clear)
      cfg_remove cloudflared tunnel
      cfg_remove cloudflared hostname
      cfg_remove cloudflared route
      rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
      sty_ok "Using quick tunnels again (random trycloudflare.com URL)"
      ;;
    list)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local status
      status="$(cf_cached_status "${2:+1}" 2>/dev/null || true)"
      if [[ "$status" == "3" ]]; then sty_warn "Cloudflare rate-limited (429). Wait a minute and retry."; exit 1; fi
      if [[ "$status" == "2" ]]; then sty_err "Cert unauthorized. Run: ocproxy tunnel login"; exit 1; fi
      sty_title "Cloudflare tunnels in this account"
      cat "$RUN_DIR/cf-check.out" 2>/dev/null || cloudflared tunnel list
      local configured
      configured="$(tunnel_name)"
      if [[ -n "$configured" ]] && ! cf_tunnel_exists "$configured"; then
        sty_warn "Configured tunnel '$configured' does not exist in this account."
        echo "  Choose one above, then: ocproxy tunnel use <name> --hostname https://oc.zamdev.dev"
      fi
      ;;
    status|get)
      local t h status=0
      t="$(tunnel_name)"; h="$(tunnel_host)"
      sty_title "ocproxy tunnel"
      if [[ -n "$t" ]]; then
        sty_kv "mode" "named"
        sty_kv "tunnel" "$t"
        [[ -n "$h" ]] && sty_kv "hostname" "$(normalize_host "$h")"
        cf_dns_report "$h"
        if cf_cert_exists; then
          status="$(cf_cached_status 0 2>/dev/null || true)"
          case "$status" in
            0)
              if cf_tunnel_exists "$t"; then sty_ok "tunnel '$t' exists in this account"; else sty_warn "tunnel '$t' NOT found — run: ocproxy tunnel list"; fi
              ;;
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
        sty_dim "Quick tunnel URLs are random. Use: ocproxy tunnel use NAME --hostname URL"
        sty_dim "A chosen *.trycloudflare.com name is not possible; use a domain you control."
      fi
      ;;
    login)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local backup=""
      while [[ $# -gt 1 ]]; do
        case "$2" in
          --force|-f|--keep) shift ;;
          *) echo "Unknown option: $2"; exit 1 ;;
        esac
      done
      if cf_cert_exists; then
        local status
        status="$(cf_cached_status 1 2>/dev/null || true)"
        if [[ "$status" == "0" ]]; then sty_ok "Already logged in and verified."; return 0; fi
        backup="$(cf_cert).bak.$(date +%Y%m%d%H%M%S)"
        mv "$(cf_cert)" "$backup"
        sty_dim "Moved old certificate to $backup"
      fi
      sty_dim "Opening cloudflared login in your browser..."
      cloudflared tunnel login || true
      if ! cf_cert_exists; then
        [[ -n "$backup" && -f "$backup" ]] && mv "$backup" "$(cf_cert)"
        sty_err "No new certificate created. Run: ocproxy tunnel login --force"
        exit 1
      fi
      rm -f "$CF_CHECK_CACHE" "$RUN_DIR/cf-check.out"
      local new_status
      new_status="$(cf_cached_status 1 2>/dev/null || true)"
      case "$new_status" in
        0) sty_ok "Login verified: $(cf_cert)" ;;
        2) sty_err "Certificate created but still unauthorized. Check the Cloudflare account."; exit 1 ;;
        3) sty_warn "Certificate created; Cloudflare rate-limited verification (429). Retry: ocproxy tunnel check" ;;
        *) sty_warn "Certificate created; verification inconclusive. Run: ocproxy tunnel check" ;;
      esac
      ;;
    check)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local name="" force=0
      shift
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --force|-f) force=1; shift ;;
          -*) echo "Unknown option: $1"; exit 1 ;;
          *) name="$1"; shift ;;
        esac
      done
      if ! cf_cert_exists; then sty_err "cloudflared is not logged in. Run: ocproxy tunnel login"; exit 1; fi
      sty_ok "certificate found: $(cf_cert)"
      if command -v openssl >/dev/null 2>&1; then
        openssl x509 -in "$(cf_cert)" -noout -subject 2>/dev/null | sed 's/^/  /' || true
      fi
      cf_dns_report "$(tunnel_host)"
      local status out
      status="$(cf_cached_status "$force" 2>/dev/null || true)"
      out="$(cat "$RUN_DIR/cf-check.out" 2>/dev/null || true)"
      case "$status" in
        0)
          sty_ok "Cloudflare account reachable"
          echo "$out" | sed 's/^/  /'
          [[ -z "$name" ]] && name="$(tunnel_name)"
          if [[ -n "$name" ]]; then
            if cf_tunnel_exists "$name"; then
              sty_ok "Tunnel '$name' exists"
              cloudflared tunnel info "$name" 2>&1 | sed 's/^/  /' || true
            else
              sty_warn "Tunnel '$name' NOT found. Available tunnels are listed above."
              echo "  Run: ocproxy tunnel use <name> --hostname https://oc.zamdev.dev"
            fi
          fi
          ;;
        2) sty_err "Certificate unauthorized — run: ocproxy tunnel login"; echo "$out" | sed 's/^/  /'; exit 1 ;;
        3) sty_warn "Cloudflare rate-limited (429). Wait ~60s, then: ocproxy tunnel check --force"; exit 1 ;;
        *) sty_err "Could not verify cloudflared login."; echo "$out" | sed 's/^/  /'; exit 1 ;;
      esac
      ;;
    dns)
      ensure_config
      cf_dns_report "$(tunnel_host)"
      ;;
    route)
      command -v cloudflared >/dev/null 2>&1 || { sty_err "cloudflared not found. Run: ocproxy deps install"; exit 1; }
      local name="" hostname="" no_save=0
      shift
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --hostname) hostname="${2:-}"; shift 2 ;;
          --no-save) no_save=1; shift ;;
          -*) echo "Unknown option: $1"; exit 1 ;;
          *) name="$1"; shift ;;
        esac
      done
      [[ -n "$name" ]] || name="$(tunnel_name)"
      hostname="$(normalize_host "${hostname:-$(tunnel_host)}")"
      [[ -n "$name" && -n "$hostname" ]] || { sty_err "Set a tunnel and hostname: ocproxy tunnel use NAME --hostname URL"; exit 1; }
      cf_cert_exists || { sty_err "Not logged in. Run: ocproxy tunnel login"; exit 1; }
      local status
      status="$(cf_cached_status 0 2>/dev/null || true)"
      [[ "$status" == "3" ]] && { sty_warn "Cloudflare rate-limited (429). Wait ~60s, then retry: ocproxy tunnel route"; exit 1; }
      [[ "$status" == "2" ]] && { sty_err "Certificate unauthorized. Run: ocproxy tunnel login"; exit 1; }
      if ! cf_tunnel_exists "$name"; then
        sty_err "Tunnel '$name' does not exist in this account."
        echo "  Run: ocproxy tunnel list"
        echo "  Then: ocproxy tunnel use <real-name> --hostname $hostname"
        exit 1
      fi
      [[ "$no_save" -eq 0 ]] && cfg_set cloudflared tunnel "$name"
      cfg_set cloudflared hostname "$hostname"
      sty_dim "Creating DNS route: $hostname -> tunnel '$name'"
      cf_route_apply "$name" "$hostname" || exit 1
      cfg_set cloudflared route "$hostname"
      rm -f "$CF_CHECK_CACHE"
      local id expected
      id="$(cfg_get cloudflared id)"
      expected="${id}.cfargotunnel.com"
      if cf_dns_wait "$hostname" "$expected" 40 >/dev/null; then
        sty_ok "DNS ready: $hostname -> $expected"
      else
        sty_warn "DNS update requested; Cloudflare may still be propagating. Verify: ocproxy tunnel dns"
      fi
      ;;
    *)
      echo "Usage: ocproxy tunnel list|set|use|clear|status|get|login|check|dns|route"
      exit 1
      ;;
  esac
}
