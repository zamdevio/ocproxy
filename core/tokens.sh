# Named client tokens.
_client_names() {
  python3 - "$CONFIG" <<'PY'
import json, sys
try:
    c = json.load(open(sys.argv[1]))
except Exception:
    c = {}
for name in sorted((c.get('clients') or {}).keys()):
    print(name)
PY
}

_client_field() {
  python3 - "$CONFIG" "$1" "$2" <<'PY'
import json, sys
path, name, field = sys.argv[1], sys.argv[2], sys.argv[3]
try:
    c = json.load(open(path))
except Exception:
    c = {}
client = (c.get('clients') or {}).get(name, {})
v = client.get(field, '')
print('' if v is None else v)
PY
}

_set_client_field() {
  config_lock
  python3 - "$CONFIG" "$@" <<'PY'
import json, sys
path, name, field, val = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4]
try:
    c = json.load(open(path))
except Exception:
    c = {}
c.setdefault('clients', {}).setdefault(name, {})[field] = val
with open(path, 'w') as f:
    json.dump(c, f, indent=2)
    f.write('\n')
PY
  chmod 600 "$CONFIG" 2>/dev/null || true
  config_unlock
}

cmd_token() {
  ensure_config
  case "${1:-}" in
    add|set)
      local name="${2:-}" value="${3:-}" up="" proto=""
      shift 2 || true
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --upstream) up="${2:-}"; shift 2 ;;
          --protocol) proto="${2:-}"; shift 2 ;;
          *) value="$1"; shift ;;
        esac
      done
      [[ -n "$name" ]] || { echo "Usage: ocproxy token add NAME [VALUE] [--upstream N] [--protocol P]"; exit 1; }
      # Legacy aliases keep old muscle memory working.
      case "$name" in
        ui)
          value="$(with_ui_prefix "${value:-ui_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')}")"
          cfg_set ui token "$value"
          echo "Saved UI token: $(mask "$value")"; return 0
          ;;
        opencode)
          [[ -n "$value" ]] || { read -rsp "Enter opencode key: " value; echo; }
          cfg_set upstreams go api_key "$value"
          echo "Saved upstream go api_key: $(mask "$value")"; return 0
          ;;
        session)
          [[ "$value" == "auto" ]] && value="ses_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
          [[ -n "$value" ]] || { read -rsp "Enter session id: " value; echo; }
          cfg_set upstreams go session "$value"
          echo "Saved upstream go session: $value"; return 0
          ;;
      esac
      [[ -n "$value" ]] || { read -rsp "Enter token for $name: " value; echo; }
      [[ -n "$value" ]] || { echo "Empty token"; exit 1; }
      [[ -n "$up" ]] || up="$(cfg_get defaults upstream)"
      [[ -n "$up" ]] || up="go"
      [[ -n "$proto" ]] || proto="$(cfg_get defaults protocol)"
      [[ -n "$proto" ]] || proto="openai"
      _set_client_field "$name" token "$value"
      _set_client_field "$name" upstream "$up"
      _set_client_field "$name" protocol "$proto"
      echo "Saved client '$name': $(mask "$value") (upstream=$up, protocol=$proto)"
      ;;
    list)
      if [[ "${2:-}" == "--names" ]]; then _client_names; return 0; fi
      sty_title "Clients"
      python3 - "$CONFIG" <<'PY'
import json, sys
try:
    c = json.load(open(sys.argv[1]))
except Exception:
    c = {}
clients = c.get('clients') or {}
rows = [f"{'NAME':<18} {'TOKEN':<16} {'UPSTREAM':<14} PROTOCOL"]
for name in sorted(clients):
    v = clients[name].get('token', '')
    m = '*' * 4 if len(v) <= 6 else v[:3] + '...' + v[-4:]
    rows.append(f"{name:<18} {m:<16} {clients[name].get('upstream',''):<14} {clients[name].get('protocol','')}")
print('\n'.join(rows))
PY
      ;;
    get)
      local name="${2:-}" reveal=0
      [[ "${3:-}" == "--reveal" ]] && reveal=1
      [[ -n "$name" ]] || { echo "Usage: ocproxy token get NAME [--reveal]"; exit 1; }
      if [[ "$name" == "ui" ]]; then
        local uv; uv="$(cfg_get ui token)"
        [[ -n "$uv" ]] || { echo "No UI token set"; exit 1; }
        if [[ "$reveal" -eq 1 ]]; then echo "$uv"; else echo "$(mask "$uv")"; fi
        return 0
      fi
      local v; v="$(_client_field "$name" token)"
      [[ -n "$v" ]] || { echo "Unknown client: $name"; exit 1; }
      if [[ "$reveal" -eq 1 ]]; then echo "$v"; else echo "$(mask "$v")"; fi
      ;;
    remove|rm)
      local name="${2:-}"
      [[ -n "$(_client_field "$name" token)" ]] || { echo "Unknown client: $name"; exit 1; }
      cfg_remove clients "$name"
      echo "Removed client '$name'"
      ;;
    rename)
      local old="${2:-}" new="${3:-}"
      [[ -n "$(_client_field "$old" token)" ]] || { echo "Unknown client: $old"; exit 1; }
      config_lock
      python3 - "$CONFIG" "$old" "$new" <<'PY'
import json, sys
path, old, new = sys.argv[1], sys.argv[2], sys.argv[3]
c = json.load(open(path))
c['clients'][new] = c['clients'].pop(old)
with open(path, 'w') as f:
    json.dump(c, f, indent=2)
    f.write('\n')
PY
      chmod 600 "$CONFIG" 2>/dev/null || true
      config_unlock
      echo "Renamed '$old' to '$new'"
      ;;
    *)
      echo "Usage: ocproxy token add|list|get|remove|rename NAME [VALUE] [--reveal]"
      exit 1
      ;;
  esac
}
