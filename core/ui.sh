ensure_ui_built() {
  local ui_dir="$BASE_DIR/ui"
  [[ -f "$ui_dir/dist/index.html" && -d "$ui_dir/node_modules" ]] && return 0

  if ! command -v npm >/dev/null 2>&1 && ! command -v pnpm >/dev/null 2>&1; then
    sty_err "UI needs npm or pnpm for the first build. Install one and retry."
    return 1
  fi

  sty_dim "First UI run: installing dependencies and building (see logs/ui.log)..."
  : > "$UI_LOG_FILE"
  if command -v npm >/dev/null 2>&1; then
    if ! (cd "$ui_dir" && npm install --no-audit --no-fund && npm run build) >>"$UI_LOG_FILE" 2>&1; then
      sty_err "UI build failed. See logs/ui.log"; return 1
    fi
  else
    if ! (cd "$ui_dir" && pnpm install && pnpm build) >>"$UI_LOG_FILE" 2>&1; then
      sty_err "UI build failed. See logs/ui.log"; return 1
    fi
  fi
  sty_ok "UI built"
}

cmd_ui() {
  ensure_config

  if [[ "${1:-}" == "token" ]]; then
    case "${2:-}" in
      set) local v; v="$(with_ui_prefix "${3:-}")"; cfg_set ui token "$v"; echo "UI token saved: $(mask "$v")" ;;
      get) echo "$(mask "$(cfg_get ui token)")" ;;
      remove) cfg_remove ui token; echo "UI token removed" ;;
      *) echo "Usage: ocproxy ui token set|get|remove [VALUE]"; exit 1 ;;
    esac
    return 0
  fi

  if [[ "${1:-}" == "restart" ]]; then
    cmd_ui stop >/dev/null 2>&1 || true
    shift
  fi

  if [[ "${1:-}" == "stop" ]]; then
    if [[ -f "$UI_PID_FILE" ]]; then
      local pid; pid="$(cat "$UI_PID_FILE" 2>/dev/null || true)"
      if is_alive "$pid"; then
        kill "$pid" 2>/dev/null || true
        for _ in $(seq 1 20); do is_alive "$pid" || break; sleep 0.25; done
        is_alive "$pid" && kill -9 "$pid" 2>/dev/null || true
        sty_ok "UI stopped"
      else
        sty_dim "UI was not running"
      fi
      rm -f "$UI_PID_FILE"
    else
      sty_dim "UI was not running"
    fi
    return 0
  fi

  if [[ "${1:-}" == "status" ]]; then
    local pid=""
    [[ -f "$UI_PID_FILE" ]] && pid="$(cat "$UI_PID_FILE" 2>/dev/null || true)"
    sty_title "ocproxy UI"
    if is_alive "$pid"; then
      sty_ok "UI: RUNNING (pid $pid)"
      local t p
      t="$(cfg_get ui token)"
      p="$(cat "$RUN_DIR/ui.port" 2>/dev/null || echo 8787)"
      if [[ -n "$t" ]]; then sty_kv "open" "http://127.0.0.1:${p}/?token=${t}"; else sty_kv "open" "http://127.0.0.1:${p}/"; fi
    else
      sty_warn "UI: STOPPED"
    fi
    sty_kv "log" "logs/ui.log"
    return 0
  fi

  local port=""
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --port) port="${2:-8787}"; shift 2 ;;
      --host) echo "--host requires a UI token; set with: ocproxy ui token set <value>"; shift 2 ;;
      *) echo "Unknown option: $1"; exit 1 ;;
    esac
  done
  [[ -n "$port" ]] || port="$(find_free_port)"

  # Already running: do not fail, just report status.
  if [[ -f "$UI_PID_FILE" ]]; then
    local pid; pid="$(cat "$UI_PID_FILE" 2>/dev/null || true)"
    if is_alive "$pid"; then
      sty_dim "UI is already running — showing current status."
      cmd_ui status
      return 0
    else
      rm -f "$UI_PID_FILE"
    fi
  fi

  local ui_token
  ui_token="$(cfg_get ui token)"
  if [[ -z "$ui_token" ]]; then
    ui_token="ui_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
    cfg_set ui token "$ui_token"
    sty_dim "Generated UI token: $ui_token"
  fi

  ensure_ui_built || exit 1

  nohup node "$BASE_DIR/ui/server.mjs" --port "$port" --host 127.0.0.1 >>"$UI_LOG_FILE" 2>&1 &
  local ui_pid=$!
  echo "$ui_pid" > "$UI_PID_FILE"
  echo "$port" > "$RUN_DIR/ui.port"

  local ready=0
  for _ in $(seq 1 40); do
    if python3 - "$port" <<'PY' >/dev/null 2>&1
import sys, urllib.request
try:
    urllib.request.urlopen(f"http://127.0.0.1:{sys.argv[1]}/api/ping", timeout=1).read()
    sys.exit(0)
except Exception:
    sys.exit(1)
PY
    then ready=1; break; fi
    is_alive "$ui_pid" || break
    sleep 0.25
  done

  if [[ "$ready" -ne 1 ]]; then
    sty_err "UI failed to start. See logs/ui.log"
    kill "$ui_pid" 2>/dev/null || true
    rm -f "$UI_PID_FILE" "$RUN_DIR/ui.port"
    exit 1
  fi

  sty_title "ocproxy UI"
  sty_ok "UI started (pid $ui_pid)"
  sty_kv "open" "http://127.0.0.1:${port}/?token=${ui_token}"
  sty_dim "The token is consumed on first visit and removed from the URL."
  sty_kv "log" "logs/ui.log"
}
