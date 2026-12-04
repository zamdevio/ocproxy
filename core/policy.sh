# Rate limits, allowlists, and per-client limits.
_set_list() {
  config_lock
  python3 - "$CONFIG" "$@" <<'PY'
import json, sys
path, scope, name, field, raw = sys.argv[1], sys.argv[2], sys.argv[3], sys.argv[4], sys.argv[5]
try:
    c = json.load(open(path))
except Exception:
    c = {}
c.setdefault(scope, {}).setdefault(name, {})[field] = [x.strip() for x in raw.split(',') if x.strip()]
with open(path, 'w') as f:
    json.dump(c, f, indent=2)
    f.write('\n')
PY
  chmod 600 "$CONFIG" 2>/dev/null || true
  config_unlock
}

cmd_policy() {
  ensure_config
  local scope="${1:-}" name="${2:-}"
  shift 2 || true
  [[ -n "$scope" && -n "$name" ]] || { echo "Usage: ocproxy policy client|upstream NAME [flags]"; exit 1; }
  case "$scope" in
    client)
      local rpm="" allow="" deny="" maxbody=""
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --rpm) rpm="${2:-}"; shift 2 ;;
          --allow) allow="${2:-}"; shift 2 ;;
          --deny) deny="${2:-}"; shift 2 ;;
          --max-body) maxbody="${2:-}"; shift 2 ;;
          *) echo "Unknown option: $1"; exit 1 ;;
        esac
      done
      [[ -n "$rpm" ]] && cfg_set clients "$name" rate_limit requests_per_minute "$rpm"
      [[ -n "$maxbody" ]] && cfg_set clients "$name" max_body_bytes "$maxbody"
      [[ -n "$allow" ]] && _set_list clients "$name" allowed_models "$allow"
      [[ -n "$deny" ]] && _set_list clients "$name" denied_models "$deny"
      echo "Policy updated for client '$name'"
      ;;
    upstream)
      local rpm="" conc=""
      while [[ $# -gt 0 ]]; do
        case "$1" in
          --rpm) rpm="${2:-}"; shift 2 ;;
          --concurrency) conc="${2:-}"; shift 2 ;;
          *) echo "Unknown option: $1"; exit 1 ;;
        esac
      done
      [[ -n "$rpm" ]] && cfg_set upstreams "$name" rate_limit requests_per_minute "$rpm"
      [[ -n "$conc" ]] && cfg_set upstreams "$name" concurrency "$conc"
      echo "Policy updated for upstream '$name'"
      ;;
    *)
      echo "Usage: ocproxy policy client|upstream NAME [--rpm N] [--allow m,m] [--deny m,m] [--max-body N] [--concurrency N]"
      exit 1
      ;;
  esac
}
