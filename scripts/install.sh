#!/usr/bin/env bash
# Install the latest ocproxy release binary for this machine.
set -euo pipefail

REPO="zamdevio/ocproxy"
DEST="${OCPROXY_INSTALL_DIR:-$HOME/.local/bin}"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
API="https://api.github.com/repos/${REPO}/releases/latest"
NPM_HINT="pnpm add -g @zamdevio/ocproxy"

case "$OS" in
  linux) os="linux" ;;
  darwin) os="darwin" ;;
  *) echo "unsupported OS: $OS" >&2; exit 1 ;;
esac

case "$ARCH" in
  x86_64|amd64) cpu="x64" ;;
  arm64|aarch64) cpu="arm64" ;;
  *) echo "unsupported architecture: $ARCH" >&2; exit 1 ;;
esac

name="ocproxy-${os}-${cpu}"
archive="${name}.tar.gz"
base="https://github.com/${REPO}/releases/latest/download"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fetch() {
  local url="$1"
  local out="$2"
  local label="$3"
  local attempt=1
  local delay=1
  local code=""
  local err=""
  while true; do
    err="$(curl -sS -L -o "$out" -w '%{http_code}' --connect-timeout 10 --max-time 90 "$url" 2>"$tmp/curl.err" || true)"
    code="$err"
    if [ "$code" = "200" ]; then
      return 0
    fi
    if [ "$code" = "404" ]; then
      echo "GitHub has no published release for ${label} yet (HTTP 404)." >&2
      echo "Install the npm package instead: ${NPM_HINT}" >&2
      exit 1
    fi
    if [ "$attempt" -ge 4 ]; then
      if [ -z "$code" ] || [ "$code" = "000" ]; then
        echo "Could not reach GitHub while downloading ${label}." >&2
        if [ -s "$tmp/curl.err" ]; then
          echo "$(tr '\n' ' ' < "$tmp/curl.err")" >&2
        fi
      else
        echo "Could not download ${label} (HTTP ${code})." >&2
      fi
      echo "Check the network, then run this installer again." >&2
      exit 1
    fi
    echo "Download of ${label} failed (HTTP ${code:-network error}); retrying in ${delay}s." >&2
    sleep "$delay"
    attempt=$((attempt + 1))
    delay=$((delay * 2))
  done
}

installed_version() {
  local bin="$DEST/ocproxy"
  if [ ! -x "$bin" ]; then
    return 0
  fi
  "$bin" version 2>/dev/null | awk '{ print $2 }' || true
}

newer_than() {
  local left="$1"
  local right="$2"
  local IFS=.
  local -a a b
  read -r -a a <<< "$left"
  read -r -a b <<< "$right"
  local i
  for i in 0 1 2; do
    local x="${a[$i]:-0}"
    local y="${b[$i]:-0}"
    x="${x%%[!0-9]*}"
    y="${y%%[!0-9]*}"
    if [ "${x:-0}" -gt "${y:-0}" ]; then
      return 0
    fi
    if [ "${x:-0}" -lt "${y:-0}" ]; then
      return 1
    fi
  done
  return 1
}

fetch "$API" "$tmp/latest.json" "the latest release"
latest="$(sed -n 's/.*"tag_name":[[:space:]]*"v\{0,1\}\([^"]*\)".*/\1/p' "$tmp/latest.json" | head -n 1)"
if [ -z "$latest" ]; then
  echo "The latest GitHub release did not include a version tag." >&2
  exit 1
fi

current="$(installed_version)"
if [ -n "$current" ] && [ "$current" = "$latest" ]; then
  echo "ocproxy ${current} is already installed at $DEST/ocproxy."
  exit 0
fi
if [ -n "$current" ] && newer_than "$current" "$latest"; then
  echo "ocproxy ${current} is installed at $DEST/ocproxy, which is newer than release ${latest}."
  exit 0
fi
if [ -n "$current" ]; then
  echo "Updating ocproxy ${current} to ${latest}."
else
  echo "Installing ocproxy ${latest}."
fi

fetch "$base/$archive" "$tmp/$archive" "$archive"
fetch "$base/SHA256SUMS" "$tmp/SHA256SUMS" "SHA256SUMS"

expected="$(awk -v name="$archive" '$2 == name { print $1 }' "$tmp/SHA256SUMS")"
if command -v sha256sum >/dev/null 2>&1; then
  actual="$(sha256sum "$tmp/$archive" | awk '{ print $1 }')"
else
  actual="$(shasum -a 256 "$tmp/$archive" | awk '{ print $1 }')"
fi
if [ -z "$expected" ] || [ "$expected" != "$actual" ]; then
  echo "Checksum mismatch for $archive. The download was left uninstalled." >&2
  exit 1
fi

if ! tar -xzf "$tmp/$archive" -C "$tmp"; then
  echo "Could not extract $archive." >&2
  exit 1
fi
if [ ! -f "$tmp/$name" ] || [ ! -d "$tmp/web" ]; then
  echo "The release archive is missing the binary or the dashboard assets." >&2
  exit 1
fi

mkdir -p "$DEST"
install -m 755 "$tmp/$name" "$DEST/ocproxy"
rm -rf "$DEST/web"
cp -R "$tmp/web" "$DEST/web"
echo "installed $DEST/ocproxy (${latest})"
echo "dashboard assets: $DEST/web"
