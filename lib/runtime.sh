# Process, port, and config-lock helpers.
config_lock() {
  local i=0
  while ! mkdir "$LOCK_DIR" 2>/dev/null; do
    i=$((i + 1))
    (( i > 100 )) && rmdir "$LOCK_DIR" 2>/dev/null || true
    sleep 0.05
  done
}

config_unlock() {
  rmdir "$LOCK_DIR" 2>/dev/null || true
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

latest_run() {
  ls -td "$LOG_DIR"/run_* 2>/dev/null | head -n1
}
