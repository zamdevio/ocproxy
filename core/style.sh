# CLI style — colors only when output is a TTY and NO_COLOR is unset.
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
sty_warn()  { printf '%s!%s %s\n' "$C_YELLOW" "$C_RESET" "$*"; }
sty_err()   { printf '%s✗%s %s\n' "$C_RED" "$C_RESET" "$*" >&2; }
sty_dim()   { printf '%s%s%s\n' "$C_DIM" "$*" "$C_RESET"; }
sty_kv()    { printf '  %-18s %s\n' "$1" "$2"; }

sty_table() {
  # Usage: sty_table "HEAD1|HEAD2" "row1a|row1b" ...
  local header="$1"; shift
  printf '%s\n' "$header"
  local row
  for row in "$@"; do printf '%s\n' "$row"; done
}
