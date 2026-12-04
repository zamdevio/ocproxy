cmd_logs() {
  local follow=0
  [[ "${1:-}" == "--follow" ]] && { follow=1; shift; }
  local run_id="${1:-}" log_file=""
  if [[ -n "$run_id" ]]; then
    log_file="$LOG_DIR/${run_id}.txt"
  elif [[ -f "$RUNID_FILE" ]]; then
    log_file="$LOG_DIR/$(cat "$RUNID_FILE").txt"
  else
    log_file="$(latest_log)"
  fi
  [[ -n "$log_file" && -f "$log_file" ]] || { echo "No log file found."; exit 1; }
  echo "Log: $log_file"
  if [[ "$follow" -eq 1 ]]; then tail -n 100 -f "$log_file"; else tail -n 100 "$log_file"; fi
}
