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
