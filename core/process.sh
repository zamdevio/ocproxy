# Start / stop / status.
cmd_start() {
  ensure_config
  local log_level="info" port="" no_cf=0 install_deps=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --log-level) log_level="${2:-info}"; shift 2 ;;
      --port) port="${2:-}"; shift 2 ;;
      --no-cloudflared) no_cf=1; shift ;;
      --install-deps) install_deps=1; shift ;;
      --client|--upstream) shift 2 ;;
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
  [[ "$client_count" -gt 0 ]] || { echo "No client tokens configured. Run: ocproxy token add cursor <value>"; exit 1; }
  [[ "$upstream_count" -gt 0 ]] || { echo "No upstreams configured. Run: ocproxy upstream add go --type opencode-go --api-key oc_sk_..."; exit 1; }

  local sid
  sid="$(cfg_get upstreams go session)"
  if [[ -z "$sid" ]]; then
    sid="ses_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
    cfg_set upstreams go session "$sid"
    echo "Generated session id: $sid"
  fi

  if [[ -f "$PROXY_PID_FILE" ]]; then
    local pid; pid="$(cat "$PROXY_PID_FILE" 2>/dev/null || true)"
    if is_alive "$pid"; then echo "Proxy already running (pid $pid). Stop first: ocproxy stop"; exit 1; else rm -f "$PROXY_PID_FILE"; fi
  fi

  [[ -n "$port" ]] || port="$(find_free_port)"
  local run_id="run-$(date +%Y%m%d-%H%M%S)-$$"
  local log_file="$LOG_DIR/${run_id}.txt"

  echo "Starting proxy on port $port (log-level=$log_level)..."
  CONFIG="$CONFIG" PORT="$port" LOG_LEVEL="$log_level" RUN_ID="$run_id" \
    nohup node "$BASE_DIR/proxy.mjs" >"$log_file" 2>&1 &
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
    echo "Proxy failed to start. Check log: $log_file"
    kill "$proxy_pid" 2>/dev/null || true
    rm -f "$PROXY_PID_FILE"
    exit 1
  fi
  echo "Proxy started (pid $proxy_pid). Log: $log_file"

  if [[ "$no_cf" -eq 0 ]]; then
    if ! command -v cloudflared >/dev/null 2>&1; then
      if [[ "$install_deps" -eq 1 ]]; then cmd_deps_install || true; else echo "cloudflared missing. Run: ocproxy deps install"; fi
    fi
    if command -v cloudflared >/dev/null 2>&1; then
      echo "Starting cloudflared tunnel..."
      nohup cloudflared tunnel --url "http://127.0.0.1:$port" >>"$log_file" 2>&1 &
      local cf_pid=$!
      echo "$cf_pid" > "$CF_PID_FILE"
      local tunnel_url=""
      for _ in $(seq 1 60); do
        tunnel_url="$(grep -oE 'https://[-a-zA-Z0-9]+\.trycloudflare\.com' "$log_file" 2>/dev/null | head -n1 || true)"
        [[ -n "$tunnel_url" ]] && break
        is_alive "$cf_pid" || break
        sleep 0.5
      done
      if [[ -n "$tunnel_url" ]]; then
        echo "$tunnel_url" > "$TUNNEL_URL_FILE"
        echo "Tunnel URL: $tunnel_url"
        echo "Cursor base URL: ${tunnel_url}/openai/v1"
      else
        echo "cloudflared started (pid $cf_pid) but no URL detected yet."
      fi
    else
      echo "Continuing without tunnel. Local URL: http://127.0.0.1:$port/openai/v1"
    fi
  fi
  echo ""
  echo "Local base URL: http://127.0.0.1:$port/openai/v1"
  echo "Clients: $(_client_names | tr '\n' ' ')"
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
  [[ "$stopped" -eq 1 ]] && echo "Stopped proxy and cloudflared." || echo "Nothing was running."
}

cmd_status() {
  local proxy_pid="" cf_pid=""
  [[ -f "$PROXY_PID_FILE" ]] && proxy_pid="$(cat "$PROXY_PID_FILE" 2>/dev/null || true)"
  [[ -f "$CF_PID_FILE" ]] && cf_pid="$(cat "$CF_PID_FILE" 2>/dev/null || true)"
  if is_alive "$proxy_pid"; then
    echo "Proxy: RUNNING (pid $proxy_pid)"
    [[ -f "$PORT_FILE" ]] && echo "Port: $(cat "$PORT_FILE")"
    [[ -f "$RUNID_FILE" ]] && echo "Run: $(cat "$RUNID_FILE")"
    if [[ -f "$TUNNEL_URL_FILE" ]]; then
      local u; u="$(cat "$TUNNEL_URL_FILE")"
      echo "Tunnel: $u"
      echo "Base URL: ${u}/openai/v1"
    else
      local p; p="$(cat "$PORT_FILE" 2>/dev/null || echo 8080)"
      echo "Base URL: http://127.0.0.1:${p}/openai/v1"
    fi
  else
    echo "Proxy: STOPPED"
  fi
  if is_alive "$cf_pid"; then echo "Cloudflared: RUNNING (pid $cf_pid)"; else echo "Cloudflared: STOPPED"; fi
  echo "Config: $CONFIG"
}
