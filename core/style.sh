# CLI style + shared text helpers.
if [[ -t 1 && -z "${NO_COLOR:-}" ]]; then
  C_RESET=$'\033[0m'; C_BOLD=$'\033[1m'; C_DIM=$'\033[2m'
  C_RED=$'\033[31m'; C_GREEN=$'\033[32m'; C_YELLOW=$'\033[33m'
  C_BLUE=$'\033[34m'; C_CYAN=$'\033[36m'
else
  C_RESET=""; C_BOLD=""; C_DIM=""
  C_RED=""; C_GREEN=""; C_YELLOW=""; C_BLUE=""; C_CYAN=""
fi

sty_title() { printf '%s%s%s\n' "$C_BOLD$C_CYAN" "$*" "$C_RESET"; }
sty_ok()    { printf '%s✓%s %s\n' "$C_GREEN" "$C_RESET" "$*"; }
sty_warn()  { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*" >&2; }
sty_err()   { printf '%s✗%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
sty_dim()   { printf '%s%s%s\n' "$C_DIM" "$*" "$C_RESET"; }
sty_kv()    { printf '  %-18s %s\n' "$1" "$2"; }

mask() {
  local v="$1"
  if [[ -z "$v" ]]; then echo "(not set)"; return; fi
  local n=${#v}
  if (( n <= 6 )); then echo "****"; return; fi
  echo "${v:0:3}...${v:n-4:4}"
}

safe_name() {
  echo "$1" | tr -c '[:alnum:]._-' '_'
}

with_ui_prefix() {
  local v="$1"
  [[ -z "$v" || "$v" == ui_* ]] && echo "$v" || echo "ui_${v}"
}
