# JSON config helpers.
ensure_config() {
  [[ -f "$CONFIG" ]] || printf '{}\n' > "$CONFIG"
  migrate_config
  chmod 600 "$CONFIG" 2>/dev/null || true
}

migrate_config() {
  config_lock
  python3 - "$CONFIG" <<'PY'
import json, sys
path = sys.argv[1]
try:
    with open(path) as f:
        c = json.load(f)
except Exception:
    c = {}

changed = False

if 'upstreams' not in c:
    upstream = {
        'type': 'opencode-go',
        'base_url': 'https://opencode.ai/inference/go',
        'requires_session': True,
    }
    if 'opencode_api_key' in c:
        upstream['api_key'] = c.pop('opencode_api_key')
        changed = True
    if 'session_id' in c:
        upstream['session'] = c.pop('session_id')
        changed = True
    c['upstreams'] = {'go': upstream}
    changed = True

if 'clients' not in c:
    token = c.pop('cursor_token', '')
    c['clients'] = {
        'cursor': {
            'token': token,
            'upstream': 'go',
            'protocol': 'openai',
        }
    }
    changed = True

if 'defaults' not in c:
    c['defaults'] = {'upstream': 'go', 'protocol': 'openai', 'log_level': 'info'}
    changed = True

for name, client in (c.get('clients') or {}).items():
    if isinstance(client, dict) and 'upstreams' not in client:
        first = client.get('upstream')
        client['upstreams'] = [first] if first else []
        changed = True

if changed:
    with open(path, 'w') as f:
        json.dump(c, f, indent=2)
        f.write('\n')
PY
  config_unlock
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
  config_lock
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
  config_unlock
}

cfg_remove() {
  config_lock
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
  config_unlock
}

cfg_has() {
  local v
  v="$(cfg_get "$@")"
  [[ -n "$v" ]]
}
