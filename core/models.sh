# Live model discovery from upstream catalogs.
cmd_models() {
  ensure_config
  local upstream_filter="" client_filter="" as_json=0 refresh=0
  while [[ $# -gt 0 ]]; do
    case "$1" in
      --upstream) upstream_filter="${2:-}"; shift 2 ;;
      --client) client_filter="${2:-}"; shift 2 ;;
      --json) as_json=1; shift ;;
      --refresh) refresh=1; shift ;;
      --help|-h) echo "Usage: ocproxy models [--upstream NAME] [--client NAME] [--json] [--refresh]"; return 0 ;;
      *) echo "Unknown option: $1"; exit 1 ;;
    esac
  done

  mkdir -p "$CACHE_DIR/models"

  python3 - "$CONFIG" "$CACHE_DIR/models" "$upstream_filter" "$client_filter" "$refresh" "$as_json" "$BASE_DIR/models.md" <<'PY'
import json, os, sys, time, urllib.request, urllib.error

config_path, cache_dir, up_filter, client_filter, refresh, as_json, guide = sys.argv[1:]
refresh = refresh == '1'
as_json = as_json == '1'

try:
    c = json.load(open(config_path))
except Exception:
    c = {}

clients = c.get('clients') or {}
if client_filter and client_filter in clients:
    resolved = clients[client_filter].get('upstream') or (c.get('defaults') or {}).get('upstream') or 'go'
    if not up_filter:
        up_filter = resolved

ups = c.get('upstreams') or {}
if up_filter:
    ups = {k: v for k, v in ups.items() if k == up_filter}
if not ups:
    print('No upstreams to query.')
    sys.exit(0)

def endpoint(u):
    t = u.get('type') or 'openai-compatible'
    base = (u.get('base_url') or '').rstrip('/')
    if t in ('opencode-go', 'opencode-console'):
        return f'{base}/v1/models'
    if t == 'google':
        return f'{base}/models'
    return f'{base}/models'

def headers(u):
    t = u.get('type') or 'openai-compatible'
    key = u.get('api_key') or ''
    h = {'User-Agent': 'ocproxy-models/1.0', 'Accept': 'application/json'}
    if t == 'anthropic':
        h['x-api-key'] = key
        h['anthropic-version'] = '2023-06-01'
    elif t == 'google':
        h['x-goog-api-key'] = key
    else:
        h['Authorization'] = f'Bearer {key}'
    return h

def load_cache(name):
    p = os.path.join(cache_dir, f'{name}.json')
    if os.path.exists(p) and not refresh and time.time() - os.path.getmtime(p) < 6 * 3600:
        try:
            return json.load(open(p))
        except Exception:
            pass
    return None

def save_cache(name, data):
    with open(os.path.join(cache_dir, f'{name}.json'), 'w') as f:
        json.dump(data, f, indent=2)

def fetch(name, u):
    cached = load_cache(name)
    if cached is not None:
        return cached, True
    try:
        req = urllib.request.Request(endpoint(u), headers=headers(u))
        with urllib.request.urlopen(req, timeout=20) as r:
            data = json.load(r)
        save_cache(name, data)
        return data, False
    except urllib.error.HTTPError as e:
        return {'object': 'list', 'data': [], 'error': f'HTTP {e.code}'}, False
    except Exception as e:
        return {'object': 'list', 'data': [], 'error': str(e)}, False

ZDR = {
 'glm-5.3','glm-5.3-flash','kimi-k3','kimi-k3.1-pro','qwen3.8-max','qwen3.8-flash',
 'qwen3.7-plus','qwen4-max','minimax-m3','minimax-m3.1-flash','mimo-v2.6-pro',
 'mimo-v2.6-flash','hy3','hy4','hy4-preview','hy4-flash','longcat-2.5','step-5',
 'deepseek-v4.1-flash','deepseek-v4-pro'
}
TRAINS = {'beam-contributor','iceman-contributor-free','muse-spark-1.2-contributor','muse-spark-1.3-contributor'}
GLOBAL = {'deepseek-v4.1-flash','deepseek-v4-pro','longcat-2.5'}

def flags(mid):
    out = []
    if mid in ZDR: out.append('ZDR')
    if mid in TRAINS: out.append('TRAINS')
    if mid in GLOBAL: out.append('Global')
    return ','.join(out) or '-'

def num(v):
    if v is None: return '-'
    if isinstance(v, (int, float)):
        if v >= 1_000_000: return f'{v/1_000_000:.0f}M'
        if v >= 1_000: return f'{v/1_000:.0f}K'
        return str(v)
    return str(v)

def fields(m):
    limit = m.get('limit') or {}
    ctx = limit.get('context') or m.get('context_window') or m.get('inputTokenLimit')
    out = limit.get('output') or m.get('max_output_tokens') or m.get('max_tokens') or m.get('outputTokenLimit')
    cost = m.get('cost') or {}
    text = cost.get('text') or {}
    inp = (text.get('input') or {}).get('price') if isinstance(text.get('input'), dict) else None
    if inp is None:
        inp = m.get('input_cost_per_token')
    return num(ctx), num(out), inp if inp is not None else '-'

all_data = {}
rows = []
for name, u in ups.items():
    data, cached = fetch(name, u)
    all_data[name] = data
    if as_json:
        continue
    tag = 'cache' if cached else 'live'
    if data.get('error'):
        print(f'[{name}] {tag}: {data["error"]}')
        continue
    print(f'[{name}] {tag} -> {endpoint(u)}')
    for m in data.get('data') or []:
        mid = m.get('id') or m.get('name') or '?'
        ctx, mx, price = fields(m)
        rows.append((name, mid, ctx, mx, str(price), flags(mid)))

if as_json:
    print(json.dumps(all_data, indent=2))
else:
    print(f"{'UPSTREAM':<12} {'ID':<28} {'CTX':<8} {'MAX OUT':<9} {'PRICE':<10} FLAGS")
    for r in rows:
        print(f'{r[0]:<12} {r[1]:<28} {r[2]:<8} {r[3]:<9} {r[4]:<10} {r[5]}')
    print('')
    print(f'Curated guide: {guide}')
PY
}
