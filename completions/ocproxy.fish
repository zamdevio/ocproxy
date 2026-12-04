# ocproxy fish completion — sourced from completions/ocproxy.fish by install.sh
complete -c ocproxy -f

# Top-level commands
for c in start stop restart status logs token upstream policy tunnel models ui deps doctor help
    complete -c ocproxy -n '__fish_use_subcommand' -a "$c"
end

# Token subcommands
for c in add list get remove rename set
    complete -c ocproxy -n '__fish_seen_subcommand_from token; and not __fish_seen_subcommand_from add list get remove rename set' -a "$c"
end
complete -c ocproxy -n '__fish_seen_subcommand_from token; and __fish_seen_subcommand_from get remove rename' -a '(ocproxy token list --names 2>/dev/null)'
complete -c ocproxy -n '__fish_seen_subcommand_from token; and __fish_seen_subcommand_from add set' -l upstream -r -a '(ocproxy upstream list --names 2>/dev/null)'
complete -c ocproxy -n '__fish_seen_subcommand_from token; and __fish_seen_subcommand_from add set' -l protocol -r -a 'openai anthropic google'

# Upstream subcommands
for c in list add set remove default
    complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and not __fish_seen_subcommand_from list add set remove default' -a "$c"
end
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from set remove default' -a '(ocproxy upstream list --names 2>/dev/null)'
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from add' -l type -r -a 'opencode-go opencode-console openai anthropic google openai-compatible'
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from add' -l base-url -r
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from add' -l api-key -r
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from add' -l session -r
complete -c ocproxy -n '__fish_seen_subcommand_from upstream; and __fish_seen_subcommand_from add' -l no-session

# Policy, tunnel, deps, ui
for c in client upstream
    complete -c ocproxy -n '__fish_seen_subcommand_from policy; and not __fish_seen_subcommand_from client upstream' -a "$c"
end
for c in list use create set clear status get login check dns route
    complete -c ocproxy -n '__fish_seen_subcommand_from tunnel; and not __fish_seen_subcommand_from list use create set clear status get login check route' -a "$c"
end
complete -c ocproxy -n '__fish_seen_subcommand_from tunnel' -l no-create -d 'Do not create the tunnel if missing'
complete -c ocproxy -n '__fish_seen_subcommand_from tunnel' -l no-save -d 'Do not save the tunnel name'
complete -c ocproxy -n '__fish_seen_subcommand_from tunnel' -l force -d 'Force verification/login'
for c in check install
    complete -c ocproxy -n '__fish_seen_subcommand_from deps; and not __fish_seen_subcommand_from check install' -a "$c"
end
for c in status stop token
    complete -c ocproxy -n '__fish_seen_subcommand_from ui; and not __fish_seen_subcommand_from status stop token' -a "$c"
end
for c in set get remove
    complete -c ocproxy -n '__fish_seen_subcommand_from ui; and __fish_seen_subcommand_from token; and not __fish_seen_subcommand_from set get remove' -a "$c"
end

# Shared options
for c in delete
    complete -c ocproxy -n '__fish_seen_subcommand_from logs; and not __fish_seen_subcommand_from delete' -a "$c"
end
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l run -r -d 'Run id'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l file -r -d 'Log file'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l client -r -a '(ocproxy token list --names 2>/dev/null)'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l upstream -r -a '(ocproxy upstream list --names 2>/dev/null)'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l all -d 'All files in run'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l truncate -d 'Empty instead of delete'
complete -c ocproxy -n '__fish_seen_subcommand_from logs; and __fish_seen_subcommand_from delete' -l yes -d 'Skip confirmation'

complete -c ocproxy -l log-level -r -a 'debug info warn error' -d 'Log level'
complete -c ocproxy -l port -r -d 'Specific port'
complete -c ocproxy -l no-cloudflared -d 'Skip tunnel'
complete -c ocproxy -l install-deps -d 'Install cloudflared if missing'
complete -c ocproxy -l tunnel -r -d 'Override tunnel name'
complete -c ocproxy -l client -r -a '(ocproxy token list --names 2>/dev/null)'
complete -c ocproxy -l upstream -r -a '(ocproxy upstream list --names 2>/dev/null)'
complete -c ocproxy -l follow -d 'Follow logs'
complete -c ocproxy -l json -d 'JSON output'
complete -c ocproxy -l cloudflared -d 'Cloudflared logs'
complete -c ocproxy -l refresh -d 'Refresh model cache'
complete -c ocproxy -l reveal -d 'Show full token'
complete -c ocproxy -l rpm -r -d 'Requests per minute'
complete -c ocproxy -l allow -r -d 'Allowed models'
complete -c ocproxy -l deny -r -d 'Denied models'
complete -c ocproxy -l max-body -r -d 'Max body bytes'
complete -c ocproxy -l concurrency -r -d 'Concurrency'
complete -c ocproxy -l hostname -r -d 'Tunnel hostname'
complete -c ocproxy -l help -d 'Show help'
