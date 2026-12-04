# Relocation + installer

**Status:** shipped

## Goal
Move the repo to `~/Tools/ocproxy/`, add `install.sh` with shell completions,
and keep `ocproxy` reachable on PATH.

## Scope
- Move repo including `.git`
- Thin `ocproxy.sh` entry with symlink resolution
- `install.sh` with bash/zsh/fish completions and `--uninstall`
- Rewire `~/.local/bin/ocproxy`

## Acceptance
- `ocproxy --help` works from any directory
- `ocproxy deps check` passes
- Fish completion installed on this machine
