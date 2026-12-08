import type { CommandSpec } from './types';

function walk(spec: CommandSpec, trail: string[], out: Array<{ path: string[]; commands: string[] }>): void {
  out.push({ path: trail, commands: (spec.commands ?? []).filter((cmd) => !cmd.hidden).map((cmd) => cmd.name) });
  for (const child of spec.commands ?? []) if (!child.hidden) walk(child, [...trail, child.name], out);
}

export function generateCompletions(root: CommandSpec, shell: string): string {
  const entries: Array<{ path: string[]; commands: string[] }> = [];
  walk(root, [], entries);
  if (shell === 'bash') {
    return `# bash completion for ocproxy
_ocproxy() {
  local cur prev path
  cur="\${COMP_WORDS[COMP_CWORD]}"
  path="\${COMP_WORDS[*]:1:COMP_CWORD-1}"
  case "$path" in
${entries
  .filter((entry) => entry.commands.length > 0)
  .map((entry) => `    "${entry.path.join(' ')}") opts="${entry.commands.join(' ')}" ;;`)
  .join('\n')}
    *) opts="" ;;
  esac
  COMPREPLY=( $(compgen -W "$opts" -- "$cur") )
}
complete -F _ocproxy ocproxy
`;
  }
  if (shell === 'zsh') {
    return `#compdef ocproxy
_ocproxy() {
  local -a opts
  case "\${words[2,-2]}" in
${entries
  .filter((entry) => entry.commands.length > 0)
  .map((entry) => `    "${entry.path.join(' ')}") opts=(${entry.commands.join(' ')}) ;;`)
  .join('\n')}
  esac
  _describe 'command' opts
}
_ocproxy "$@"
`;
  }
  return `# fish completion for ocproxy
complete -c ocproxy -f
${entries
  .map((entry) =>
    entry.commands
      .map((cmd) => `complete -c ocproxy -n "__fish_seen_subcommand_from ${entry.path.join(' ')}" -a ${cmd}`)
      .join('\n'),
  )
  .filter(Boolean)
  .join('\n')}
`;
}
