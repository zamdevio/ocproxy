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
