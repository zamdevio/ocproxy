# Start / stop / status.
cmd_start() {
  ensure_config
  local log_level="info" port="" no_cf=0 install_deps=0
  local tunnel_override="" host_override=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --log-level) log_level="${2:-info}"; shift 2 ;;
      --port) port="${2:-}"; shift 2 ;;
      --no-cloudflared) no_cf=1; shift ;;
      --install-deps) install_deps=1; shift ;;
      --client|--upstream) shift 2 ;;
      --tunnel) tunnel_override="${2:-}"; shift 2 ;;
      --hostname) host_override="${2:-}"; shift 2 ;;
      *) echo "Unknown option: $1"; exit 1 ;;
    esac
  done

  local client_count upstream_count
  client_count="$(python3 - "$CONFIG" <<'PY'
import json, sys
try: print(len(json.load(open(sys.argv[1])).get('clients') or {}))
except Exception: print(0)
PY
)"
  upstream_count="$(python3 - "$CONFIG" <<'PY'
import json, sys
try: print(len(json.load(open(sys.argv[1])).get('upstreams') or {}))
except Exception: print(0)
PY
)"
  [[ "$client_count" -gt 0 ]] || { sty_err "No client tokens configured. Run: ocproxy token add cursor <value>"; exit 1; }
  [[ "$upstream_count" -gt 0 ]] || { sty_err "No upstreams configured. Run: ocproxy upstream add go --type opencode-go"; exit 1; }

  local sid
  sid="$(cfg_get upstreams go session)"
  if [[ -z "$sid" ]]; then
    sid="ses_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
    cfg_set upstreams go session "$sid"
    sty_dim "Generated session id: $sid"
  fi

  if [[ -f "$PROXY_PID_FILE" ]]; then
    local pid; pid="$(cat "$PROXY_PID_FILE" 2>/dev/null || true)"
    if is_alive "$pid"; then
      sty_dim "Proxy is already running — showing current status."
      cmd_status
      return 0
    else
      rm -f "$PROXY_PID_FILE"
    fi
  fi

  local named_tunnel
  named_tunnel="${tunnel_override:-$(tunnel_name)}"
  if [[ -n "$named_tunnel" ]]; then
    local cf_status
    cf_status="$(cf_cached_status 0 2>/dev/null || true)"
    if ! cf_cert_exists || [[ "$cf_status" == "2" ]]; then
      sty_err "Named tunnel '$named_tunnel' is configured but cloudflared login is invalid."
      echo "  Run: ocproxy tunnel login"
      echo "  Then: ocproxy tunnel check && ocproxy tunnel route"
      exit 1
    fi
    [[ "$cf_status" == "3" ]] && sty_warn "Cloudflare API rate-limited; continuing with cached login state."
  fi

  [[ -n "$port" ]] || port="$(find_free_port)"

  local run_id="run_$(date +%Y%m%d_%H%M%S)_$$"
  local run_log_dir="$LOG_DIR/$run_id"
  mkdir -p "$run_log_dir/clients" "$run_log_dir/upstreams"
  local proxy_log="$run_log_dir/proxy.log"
  local cf_log="$run_log_dir/cloudflared.log"

  sty_title "Starting ocproxy"
  sty_kv "port" "$port"
  sty_kv "log level" "$log_level"
  sty_kv "run dir" "logs/$run_id"

  CONFIG="$CONFIG" PORT="$port" LOG_LEVEL="$log_level" RUN_ID="$run_id" \
    nohup node "$BASE_DIR/proxy.mjs" >"$proxy_log" 2>&1 &
  local proxy_pid=$!
  echo "$proxy_pid" > "$PROXY_PID_FILE"
  echo "$run_id" > "$RUNID_FILE"
  echo "$port" > "$PORT_FILE"

  local ready=0
  for _ in $(seq 1 40); do
    if python3 - "$port" <<'PY' >/dev/null 2>&1
import sys, urllib.request
try:
    urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/health", timeout=1).read()
    sys.exit(0)
except Exception:
    sys.exit(1)
PY
    then ready=1; break; fi
    sleep 0.25
  done
  if [[ "$ready" -ne 1 ]]; then
    sty_err "Proxy failed to start. See logs/$run_id/proxy.log"
    kill "$proxy_pid" 2>/dev/null || true
    rm -f "$PROXY_PID_FILE"
    exit 1
  fi
  sty_ok "Proxy started (pid $proxy_pid)"

  if [[ "$no_cf" -eq 0 ]]; then
    if ! command -v cloudflared >/dev/null 2>&1; then
      if [[ "$install_deps" -eq 1 ]]; then cmd_deps_install || true; else sty_warn "cloudflared missing. Run: ocproxy deps install"; fi
    fi

    local tunnel_name hostname=""
    tunnel_name="${tunnel_override:-$(tunnel_name)}"
    hostname="${host_override:-$(normalize_host "$(tunnel_host)")}"

    if command -v cloudflared >/dev/null 2>&1; then
      if [[ -n "$tunnel_name" ]]; then
        local tunnel_id creds cf_config
        if ! cf_ensure_credentials "$tunnel_name"; then
          sty_err "Could not prepare credentials for '$tunnel_name'. Run: ocproxy tunnel check"
          rm -f "$CF_PID_FILE"
          return 0
        fi
        tunnel_name="$CF_RESOLVED_NAME"
        tunnel_id="$(cfg_get cloudflared id)"
        creds="${HOME}/.cloudflared/${tunnel_id}.json"
        if [[ -z "$tunnel_id" || ! -f "$creds" ]]; then
          sty_err "Tunnel credentials missing for '$tunnel_name'. Run: ocproxy tunnel use $tunnel_name"
          rm -f "$CF_PID_FILE"
          return 0
        fi
        cf_config="$RUN_DIR/cloudflared.yml"
        if [[ -n "$hostname" ]]; then
          cat > "$cf_config" <<EOF
tunnel: ${tunnel_id}
credentials-file: ${creds}
ingress:
  - hostname: ${hostname}
    service: http://127.0.0.1:${port}
  - service: http_status:404
EOF
        else
          cat > "$cf_config" <<EOF
tunnel: ${tunnel_id}
credentials-file: ${creds}
ingress:
  - service: http://127.0.0.1:${port}
EOF
        fi
        sty_dim "Starting named cloudflared tunnel '$tunnel_name' with generated ingress config"
        nohup cloudflared tunnel --config "$cf_config" run "$tunnel_name" >"$cf_log" 2>&1 &
      else
        sty_dim "Starting quick cloudflared tunnel"
        nohup cloudflared tunnel --url "http://127.0.0.1:$port" >"$cf_log" 2>&1 &
      fi
      local cf_pid=$!
      echo "$cf_pid" > "$CF_PID_FILE"

      if [[ -n "$tunnel_name" ]]; then
        sleep 2
        if ! is_alive "$cf_pid"; then
          sty_err "Named tunnel '$tunnel_name' exited. See logs/$run_id/cloudflared.log"
          echo "  Check: ocproxy tunnel check"
          echo "  Route: ocproxy tunnel route"
          rm -f "$CF_PID_FILE"
        fi
      fi

      local tunnel_url=""
      if is_alive "$cf_pid"; then
        if [[ -n "$tunnel_name" ]]; then
          tunnel_url="$hostname"
          [[ -n "$tunnel_url" ]] || { sleep 2; tunnel_url="$(grep -oE 'https://[-a-zA-Z0-9.]+' "$cf_log" 2>/dev/null | tail -n1 || true)"; }
        else
          for _ in $(seq 1 60); do
            tunnel_url="$(grep -oE 'https://[-a-zA-Z0-9]+\.trycloudflare\.com' "$cf_log" 2>/dev/null | head -n1 || true)"
            [[ -n "$tunnel_url" ]] && break
            is_alive "$cf_pid" || break
            sleep 0.5
          done
        fi
      fi

      if [[ -n "$tunnel_name" && -n "$hostname" ]]; then
        cf_ensure_route "$tunnel_name" "$hostname" || true
      fi

      if [[ -n "$tunnel_url" ]]; then
        echo "$tunnel_url" > "$TUNNEL_URL_FILE"
        sty_ok "Tunnel: $tunnel_url"
      else
        sty_warn "No tunnel URL available. Local URL: http://127.0.0.1:$port/openai/v1"
      fi
    else
      sty_warn "Continuing without tunnel. Local URL: http://127.0.0.1:$port/openai/v1"
    fi
  fi

  echo ""
  if [[ -f "$TUNNEL_URL_FILE" ]]; then
    sty_kv "Cursor base URL" "$(cat "$TUNNEL_URL_FILE")/openai/v1"
  else
    sty_kv "Cursor base URL" "http://127.0.0.1:$port/openai/v1"
  fi
  sty_kv "run dir" "logs/$run_id"
  sty_kv "clients" "$(_client_names | tr '\n' ' ')"
}

cmd_stop() {
  local stopped=0 pid
  if [[ -f "$CF_PID_FILE" ]]; then
    pid="$(cat "$CF_PID_FILE" 2>/dev/null || true)"
    if is_alive "$pid"; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do is_alive "$pid" || break; sleep 0.25; done
      is_alive "$pid" && kill -9 "$pid" 2>/dev/null || true
      stopped=1
    fi
    rm -f "$CF_PID_FILE"
  fi
  if [[ -f "$PROXY_PID_FILE" ]]; then
    pid="$(cat "$PROXY_PID_FILE" 2>/dev/null || true)"
    if is_alive "$pid"; then
      kill "$pid" 2>/dev/null || true
      for _ in $(seq 1 20); do is_alive "$pid" || break; sleep 0.25; done
      is_alive "$pid" && kill -9 "$pid" 2>/dev/null || true
      stopped=1
    fi
    rm -f "$PROXY_PID_FILE"
  fi
  rm -f "$RUNID_FILE" "$PORT_FILE" "$TUNNEL_URL_FILE"
  if [[ "$stopped" -eq 1 ]]; then sty_ok "Stopped proxy and cloudflared."; else sty_dim "Nothing was running."; fi
}

cmd_restart() {
  cmd_stop >/dev/null 2>&1 || true
  cmd_start "$@"
}

cmd_status() {
  local proxy_pid="" cf_pid=""
  [[ -f "$PROXY_PID_FILE" ]] && proxy_pid="$(cat "$PROXY_PID_FILE" 2>/dev/null || true)"
  [[ -f "$CF_PID_FILE" ]] && cf_pid="$(cat "$CF_PID_FILE" 2>/dev/null || true)"

  sty_title "ocproxy status"
  if is_alive "$proxy_pid"; then sty_ok "proxy: RUNNING (pid $proxy_pid)"; else sty_warn "proxy: STOPPED"; fi
  if is_alive "$cf_pid"; then sty_ok "cloudflared: RUNNING (pid $cf_pid)"; else sty_warn "cloudflared: STOPPED"; fi
  if [[ -f "$TUNNEL_URL_FILE" ]]; then sty_kv "tunnel" "$(cat "$TUNNEL_URL_FILE")"; fi
  if [[ -f "$RUNID_FILE" ]]; then sty_kv "run dir" "logs/$(cat "$RUNID_FILE")"; fi
  if [[ -f "$PORT_FILE" ]]; then sty_kv "port" "$(cat "$PORT_FILE")"; fi
}
