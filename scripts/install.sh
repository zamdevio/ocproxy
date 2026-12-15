#!/usr/bin/env bash
# Install the latest ocproxy release binary for this machine.
set -euo pipefail

REPO="zamdevio/ocproxy"
OS="$(uname -s | tr '[:upper:]' '[:lower:]')"
ARCH="$(uname -m)"
API="https://api.github.com/repos/${REPO}/releases/latest"
NPM_HINT="pnpm add -g @zamdevio/ocproxy"
UA="ocproxy-install"
YES=0
BIN_DIR="${OCPROXY_BIN_DIR:-${OCPROXY_INSTALL_DIR:-}}"
WEB_DIR="${OCPROXY_WEB_DIR:-}"
BIN_SET=0
WEB_SET=0
if [ -n "$BIN_DIR" ]; then BIN_SET=1; fi
if [ -n "$WEB_DIR" ]; then WEB_SET=1; fi

usage() {
  cat <<EOF
Install the latest ocproxy release binary.

Options:
  --bin-dir DIR   Directory for the ocproxy binary (default: ~/.local/bin)
  --web-dir DIR   Directory for the dashboard files
  --yes, -y       Use the defaults and skip the prompts
  --help, -h      Show this help

Environment:
  OCPROXY_BIN_DIR, OCPROXY_INSTALL_DIR   Same as --bin-dir
  OCPROXY_WEB_DIR                       Same as --web-dir

When the installer can open a terminal, it asks where to put the binary and
the dashboard files. Piped installs use the defaults unless --yes is passed
or a directory is set.
EOF
}

while [ $# -gt 0 ]; do
  case "$1" in
    --bin-dir)
      [ $# -ge 2 ] || { echo "--bin-dir needs a directory" >&2; exit 1; }
      BIN_DIR="$2"
      BIN_SET=1
      shift 2
      ;;
    --bin-dir=*)
      BIN_DIR="${1#*=}"
      BIN_SET=1
      shift
      ;;
    --web-dir)
      [ $# -ge 2 ] || { echo "--web-dir needs a directory" >&2; exit 1; }
      WEB_DIR="$2"
      WEB_SET=1
      shift 2
      ;;
    --web-dir=*)
      WEB_DIR="${1#*=}"
      WEB_SET=1
      shift
      ;;
    --yes|-y)
      YES=1
      shift
      ;;
    --help|-h)
      usage
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      usage >&2
      exit 1
      ;;
  esac
done

die() {
  echo "$*" >&2
  exit 1
}

need() {
  if ! command -v "$1" >/dev/null 2>&1; then
    die "Missing required tool: $1. Install it, then run this installer again."
  fi
}

if [ -z "${HOME:-}" ] && [ -z "$BIN_DIR" ]; then
  die "HOME is not set. Set HOME or --bin-dir, then run this installer again."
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
need dirname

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

default_web_dir() {
  if [ -n "${OCPROXY_DATA_DIR:-}" ]; then
    printf '%s/web' "$OCPROXY_DATA_DIR"
    return
  fi
  if [ -n "${OCPROXY_HOME:-}" ]; then
    printf '%s/data/web' "$OCPROXY_HOME"
    return
  fi
  if [ "$os" = "darwin" ]; then
    printf '%s/Library/Application Support/ocproxy/web' "$HOME"
    return
  fi
  printf '%s/ocproxy/web' "${XDG_DATA_HOME:-$HOME/.local/share}"
}

ask_dir() {
  local prompt="$1"
  local fallback="$2"
  local answer=""
  if [ "$YES" = "1" ] || [ ! -r /dev/tty ] || [ ! -w /dev/tty ]; then
    printf '%s' "$fallback"
    return
  fi
  printf '%s [%s]: ' "$prompt" "$fallback" > /dev/tty
  IFS= read -r answer < /dev/tty || answer=""
  if [ -z "$answer" ]; then
    printf '%s' "$fallback"
  else
    printf '%s' "$answer"
  fi
}

DEFAULT_BIN="${HOME:-}/.local/bin"
DEFAULT_WEB="$(default_web_dir)"

echo "ocproxy release installer"
echo "Platform: ${os}/${cpu}"

if [ "$BIN_SET" = "0" ]; then
  BIN_DIR="$(ask_dir "CLI directory" "$DEFAULT_BIN")"
fi
if [ "$WEB_SET" = "0" ]; then
  WEB_DIR="$(ask_dir "Dashboard directory" "$DEFAULT_WEB")"
fi

DEST="$BIN_DIR"
WEB="$WEB_DIR"

echo "CLI directory: ${DEST}"
echo "Dashboard directory: ${WEB}"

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

writable_parent() {
  local target="$1"
  local parent="$target"
  while [ ! -e "$parent" ]; do
    local next
    next="$(dirname "$parent")"
    if [ "$next" = "$parent" ]; then
      break
    fi
    parent="$next"
  done
  if [ -e "$target" ] && [ ! -d "$target" ] && [ "$target" != "$DEST" ]; then
    die "Dashboard path ${target} exists and is not a directory."
  fi
  if [ ! -w "$parent" ]; then
    die "Cannot write to ${parent}. Choose a writable directory."
  fi
}

if [ -e "$DEST" ] && [ ! -d "$DEST" ]; then
  die "Install path ${DEST} exists and is not a directory. Choose a writable directory."
fi
writable_parent "$DEST"
writable_parent "$WEB"

name="ocproxy-${os}-${cpu}"
archive="${name}.tar.gz"
base="https://github.com/${REPO}/releases/latest/download"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
trap 'echo "Install stopped unexpectedly. Run the installer again after checking the message above." >&2' ERR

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
  local bin="$1"
  if [ ! -x "$bin" ]; then
    return 0
  fi
  "$bin" version 2>/dev/null | awk '{ print $2 }' || true
}

seen_install() {
  local candidate="$1"
  local item
  for item in "${FOUND_INSTALLS[@]+"${FOUND_INSTALLS[@]}"}"; do
    if [ "$item" = "$candidate" ]; then
      return 0
    fi
  done
  return 1
}

remember_install() {
  local candidate="$1"
  [ -n "$candidate" ] || return 0
  [ -e "$candidate" ] || return 0
  local resolved="$candidate"
  if command -v readlink >/dev/null 2>&1; then
    resolved="$(readlink -f "$candidate" 2>/dev/null || printf '%s' "$candidate")"
  fi
  if seen_install "$resolved"; then
    return 0
  fi
  FOUND_INSTALLS+=("$resolved")
}

find_installs() {
  FOUND_INSTALLS=()
  remember_install "$DEST/ocproxy"
  remember_install "${HOME:-}/.local/bin/ocproxy"
  remember_install "${HOME:-}/.local/share/pnpm/ocproxy"
  remember_install "${HOME:-}/.bun/bin/ocproxy"
  if command -v npm >/dev/null 2>&1; then
    local prefix
    prefix="$(npm prefix -g 2>/dev/null || true)"
    if [ -n "$prefix" ]; then
      remember_install "$prefix/bin/ocproxy"
    fi
  fi
  local dir
  local IFS=:
  for dir in ${PATH:-}; do
    [ -n "$dir" ] || continue
    remember_install "$dir/ocproxy"
  done
  unset IFS
}

report_installs() {
  find_installs
  if [ "${#FOUND_INSTALLS[@]}" -eq 0 ]; then
    echo "No existing ocproxy install was found."
    return 0
  fi
  echo "Existing ocproxy installs:"
  local bin
  local ver
  for bin in "${FOUND_INSTALLS[@]}"; do
    ver="$(installed_version "$bin")"
    if [ -n "$ver" ]; then
      echo "  ${bin} (${ver})"
    else
      echo "  ${bin}"
    fi
  done
  echo "This installer can reinstall ocproxy into ${DEST}."
}

confirm_reinstall() {
  if [ "${#FOUND_INSTALLS[@]}" -eq 0 ]; then
    return 0
  fi
  if [ "$YES" = "1" ] || [ ! -r /dev/tty ] || [ ! -w /dev/tty ]; then
    echo "Reinstalling into ${DEST}."
    return 0
  fi
  local answer=""
  printf 'Reinstall ocproxy into %s? [Y/n]: ' "$DEST" > /dev/tty
  IFS= read -r answer < /dev/tty || answer=""
  case "$answer" in
    n|N|no|No|NO)
      echo "Install left unchanged."
      exit 0
      ;;
  esac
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

report_installs
confirm_reinstall

current="$(installed_version "$DEST/ocproxy")"
if [ -n "$current" ] && [ "$current" = "$latest" ]; then
  echo "ocproxy ${current} is installed at $DEST/ocproxy. Reinstalling ${latest}."
elif [ -n "$current" ] && newer_than "$current" "$latest"; then
  echo "ocproxy ${current} is installed at $DEST/ocproxy, which is newer than release ${latest}. Reinstalling ${latest}."
elif [ -n "$current" ]; then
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

mkdir -p "$(dirname "$WEB")" || die "Could not create the dashboard directory."
rm -rf "${WEB}.new"
cp -R "$tmp/web" "${WEB}.new" || die "Installed the binary, but could not write the dashboard files."
rm -rf "$WEB"
mv "${WEB}.new" "$WEB" || die "Installed the binary, but could not place the dashboard files."
printf '%s\n' "$WEB" > "$DEST/ocproxy.webdir"

if [ -d "$DEST/web" ] && [ "$DEST/web" != "$WEB" ] && [ -f "$DEST/web/index.html" ]; then
  rm -rf "$DEST/web"
  echo "Removed the previous dashboard files from ${DEST}/web."
fi

if ! installed="$("$DEST/ocproxy" version 2>"$tmp/version.err")"; then
  echo "The installed binary did not start." >&2
  if [ -s "$tmp/version.err" ]; then
    cat "$tmp/version.err" >&2
  fi
  die "The previous files were replaced. Install the npm package if this machine cannot run the release binary: ${NPM_HINT}"
fi

echo "Installed ${installed}"
echo "  cli        ${DEST}/ocproxy"
echo "  dashboard  ${WEB}"

case ":${PATH:-}:" in
  *":${DEST}:"*) ;;
  *) echo "${DEST} is not on PATH. Add it with: export PATH=\"${DEST}:\$PATH\"" ;;
esac

if command -v ocproxy >/dev/null 2>&1; then
  current_cmd="$(command -v ocproxy)"
  if [ "$current_cmd" != "$DEST/ocproxy" ]; then
    echo "This shell currently runs ${current_cmd}."
    echo "Use ${DEST}/ocproxy, or put ${DEST} first on PATH."
  fi
fi

echo "Next: ocproxy doctor check"
