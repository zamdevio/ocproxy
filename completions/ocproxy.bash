_ocproxy() {
  local cur prev cmd i
  COMPREPLY=()
  cur="${COMP_WORDS[COMP_CWORD]}"
  prev="${COMP_WORDS[COMP_CWORD-1]}"
  cmd=""
  for ((i = 1; i < COMP_CWORD; i++)); do
    case "${COMP_WORDS[i]}" in
      --*) ;;
      *) cmd="${COMP_WORDS[i]}"; break ;;
    esac
  done

  local commands="start stop restart status logs token upstream policy tunnel models ui deps doctor help"
  local options="--log-level --port --no-cloudflared --install-deps --tunnel --client --upstream --follow --json --cloudflared --refresh --reveal --rpm --allow --deny --max-body --concurrency --hostname --help"
  local clients upstreams
  clients="$(ocproxy token list --names 2>/dev/null)"
  upstreams="$(ocproxy upstream list --names 2>/dev/null)"

  case "$cmd" in
    token)
      case "$prev" in
        get|remove|rename|rm) COMPREPLY=( $(compgen -W "$clients" -- "$cur") ); return 0 ;;
        add|set) COMPREPLY=( $(compgen -W "$clients --upstream --protocol" -- "$cur") ); return 0 ;;
      esac
      COMPREPLY=( $(compgen -W "add list get remove rename set" -- "$cur") ); return 0 ;;
    upstream)
      case "$prev" in
        set|remove|rm|default) COMPREPLY=( $(compgen -W "$upstreams" -- "$cur") ); return 0 ;;
        add) COMPREPLY=( $(compgen -W "--type --base-url --api-key --session --no-session" -- "$cur") ); return 0 ;;
      esac
      COMPREPLY=( $(compgen -W "list add set remove default" -- "$cur") ); return 0 ;;
    policy)
      [[ "$prev" == "client" ]] && { COMPREPLY=( $(compgen -W "$clients" -- "$cur") ); return 0; }
      [[ "$prev" == "upstream" ]] && { COMPREPLY=( $(compgen -W "$upstreams" -- "$cur") ); return 0; }
      COMPREPLY=( $(compgen -W "client upstream" -- "$cur") ); return 0 ;;
    tunnel)
      COMPREPLY=( $(compgen -W "list use create set clear status get login check dns route --hostname --no-create --no-save --force" -- "$cur") ); return 0 ;;
    logs)
      if [[ "${COMP_WORDS[2]:-}" == "delete" ]]; then
        COMPREPLY=( $(compgen -W "--run --file --client --upstream --all --truncate --yes" -- "$cur") ); return 0
      fi
      COMPREPLY=( $(compgen -W "delete $options $clients $upstreams" -- "$cur") ); return 0 ;;
    models)
      COMPREPLY=( $(compgen -W "$upstreams $options" -- "$cur") ); return 0 ;;
    deps)
      COMPREPLY=( $(compgen -W "check install" -- "$cur") ); return 0 ;;
    ui)
      COMPREPLY=( $(compgen -W "status stop token --port" -- "$cur") ); return 0 ;;
  esac

  case "$prev" in
    --log-level) COMPREPLY=( $(compgen -W "debug info warn error" -- "$cur") ); return 0 ;;
    --client) COMPREPLY=( $(compgen -W "$clients" -- "$cur") ); return 0 ;;
    --upstream) COMPREPLY=( $(compgen -W "$upstreams" -- "$cur") ); return 0 ;;
  esac

  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "$options" -- "$cur") )
  else
    COMPREPLY=( $(compgen -W "$commands" -- "$cur") )
  fi
}
complete -F _ocproxy ocproxy
