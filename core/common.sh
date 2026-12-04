# Shared globals and helpers. Sourced by ocproxy.sh.
BASE_DIR="$(cd -P -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
CONFIG="$BASE_DIR/config.json"
RUN_DIR="$BASE_DIR/run"
LOG_DIR="$BASE_DIR/logs"
CACHE_DIR="$BASE_DIR/cache"
PROXY_PID_FILE="$RUN_DIR/proxy.pid"
CF_PID_FILE="$RUN_DIR/cloudflared.pid"
RUNID_FILE="$RUN_DIR/runid"
PORT_FILE="$RUN_DIR/port"
TUNNEL_URL_FILE="$RUN_DIR/tunnel_url"
LOCK_DIR="$RUN_DIR/config.lock"

mkdir -p "$BASE_DIR" "$RUN_DIR" "$LOG_DIR" "$CACHE_DIR"

mask() {
  local v="$1"
  if [[ -z "$v" ]]; then echo "(not set)"; return; fi
  local n=${#v}
  if (( n <= 6 )); then echo "****"; return; fi
  echo "${v:0:3}...${v:n-4:4}"
}

is_alive() {
  local pid="$1"
  [[ -n "$pid" ]] && kill -0 "$pid" 2>/dev/null
}

find_free_port() {
  python3 - <<'PY'
import socket
s = socket.socket()
s.bind(('', 0))
print(s.getsockname()[1])
s.close()
PY
}

latest_log() {
  ls -t "$LOG_DIR"/*.txt "$LOG_DIR"/*.jsonl 2>/dev/null | head -n1
}

config_lock() {
  local i=0
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    i=$((i + 1))
    if (( i > 100 )); then
      rmdir "$LOCK_DIR" 2>/dev/null || true
    fi
    sleep 0.05
  done
}

config_unlock() {
  rmdir "$LOCK_DIR" 2>/dev/null || true
}

with_lock() {
  config_lock
  "$@"
  local rc=$?
  config_unlock
  return $rc
}
