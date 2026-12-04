# Upstream registry.
DEFAULT_BASE_URL() {
  case "$1" in
    opencode-go)      echo "https://opencode.ai/inference/go" ;;
    opencode-console) echo "https://opencode.ai/inference" ;;
    openai)           echo "https://api.openai.com/v1" ;;
    anthropic)        echo "https://api.anthropic.com/v1" ;;
    google)           echo "https://generativelanguage.googleapis.com/v1beta" ;;
    *)                echo "" ;;
  esac
}

cmd_upstream() {
  ensure_config
  case "${1:-list}" in
    list)
      if [[ "${2:-}" == "--names" ]]; then
        python3 - "$CONFIG" <<'PY'
import json, sys
try:
    c = json.load(open(sys.argv[1]))
except Exception:
    c = {}
for name in sorted((c.get('upstreams') or {}).keys()): print(name)
PY
        return 0
      fi
      sty_title "Upstreams"
      python3 - "$CONFIG" <<'PY'
import json, sys
try:
    c = json.load(open(sys.argv[1]))
except Exception:
    c = {}
ups = c.get('upstreams') or {}
print(f"{'NAME':<14} {'TYPE':<18} {'API KEY':<16} BASE URL")
for name in sorted(ups):
    u = ups[name]
    key = str(u.get('api_key', ''))
    m = '*' * 4 if len(key) <= 6 else key[:3] + '...' + key[-4:]
    print(f"{name:<14} {u.get('type',''):<18} {m:<16} {u.get('base_url','')}")
PY
      ;;
    add)
      local name="${2:-}" type="" base="" key="" session="" no_session=0
      shift 2 || true
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --type) type="${2:-}"; shift 2 ;;
          --base-url) base="${2:-}"; shift 2 ;;
          --api-key) key="${2:-}"; shift 2 ;;
          --session) session="${2:-}"; shift 2 ;;
          --no-session) no_session=1; shift ;;
          *) echo "Unknown option: $1"; exit 1 ;;
        esac
      done
      [[ -n "$name" && -n "$type" ]] || { echo "Usage: ocproxy upstream add NAME --type TYPE [--base-url URL] [--api-key KEY] [--session SES]"; exit 1; }
      [[ -n "$base" ]] || base="$(DEFAULT_BASE_URL "$type")"
      if [[ -z "$base" ]]; then echo "Type '$type' needs --base-url"; exit 1; fi
      cfg_set upstreams "$name" type "$type"
      cfg_set upstreams "$name" base_url "$base"
      [[ -n "$key" ]] && cfg_set upstreams "$name" api_key "$key"
      if [[ "$type" == "opencode-go" ]]; then
        if [[ "$no_session" -eq 1 ]]; then
          cfg_set upstreams "$name" requires_session false
        else
          [[ -n "$session" ]] || session="ses_$(python3 -c 'import uuid;print(uuid.uuid4().hex)')"
          cfg_set upstreams "$name" session "$session"
          cfg_set upstreams "$name" requires_session true
        fi
      fi
      echo "Added upstream '$name' ($type) -> $base"
      ;;
    set)
      local name="${2:-}" field="${3:-}" value="${4:-}"
      [[ -n "$name" && -n "$field" && -n "$value" ]] || { echo "Usage: ocproxy upstream set NAME FIELD VALUE"; exit 1; }
      case "$field" in
        requires_session) [[ "$value" == "true" || "$value" == "false" ]] || { echo "Use true or false"; exit 1; } ;;
      esac
      cfg_set upstreams "$name" "$field" "$value"
      echo "Set $name.$field"
      ;;
    remove|rm)
      local name="${2:-}"
      [[ -n "$name" ]] || { echo "Usage: ocproxy upstream remove NAME"; exit 1; }
      cfg_remove upstreams "$name"
      echo "Removed upstream '$name'"
      ;;
    default)
      local name="${2:-}"
      [[ -n "$name" ]] || { echo "Usage: ocproxy upstream default NAME"; exit 1; }
      cfg_set defaults upstream "$name"
      echo "Default upstream: $name"
      ;;
    *)
      echo "Usage: ocproxy upstream list|add|set|remove|default"
      exit 1
      ;;
  esac
}
