# Token commands (legacy schema; Phase 03 replaces with named clients).
token_key() {
  case "$1" in
    opencode) echo "opencode_api_key" ;;
    session)  echo "session_id" ;;
    cursor)   echo "cursor_token" ;;
    *) echo "" ;;
  esac
}

cmd_token() {
  ensure_config
  case "${1:-}" in
    set)
      local name="${2:-}" value="${3:-}" key
      key="$(token_key "$name")"
      [[ -n "$key" ]] || { echo "Unknown token: $name (opencode|session|cursor)"; exit 1; }
      [[ -n "$value" ]] || { read -rsp "Enter $name token: " value; echo; }
      [[ -n "$value" ]] || { echo "Empty token"; exit 1; }
      if [[ "$name" == "session" && "$value" == "auto" ]]; then
        value="ses_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
      fi
      cfg_set "$key" "$value"
      echo "Saved $name token: $(mask "$value")"
      ;;
    get)
      local name="${2:-}" reveal=0 key v
      [[ "${3:-}" == "--reveal" ]] && reveal=1
      key="$(token_key "$name")"
      [[ -n "$key" ]] || { echo "Unknown token: $name"; exit 1; }
      v="$(cfg_get "$key")"
      if [[ "$reveal" -eq 1 ]]; then echo "$v"; else echo "$(mask "$v")"; fi
      ;;
    *)
      echo "Usage: ocproxy token set|get <opencode|session|cursor> [value] [--reveal]"
      exit 1
      ;;
  esac
}
