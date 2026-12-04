# JSON config helpers.
ensure_config() {
  [[ -f "$CONFIG" ]] || printf '{}\n' > "$CONFIG"
  chmod 600 "$CONFIG" 2>/dev/null || true
}

cfg_get() {
  python3 - "$CONFIG" "$@" <<'PY'
import json, sys
path = sys.argv[1]
keys = sys.argv[2:]
try:
    with open(path) as f:
        c = json.load(f)
except Exception:
    c = {}
for k in keys:
    if not isinstance(c, dict) or k not in c:
        print('')
        sys.exit(0)
    c = c[k]
if c is None:
    print('')
elif isinstance(c, (dict, list)):
    print(json.dumps(c))
else:
    print(c)
PY
}

cfg_set() {
  python3 - "$CONFIG" "$@" <<'PY'
import json, sys
path = sys.argv[1]
keys = sys.argv[2:-1]
val = sys.argv[-1]
try:
    with open(path) as f:
        c = json.load(f)
except Exception:
    c = {}
cur = c
for k in keys[:-1]:
    nxt = cur.get(k)
    if not isinstance(nxt, dict):
        nxt = {}
        cur[k] = nxt
    cur = nxt
cur[keys[-1]] = val
with open(path, 'w') as f:
    json.dump(c, f, indent=2)
    f.write('\n')
PY
  chmod 600 "$CONFIG" 2>/dev/null || true
}

cfg_remove() {
  python3 - "$CONFIG" "$@" <<'PY'
import json, sys
path = sys.argv[1]
keys = sys.argv[2:]
try:
    with open(path) as f:
        c = json.load(f)
except Exception:
    sys.exit(0)
cur = c
for k in keys[:-1]:
    cur = cur.get(k)
    if not isinstance(cur, dict):
        sys.exit(0)
cur.pop(keys[-1], None)
with open(path, 'w') as f:
    json.dump(c, f, indent=2)
    f.write('\n')
PY
  chmod 600 "$CONFIG" 2>/dev/null || true
}

cfg_has() {
  local v
  v="$(cfg_get "$@")"
  [[ -n "$v" ]]
}
