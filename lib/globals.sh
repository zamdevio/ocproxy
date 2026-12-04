# Paths shared by every command.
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
