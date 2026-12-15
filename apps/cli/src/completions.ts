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
  if (shell === 'powershell') {
    const names = entries
      .filter((entry) => entry.commands.length > 0)
      .map((entry) => `    '${entry.path.join(' ')}' = @(${entry.commands.map((cmd) => `'${cmd}'`).join(', ')})`)
      .join('\n');
    return `# PowerShell completion for ocproxy
Register-ArgumentCompleter -Native -CommandName ocproxy -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $words = @($commandAst.CommandElements | ForEach-Object { $_.ToString() })
  $path = ''
  if ($words.Length -gt 2) { $path = ($words[1..($words.Length - 2)] -join ' ') }
  $table = @{
${names}
  }
  $opts = @()
  if ($table.ContainsKey($path)) { $opts = $table[$path] }
  $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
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

/** Escape text for roff: backslashes, dashes, and leading request characters. */
function roff(text: string): string {
  const escaped = text.replace(/\\/g, '\\\\').replace(/-/g, '\\-');
  return escaped.replace(/^([.'])/, '\\&$1');
}

/**
 * Generate a roff man page from the command tree, so the docs can never drift
 * from the registry. Nested commands become indented sections.
 */
export function generateManPage(root: CommandSpec, date = new Date().toISOString().slice(0, 10)): string {
  const lines: string[] = [
    `.TH OCPROXY 1 "${date}" "ocproxy" "User Commands"`,
    '.SH NAME',
    `ocproxy \\- ${roff(root.summary)}`,
    '.SH SYNOPSIS',
    '.B ocproxy',
    '[\\fIcommand\\fR] [options]',
    '.SH DESCRIPTION',
    roff(root.summary),
    '.',
    'Every command accepts \\fB\\-\\-json\\fR, \\fB\\-\\-verbose\\fR, \\fB\\-\\-quiet\\fR and \\fB\\-\\-help\\fR.',
  ];

  const render = (spec: CommandSpec, depth: number): void => {
    for (const child of (spec.commands ?? []).filter((cmd) => !cmd.hidden)) {
      lines.push('.TP', `.B ${roff(child.name)}`, roff(child.summary));
      if (child.options?.length) {
        lines.push('.RS');
        for (const option of child.options) {
          lines.push(
            '.TP',
            `.B ${roff(option.flags)}`,
            roff(option.summary + (option.default ? ` (default: ${option.default})` : '')),
          );
        }
        lines.push('.RE');
      }
      if (child.commands?.length && depth < 2) {
        lines.push('.RS');
        render(child, depth + 1);
        lines.push('.RE');
      }
    }
  };

  lines.push('.SH COMMANDS');
  render(root, 0);
  lines.push('.SH FILES', 'Configuration lives in the XDG config directory (\\fB~/.config/ocproxy\\fR by default).');
  lines.push('.SH SEE ALSO', 'ocproxy completions bash|zsh|fish', '');
  return lines.join('\n');
}
