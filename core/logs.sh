cmd_logs() {
  local follow=0 client="" upstream="" json=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --follow) follow=1; shift ;;
      --client) client="${2:-}"; shift 2 ;;
      --upstream) upstream="${2:-}"; shift 2 ;;
      --json) json=1; shift ;;
      *) break ;;
    esac
  done
  local run_id="${1:-}"
  if [[ -z "$run_id" && -f "$RUNID_FILE" ]]; then run_id="$(cat "$RUNID_FILE")"; fi

  local structured="$LOG_DIR/$run_id/proxy.jsonl"
  local fallback="$LOG_DIR/$run_id.txt"
  local source=""
  if [[ -f "$structured" ]]; then source="$structured"; elif [[ -f "$fallback" ]]; then source="$fallback"; else
    source="$(latest_log)" ; fi
  [[ -n "$source" && -f "$source" ]] || { echo "No log file found."; exit 1; }

  echo "Log: $source"

  if [[ "$source" == *.jsonl ]]; then
    local filter_args=()
    [[ -n "$client" ]] && filter_args+=("--client" "$client")
    [[ -n "$upstream" ]] && filter_args+=("--upstream" "$upstream")
    if [[ "$follow" -eq 1 ]]; then
      tail -n 200 -f "$source" | python3 -u - "${filter_args[@]}" "--json=$json" <<'PY'
import sys, json
args = sys.argv[1:]
client = args[args.index('--client')+1] if '--client' in args else None
upstream = args[args.index('--upstream')+1] if '--upstream' in args else None
as_json = '--json=1' in args
for line in sys.stdin:
    try: r = json.loads(line)
    except Exception: continue
    if client and r.get('client') != client: continue
    if upstream and r.get('upstream') != upstream: continue
    print(line.rstrip() if as_json else f"{r.get('ts','')} [{r.get('level','')}] {r.get('msg','')}")
PY
    else
      python3 - "$source" "${filter_args[@]}" "--json=$json" <<'PY'
import sys, json
path = sys.argv[1]
args = sys.argv[2:]
client = args[args.index('--client')+1] if '--client' in args else None
upstream = args[args.index('--upstream')+1] if '--upstream' in args else None
as_json = '--json=1' in args
lines = []
with open(path) as f:
    for line in f:
        try: r = json.loads(line)
        except Exception: continue
        if client and r.get('client') != client: continue
        if upstream and r.get('upstream') != upstream: continue
        lines.append(line.rstrip() if as_json else f"{r.get('ts','')} [{r.get('level','')}] {r.get('msg','')}")
for line in lines[-200:]:
    print(line)
PY
    fi
  else
    if [[ "$follow" -eq 1 ]]; then tail -n 100 -f "$source"; else tail -n 100 "$source"; fi
  fi
}
