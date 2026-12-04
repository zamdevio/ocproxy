cmd_logs_delete() {
  local run="" file="" client="" upstream="" all=0 truncate=0 yes=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --run) run="${2:-}"; shift 2 ;;
      --file) file="${2:-}"; shift 2 ;;
      --client) client="${2:-}"; shift 2 ;;
      --upstream) upstream="${2:-}"; shift 2 ;;
      --all) all=1; shift ;;
      --truncate) truncate=1; shift ;;
      --yes|-y) yes=1; shift ;;
      -h|--help) echo "Usage: ocproxy logs delete [--run RUN] [--file NAME] [--client NAME] [--upstream NAME] [--all] [--truncate] [--yes]"; return 0 ;;
      *) echo "Unknown option: $1"; exit 1 ;;
    esac
  done

  [[ -n "$run" ]] || run="$(cat "$RUNID_FILE" 2>/dev/null || true)"
  [[ -n "$run" ]] || { sty_err "No run id. Pass --run RUN_ID."; exit 1; }
  local run_dir="$LOG_DIR/$run"
  [[ -d "$run_dir" ]] || { sty_err "No such run: $run"; exit 1; }

  local -a targets=()
  if [[ "$all" -eq 1 ]]; then
    while IFS= read -r f; do targets+=("$f"); done < <(find "$run_dir" -type f | sort)
  elif [[ -n "$file" ]]; then
    targets+=("$run_dir/$file")
  elif [[ -n "$client" ]]; then
    targets+=("$run_dir/clients/$(safe_name "$client").log")
  elif [[ -n "$upstream" ]]; then
    targets+=("$run_dir/upstreams/$(safe_name "$upstream").log")
  else
    targets+=("$run_dir/proxy.jsonl" "$run_dir/proxy.log")
  fi

  local -a valid=()
  local t
  for t in "${targets[@]}"; do
    [[ -f "$t" ]] && [[ "$t" == "$run_dir/"* ]] && valid+=("$t")
  done
  if [[ ${#valid[@]} -eq 0 ]]; then
    sty_warn "No matching log files to delete."
    return 0
  fi

  echo "Targets in logs/$run:"
  for t in "${valid[@]}"; do echo "  ${t#$run_dir/}"; done

  if [[ "$yes" -eq 0 ]]; then
    local answer
    read -r -p "Delete ${#valid[@]} file(s)? [y/N] " answer
    [[ "$answer" =~ ^[Yy]$ ]] || { sty_dim "Cancelled."; return 0; }
  fi

  local n=0
  for t in "${valid[@]}"; do
    if [[ "$truncate" -eq 1 ]]; then
      : > "$t"
    else
      rm -f "$t"
    fi
    n=$((n + 1))
  done
  sty_ok "${n} log file(s) $([[ "$truncate" -eq 1 ]] && echo cleared || echo deleted)."
}

cmd_logs() {
  if [[ "${1:-}" == "delete" ]]; then shift; cmd_logs_delete "$@"; return 0; fi
  local follow=0 client="" upstream="" json=0 cloudflared=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --follow) follow=1; shift ;;
      --client) client="${2:-}"; shift 2 ;;
      --upstream) upstream="${2:-}"; shift 2 ;;
      --json) json=1; shift ;;
      --cloudflared) cloudflared=1; shift ;;
      *) break ;;
    esac
  done
  local run_id="${1:-}"
  if [[ -z "$run_id" && -f "$RUNID_FILE" ]]; then run_id="$(cat "$RUNID_FILE")"; fi
  if [[ -z "$run_id" ]]; then
    local latest; latest="$(latest_run)"
    [[ -n "$latest" ]] && run_id="$(basename "$latest")"
  fi

  local run_dir="$LOG_DIR/$run_id"
  [[ -d "$run_dir" ]] || { sty_err "No run directory for '$run_id'"; exit 1; }

  if [[ "$cloudflared" -eq 1 ]]; then
    local cf_log="$run_dir/cloudflared.log"
    [[ -f "$cf_log" ]] || { sty_err "No cloudflared log in logs/$run_id"; exit 1; }
    sty_kv "run dir" "logs/$run_id"
    if [[ "$follow" -eq 1 ]]; then tail -n 100 -f "$cf_log"; else tail -n 100 "$cf_log"; fi
    return 0
  fi

  local structured="$run_dir/proxy.jsonl"
  local plain="$run_dir/proxy.log"
  sty_kv "run dir" "logs/$run_id"

  if [[ -f "$structured" ]]; then
    local filter_args=()
    [[ -n "$client" ]] && filter_args+=("--client" "$client")
    [[ -n "$upstream" ]] && filter_args+=("--upstream" "$upstream")
    if [[ "$follow" -eq 1 ]]; then
      tail -n 200 -f "$structured" | python3 -u - "${filter_args[@]}" "--json=$json" <<'PY'
import sys, json
args = sys.argv[1:]
client = args[args.index('--client') + 1] if '--client' in args else None
upstream = args[args.index('--upstream') + 1] if '--upstream' in args else None
as_json = '--json=1' in args
for line in sys.stdin:
    try: r = json.loads(line)
    except Exception: continue
    if client and r.get('client') != client: continue
    if upstream and r.get('upstream') != upstream: continue
    print(line.rstrip() if as_json else f"{r.get('ts','')} [{r.get('level','')}] {r.get('msg','')}")
PY
    else
      python3 - "$structured" "${filter_args[@]}" "--json=$json" <<'PY'
import sys, json
path = sys.argv[1]
args = sys.argv[2:]
client = args[args.index('--client') + 1] if '--client' in args else None
upstream = args[args.index('--upstream') + 1] if '--upstream' in args else None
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
  elif [[ -f "$plain" ]]; then
    if [[ "$follow" -eq 1 ]]; then tail -n 100 -f "$plain"; else tail -n 100 "$plain"; fi
  else
    sty_err "No proxy log in logs/$run_id"
    exit 1
  fi
}
