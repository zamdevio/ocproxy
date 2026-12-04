# Dependency checks and global install.
cmd_deps_check() {
  local missing=0
  sty_title "Dependencies"
  printf "%-14s %-10s %s\n" "DEPENDENCY" "STATUS" "DETAIL"
  if command -v node >/dev/null 2>&1; then
    local v major
    v="$(node -v 2>/dev/null || echo '?')"
    major="${v#v}"; major="${major%%.*}"
    if [[ "$major" =~ ^[0-9]+$ ]] && (( major >= 18 )); then
      printf "%-14s %-10s %s\n" node OK "$v"
    else
      printf "%-14s %-10s %s\n" node OLD "$v (need >=18)"; missing=1
    fi
  else
    printf "%-14s %-10s %s\n" node MISSING "install Node.js 18+"; missing=1
  fi
  if command -v python3 >/dev/null 2>&1; then
    printf "%-14s %-10s %s\n" python3 OK "$(python3 --version 2>&1)"
  else
    printf "%-14s %-10s %s\n" python3 MISSING "needed for config"; missing=1
  fi
  if command -v cloudflared >/dev/null 2>&1; then
    printf "%-14s %-10s %s\n" cloudflared OK "$(command -v cloudflared)"
  else
    printf "%-14s %-10s %s\n" cloudflared MISSING "run: ocproxy deps install"; missing=1
  fi
  echo ""
  echo "Config: $CONFIG"
  echo "Logs:   $LOG_DIR"
  if [[ "$missing" -eq 1 ]]; then
    echo "Some dependencies are missing. Run: ocproxy deps install"
    exit 1
  fi
}

cmd_deps_install() {
  command -v cloudflared >/dev/null 2>&1 && { echo "cloudflared already installed: $(command -v cloudflared)"; return 0; }
  if command -v npm >/dev/null 2>&1; then
    echo "Installing cloudflared globally with npm..."
    npm install -g cloudflared || echo "npm install failed."
  elif command -v pnpm >/dev/null 2>&1; then
    echo "Installing cloudflared globally with pnpm..."
    pnpm add -g cloudflared || echo "pnpm install failed."
  elif command -v brew >/dev/null 2>&1; then
    echo "npm/pnpm not found; installing with brew..."
    brew install cloudflared || echo "brew install failed."
  else
    cat <<'MANUAL'
npm, pnpm and brew are not available. Install cloudflared manually:

  Linux:  https://pkg.cloudflare.com/  (cloudflared package)
  macOS:  brew install cloudflared
  Binary: https://github.com/cloudflare/cloudflared/releases/latest

Then verify: cloudflared --version && ocproxy deps check
MANUAL
    return 1
  fi
  if command -v cloudflared >/dev/null 2>&1; then
    echo "cloudflared installed: $(command -v cloudflared)"
    cloudflared --version || true
  else
    echo "Install finished but cloudflared is not on PATH. Add its bin dir, e.g. $(npm config get prefix 2>/dev/null)/bin"
    return 1
  fi
}
