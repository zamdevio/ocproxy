#!/usr/bin/env bash
# Install the latest ocproxy release binary for this machine.
set -euo pipefail

REPO="zamdevio/ocproxy"
DEST="${OCPROXY_INSTALL_DIR:-${HOME:-}/.local/bin}"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
API="https://api.github.com/repos/${REPO}/releases/latest"
NPM_HINT="pnpm add -g @zamdevio/ocproxy"
UA="ocproxy-install"

die() {
  echo "$*" >&2
  exit 1
}

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "Missing required tool: $1. Install it, then run this installer again."
  fi
}

if [ -z "${HOME:-}" ] && [ -z "${OCPROXY_INSTALL_DIR:-}" ]; then
  die "HOME is not set. Set HOME or OCPROXY_INSTALL_DIR, then run this installer again."
fi

need uname
need mktemp
need curl
need tar
need awk
need sed
need grep
need mkdir
need cp
need mv
need rm
need chmod

hash_file() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | awk '{ print $1 }'
  elif command -v shasum >/dev/null 2>&1; then
    shasum -a 256 "$1" | awk '{ print $1 }'
  elif command -v openssl >/dev/null 2>&1; then
    openssl dgst -sha256 "$1" | awk '{ print $NF }'
  else
    die "Missing a SHA-256 tool. Install sha256sum, shasum, or openssl, then run this installer again."
  fi
}

if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1 && ! command -v openssl >/dev/null 2>&1; then
  die "Missing a SHA-256 tool. Install sha256sum, shasum, or openssl, then run this installer again."
fi

case "$OS" in
  linux) os="linux" ;;
  darwin) os="darwin" ;;
  mingw*|msys*|cygwin*)
    die "This installer is for Linux and macOS. On Windows, run: irm https://raw.githubusercontent.com/${REPO}/main/scripts/install.ps1 | iex"
    ;;
  *) die "Unsupported OS: $OS. Install the npm package instead: ${NPM_HINT}" ;;
esac

case "$ARCH" in
  x86_64|amd64) cpu="x64" ;;
  arm64|aarch64) cpu="arm64" ;;
  *) die "Unsupported architecture: $ARCH. Install the npm package instead: ${NPM_HINT}" ;;
esac

if [ "$os" = "linux" ] && { [ -f /etc/alpine-release ] || { command -v ldd >/dev/null 2>&1 && ldd --version 2>&1 | grep -qi musl; }; }; then
  echo "This release binary expects glibc. On musl systems, prefer: ${NPM_HINT}" >&2
fi

name="ocproxy-${os}-${cpu}"
archive="${name}.tar.gz"
base="https://github.com/${REPO}/releases/latest/download"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
trap 'echo "Install stopped unexpectedly. Run the installer again after checking the message above." >&2' ERR

echo "Checking install tools."
echo "Platform: ${os}/${cpu}"
echo "Destination: ${DEST}"

if command -v bun >/dev/null 2>&1; then
  echo "bun: found ($(bun --version 2>/dev/null || echo present)). The release binary does not need it."
else
  echo "bun: not found. The release binary does not need it."
fi
if command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared: found"
else
  echo "cloudflared: not found (optional, used for tunnels)"
fi
if command -v tailscale >/dev/null 2>&1; then
  echo "tailscale: found"
else
  echo "tailscale: not found (optional, used for tailnet access)"
fi

if [ -e "$DEST" ] && [ ! -d "$DEST" ]; then
  die "Install path ${DEST} exists and is not a directory. Set OCPROXY_INSTALL_DIR to a writable directory."
fi

parent="$DEST"
while [ ! -e "$parent" ]; do
  next="$(dirname "$parent")"
  if [ "$next" = "$parent" ]; then
    break
  fi
  parent="$next"
done
if [ ! -w "$parent" ]; then
  die "Cannot write to ${parent}. Set OCPROXY_INSTALL_DIR to a writable directory."
fi

fetch() {
  local url="$1"
  local out="$2"
  local label="$3"
  local missing="$4"
  local attempt=1
  local delay=1
  local code=""
  while true; do
    code="$(curl -sS -L -A "$UA" -H 'Accept: application/vnd.github+json' -o "$out" -w '%{http_code}' --connect-timeout 10 --max-time 120 "$url" 2>"$tmp/curl.err" || true)"
    if [ "$code" = "200" ]; then
      return 0
    fi
    if [ "$code" = "404" ]; then
      echo "$missing" >&2
      echo "Install the npm package instead: ${NPM_HINT}" >&2
      exit 1
    fi
    if [ "$attempt" -ge 4 ]; then
      if [ -z "$code" ] || [ "$code" = "000" ]; then
        echo "Could not reach GitHub while downloading ${label}." >&2
        if [ -s "$tmp/curl.err" ]; then
          tr '\n' ' ' < "$tmp/curl.err" >&2
          echo >&2
        fi
      elif [ "$code" = "403" ] || [ "$code" = "429" ]; then
        echo "GitHub refused the download of ${label} (HTTP ${code}). Wait a minute, then run this installer again." >&2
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

fetch "$API" "$tmp/latest.json" "the latest release" "GitHub has no published release yet (HTTP 404)."
if ! grep -q '"tag_name"' "$tmp/latest.json"; then
  die "GitHub returned an unexpected release response. Run this installer again later."
fi
latest="$(sed -n 's/.*"tag_name":[[:space:]]*"v\{0,1\}\([^"]*\)".*/\1/p' "$tmp/latest.json" | head -n 1)"
if [ -z "$latest" ]; then
  die "The latest GitHub release did not include a version tag."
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

fetch "$base/$archive" "$tmp/$archive" "$archive" "Release ${latest} does not include ${archive} yet (HTTP 404)."
fetch "$base/SHA256SUMS" "$tmp/SHA256SUMS" "SHA256SUMS" "Release ${latest} does not include SHA256SUMS yet (HTTP 404)."

if [ ! -s "$tmp/$archive" ]; then
  die "The downloaded archive ${archive} is empty. The download was left uninstalled."
fi

expected="$(awk -v name="$archive" '$2 == name { print $1; exit }' "$tmp/SHA256SUMS")"
actual="$(hash_file "$tmp/$archive")"
if [ -z "$expected" ]; then
  die "SHA256SUMS has no entry for ${archive}. The download was left uninstalled."
fi
if [ "$expected" != "$actual" ]; then
  die "Checksum mismatch for ${archive}. The download was left uninstalled."
fi

if ! tar -xzf "$tmp/$archive" -C "$tmp"; then
  die "Could not extract ${archive}."
fi
if [ ! -f "$tmp/$name" ] || [ ! -d "$tmp/web" ]; then
  die "The release archive is missing the binary or the dashboard assets."
fi
if [ ! -f "$tmp/web/index.html" ]; then
  die "The release archive is missing the dashboard page."
fi

mkdir -p "$DEST" || die "Could not create ${DEST}."
cp "$tmp/$name" "$DEST/ocproxy.new" || die "Could not write ${DEST}/ocproxy.new."
chmod 755 "$DEST/ocproxy.new"
if ! mv -f "$DEST/ocproxy.new" "$DEST/ocproxy"; then
  rm -f "$DEST/ocproxy.new"
  die "Could not replace ${DEST}/ocproxy. Stop the running service, then run this installer again."
fi

rm -rf "$DEST/web.new"
cp -R "$tmp/web" "$DEST/web.new" || die "Installed the binary, but could not write the dashboard assets."
rm -rf "$DEST/web"
mv "$DEST/web.new" "$DEST/web" || die "Installed the binary, but could not place the dashboard assets."

if ! installed="$("$DEST/ocproxy" version 2>"$tmp/version.err")"; then
  echo "The installed binary did not start." >&2
  if [ -s "$tmp/version.err" ]; then
    cat "$tmp/version.err" >&2
  fi
  die "The previous files were replaced. Install the npm package if this machine cannot run the release binary: ${NPM_HINT}"
fi

echo "installed $DEST/ocproxy (${latest})"
echo "dashboard assets: $DEST/web"
echo "version: ${installed}"

case ":${PATH:-}:" in
  *":${DEST}:"*) ;;
  *) echo "${DEST} is not on PATH. Add it with: export PATH=\"${DEST}:\$PATH\"" ;;
esac

echo "Next: ocproxy doctor check"
