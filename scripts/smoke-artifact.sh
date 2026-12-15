#!/usr/bin/env bash
# Smoke the built artifact (apps/cli/dist/cli.js) in a throwaway home.
set -u
ROOT=$(cd "$(dirname "$0")/.." && pwd)
CLI="bun $ROOT/apps/cli/dist/cli.js"
SANDBOX=$(mktemp -d /tmp/ocproxy-smoke-XXXXXX)
export OCPROXY_HOME=$SANDBOX
PASS=0; FAIL=0
step() { # step <name> <cmd...>
  local name=$1; shift
  if "$@" >"$SANDBOX/step.log" 2>&1; then
    echo "✓ $name"; PASS=$((PASS+1))
  else
    echo "✗ $name"; sed 's/^/    /' "$SANDBOX/step.log" | head -6; FAIL=$((FAIL+1))
  fi
}

echo "sandbox: $SANDBOX"
step "version" $CLI version
step "config path" $CLI config path
TOKEN=$($CLI token add smoke --json 2>/dev/null | python3 -c "import json,sys; print(json.load(sys.stdin)['data']['token'])" 2>/dev/null)
if [ -n "${TOKEN:-}" ]; then echo "✓ token add (${TOKEN:0:12}…)"; PASS=$((PASS+1)); else echo "✗ token add"; FAIL=$((FAIL+1)); fi
step "token list --json" $CLI token list --json
step "upstream list" $CLI upstream list
step "context show" $CLI context show
step "context set" $CLI context set --strategy trim-oldest --max-tokens 9000
step "context show after" $CLI context show
step "config validate" $CLI config validate
step "config migrate" $CLI config migrate
step "service start" $CLI service start --remote local 2>/dev/null || $CLI service start
step "service status" $CLI service status
step "pair rotate" $CLI pair rotate --remote local
step "models" $CLI models
step "completions zsh" $CLI completions zsh
step "completions man" $CLI completions man
step "service logs (empty ok)" $CLI service logs --lines 5
step "service stop" $CLI service stop
step "service status after stop" $CLI service status
step "config export" $CLI config export

echo
echo "pass=$PASS fail=$FAIL"
rm -rf "$SANDBOX"
[ "$FAIL" -eq 0 ]
