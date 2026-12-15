import type { CommandSpec } from './types';

interface CompleteNode {
  path: string[];
  commands: string[];
  flags: string[];
  values: string[];
  summaries: Record<string, string>;
}

function flagParts(flags: string): string[] {
  return flags
    .split(/[\s,]+/)
    .map((part) => part.replace(/[<\[].*$/, ''))
    .filter((part) => part.startsWith('-'));
}

function takesValue(flags: string): boolean {
  return /[<[]/.test(flags);
}

function supportsJson(spec: CommandSpec, path: string[]): boolean {
  if (spec.json === false) return false;
  const head = path[0] ?? '';
  const leaf = path[path.length - 1] ?? '';
  if (head === 'help' || head === 'version' || head === 'upgrade') return false;
  if (head === 'completions' && ['bash', 'zsh', 'fish', 'powershell', 'man'].includes(leaf)) return false;
  return true;
}

function globals(spec: CommandSpec, path: string[]): string[] {
  const flags = ['--verbose', '-v', '--quiet', '-q', '--help', '-h', '--config'];
  if (supportsJson(spec, path)) flags.unshift('--json', '-j');
  return flags;
}

function collect(spec: CommandSpec, trail: string[], out: CompleteNode[], valueFlags: Set<string>): void {
  const flags = [...(spec.options ?? []).flatMap((option) => flagParts(option.flags)), ...globals(spec, trail)];
  for (const option of spec.options ?? []) {
    if (takesValue(option.flags)) for (const flag of flagParts(option.flags)) valueFlags.add(flag);
  }
  valueFlags.add('--config');
  const children = (spec.commands ?? []).filter((cmd) => !cmd.hidden);
  out.push({
    path: trail,
    commands: children.map((cmd) => cmd.name),
    flags: [...new Set(flags)],
    values: (spec.options ?? [])
      .filter((option) => takesValue(option.flags))
      .flatMap((option) => flagParts(option.flags)),
    summaries: Object.fromEntries(children.map((cmd) => [cmd.name, cmd.summary])),
  });
  for (const child of spec.commands ?? []) if (!child.hidden) collect(child, [...trail, child.name], out, valueFlags);
}

const FLAG_VALUES: Record<string, string[]> = {
  '--remote': ['auto', 'tailscale', 'cloudflared', 'local'],
  '--scopes': ['proxy', 'gateway', 'proxy,gateway'],
  '--action': ['allow', 'deny', 'limit'],
  '--expires': ['never', '30d', '12h', '30m'],
};

function bashCases(nodes: CompleteNode[]): string {
  return nodes
    .map((node) => {
      const key = node.path.join(' ');
      return `    "${key}") cmds="${node.commands.join(' ')}"; flags="${node.flags.join(' ')}" ;;`;
    })
    .join('\n');
}

export function generateCompletions(root: CommandSpec, shell: string): string {
  const nodes: CompleteNode[] = [];
  const valueFlags = new Set<string>();
  collect(root, [], nodes, valueFlags);
  const valueList = [...valueFlags].join('|');
  const valueCases = Object.entries(FLAG_VALUES)
    .map(([flag, values]) => `${flag}) ${values.join(' ')}`)
    .join('\n');

  if (shell === 'bash') {
    return `# bash completion for ocproxy
_ocproxy() {
  local cur prev word path cmds flags i skip=0
  local words=()
  cur="\${COMP_WORDS[COMP_CWORD]}"
  prev="\${COMP_WORDS[COMP_CWORD-1]}"
  case "$prev" in
    --remote) COMPREPLY=( $(compgen -W "auto tailscale cloudflared local" -- "$cur") ); return ;;
    --scopes) COMPREPLY=( $(compgen -W "proxy gateway proxy,gateway" -- "$cur") ); return ;;
    --action) COMPREPLY=( $(compgen -W "allow deny limit" -- "$cur") ); return ;;
    --expires) COMPREPLY=( $(compgen -W "never 30d 12h 30m" -- "$cur") ); return ;;
  esac
  for ((i=1; i<COMP_CWORD; i++)); do
    word="\${COMP_WORDS[i]}"
    if [ "$skip" = 1 ]; then skip=0; continue; fi
    case "$word" in
      ${valueList || '--config'}) skip=1; continue ;;
      --*=*) continue ;;
      -*) continue ;;
    esac
    words+=("$word")
  done
  path="\${words[*]}"
  case "$path" in
${bashCases(nodes)}
    *) cmds=""; flags="--help -h" ;;
  esac
  if [[ "$cur" == -* ]]; then
    COMPREPLY=( $(compgen -W "$flags" -- "$cur") )
  else
    COMPREPLY=( $(compgen -W "$cmds" -- "$cur") )
  fi
}
complete -F _ocproxy ocproxy
`;
  }

  if (shell === 'zsh') {
    const cases = nodes
      .map(
        (node) => `    "${node.path.join(' ')}") cmds=(${node.commands.join(' ')}); flags=(${node.flags.join(' ')}) ;;`,
      )
      .join('\n');
    return `#compdef ocproxy
_ocproxy() {
  local -a cmds flags words
  local word path prev
  prev="\${words[CURRENT-1]}"
  case "$prev" in
    --remote) _describe 'value' '(auto tailscale cloudflared local)'; return ;;
    --scopes) _describe 'value' '(proxy gateway proxy,gateway)'; return ;;
    --action) _describe 'value' '(allow deny limit)'; return ;;
    --expires) _describe 'value' '(never 30d 12h 30m)'; return ;;
  esac
  local skip=0
  local -i i
  for ((i=2; i<CURRENT; i++)); do
    word="\${words[i]}"
    if [ "$skip" = 1 ]; then skip=0; continue; fi
    case "$word" in
      ${valueList || '--config'}) skip=1; continue ;;
      --*=*) continue ;;
      -*) continue ;;
    esac
    words+=("$word")
  done
  path="\${words[*]}"
  case "$path" in
${cases}
    *) cmds=(); flags=(--help -h) ;;
  esac
  if [[ "\${words[CURRENT]}" == -* ]]; then
    _describe 'flag' flags
  else
    _describe 'command' cmds
  fi
}
_ocproxy "$@"
`;
  }

  if (shell === 'powershell') {
    const commandTable = nodes
      .map((node) => `    '${node.path.join(' ')}' = @(${node.commands.map((cmd) => `'${cmd}'`).join(', ')})`)
      .join('\n');
    const flagTable = nodes
      .map((node) => `    '${node.path.join(' ')}' = @(${node.flags.map((flag) => `'${flag}'`).join(', ')})`)
      .join('\n');
    const valueFlagList = [...valueFlags].map((flag) => `'${flag}'`).join(', ');
    return `# PowerShell completion for ocproxy
Register-ArgumentCompleter -Native -CommandName ocproxy -ScriptBlock {
  param($wordToComplete, $commandAst, $cursorPosition)
  $words = @($commandAst.CommandElements | ForEach-Object { $_.ToString() })
  $prev = if ($words.Length -ge 2) { $words[$words.Length - 2] } else { '' }
  if ($wordToComplete -eq '' -and $words.Length -ge 1) { $prev = $words[$words.Length - 1] }
  $values = @{
    '--remote' = @('auto', 'tailscale', 'cloudflared', 'local')
    '--scopes' = @('proxy', 'gateway', 'proxy,gateway')
    '--action' = @('allow', 'deny', 'limit')
    '--expires' = @('never', '30d', '12h', '30m')
  }
  if ($values.ContainsKey($prev) -and $wordToComplete -notlike '-*') {
    $values[$prev] | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
      [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
    }
    return
  }
  $valueFlags = @(${valueFlagList})
  $pathWords = @()
  $skip = $false
  $limit = $words.Length
  if ($wordToComplete -ne '' -or $limit -gt 0) { $limit = [Math]::Max(0, $words.Length - 1) }
  for ($i = 1; $i -lt $limit; $i++) {
    $word = [string]$words[$i]
    if ($skip) { $skip = $false; continue }
    if ($valueFlags -contains $word) { $skip = $true; continue }
    if ($word.StartsWith('-')) { continue }
    $pathWords += $word
  }
  $path = ($pathWords -join ' ')
  $commands = @{
${commandTable}
  }
  $flags = @{
${flagTable}
  }
  $opts = @()
  if ([string]$wordToComplete -like '-*') {
    if ($flags.ContainsKey($path)) { $opts = $flags[$path] }
  } elseif ($commands.ContainsKey($path)) {
    $opts = $commands[$path]
  }
  $opts | Where-Object { $_ -like "$wordToComplete*" } | ForEach-Object {
    [System.Management.Automation.CompletionResult]::new($_, $_, 'ParameterValue', $_)
  }
}
`;
  }

  const fishQuote = (value: string) => `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  const fishText = (value: string) => value.replace(/[\t\r\n]/g, ' ').replace(/'/g, '');
  const lines = [
    '# fish completion for ocproxy',
    'complete -c ocproxy -f',
    'function __ocproxy_complete',
    '  set -l tokens (commandline -opc)',
    '  set -e tokens[1]',
    '  set -l current (commandline -ct)',
    '  set -l prev ""',
    '  if test (count $tokens) -gt 0',
    '    set prev $tokens[-1]',
    '  end',
    '  switch $prev',
    '    case --remote',
    '      printf "%s\\n" auto tailscale cloudflared local',
    '      return',
    '    case --scopes',
    '      printf "%s\\n" proxy gateway proxy,gateway',
    '      return',
    '    case --action',
    '      printf "%s\\n" allow deny limit',
    '      return',
    '    case --expires',
    '      printf "%s\\n" never 30d 12h 30m',
    '      return',
    '  end',
    `  set -l value_flags ${[...valueFlags].join(' ')}`,
    '  set -l path',
    '  set -l skip 0',
    '  for word in $tokens',
    '    if test $skip -eq 1',
    '      set skip 0',
    '      continue',
    '    end',
    '    if contains -- $word $value_flags',
    '      set skip 1',
    '      continue',
    '    end',
    "    if string match -q -- '-*' $word",
    '      continue',
    '    end',
    '    set -a path $word',
    '  end',
    '  set -l key (string join " " -- $path)',
    '  if string match -q -- "-*" $current',
    '    switch $key',
  ];
  for (const node of nodes) {
    lines.push(`      case ${fishQuote(node.path.join(' '))}`);
    for (const flag of node.flags) lines.push(`        printf "%s\\n" ${fishQuote(flag)}`);
  }
  lines.push('    end', '    return', '  end', '  switch $key');
  for (const node of nodes) {
    lines.push(`    case ${fishQuote(node.path.join(' '))}`);
    for (const cmd of node.commands) {
      lines.push(`      printf "%s\\t%s\\n" ${fishQuote(cmd)} ${fishQuote(fishText(node.summaries[cmd] ?? cmd))}`);
    }
  }
  lines.push(
    '  end',
    'end',
    '',
    'function __ocproxy_accept_completion',
    '  set -l line (commandline)',
    '  set -l cursor (commandline -C)',
    '  if not string match -q "ocproxy*" -- $line; or test $cursor -ne (string length -- $line)',
    '    commandline -f forward-char',
    '    return',
    '  end',
    '  set -l matches (complete -C -- $line)',
    '  if test (count $matches) -eq 0',
    '    commandline -f forward-char',
    '    return',
    '  end',
    '  set -l names',
    '  for match in $matches',
    '    set -a names (string split -f1 \\t -- $match)',
    '  end',
    '  set -l token (commandline -t)',
    '  if test (count $names) -eq 1',
    '    commandline -t -- $names[1]',
    '    commandline -f end-of-line',
    '    return',
    '  end',
    '  set -l prefix $names[1]',
    '  for name in $names',
    '    while test (string length -- $prefix) -gt 0; and not string match -q -- "$prefix*" $name',
    '      set prefix (string sub -e -1 -- $prefix)',
    '    end',
    '  end',
    '  if test (string length -- $prefix) -gt (string length -- $token)',
    '    commandline -t -- $prefix',
    '    commandline -f end-of-line',
    '    return',
    '  end',
    '  commandline -f forward-char',
    'end',
    '',
    "complete -c ocproxy -f -a '(__ocproxy_complete)'",
    'bind \\e\\[C __ocproxy_accept_completion',
    'bind \\eOC __ocproxy_accept_completion',
    '',
  );
  void valueCases;
  return `${lines.join('\n')}\n`;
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
    'Commands accept \\fB\\-\\-verbose\\fR, \\fB\\-\\-quiet\\fR and \\fB\\-\\-help\\fR. \\fB\\-\\-json\\fR is available on commands that print structured results.',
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
