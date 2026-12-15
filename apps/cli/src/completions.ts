import type { CommandSpec } from './types';

interface CompleteNode {
  path: string[];
  commands: string[];
  flags: string[];
  values: string[];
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
  out.push({
    path: trail,
    commands: (spec.commands ?? []).filter((cmd) => !cmd.hidden).map((cmd) => cmd.name),
    flags: [...new Set(flags)],
    values: (spec.options ?? [])
      .filter((option) => takesValue(option.flags))
      .flatMap((option) => flagParts(option.flags)),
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

  const lines = ['# fish completion for ocproxy', 'complete -c ocproxy -f'];
  for (const node of nodes) {
    const condition =
      node.path.length === 0
        ? 'not __fish_seen_subcommand_from service token upstream policy models context usage config tailscale cloudflare tunnel nodes gateway egress pair inspector capture selftest doctor completions upgrade version help'
        : node.path.map((part) => `__fish_seen_subcommand_from ${part}`).join('; and ');
    for (const cmd of node.commands) {
      lines.push(`complete -c ocproxy -n "${condition}" -a ${cmd}`);
    }
    for (const flag of node.flags) {
      const long = flag.startsWith('--') ? `-l ${flag.slice(2)}` : flag.startsWith('-') ? `-s ${flag.slice(1)}` : '';
      if (!long) continue;
      const value = node.values.includes(flag) || flag === '--config' ? ' -r' : '';
      lines.push(`complete -c ocproxy -n "${condition}" ${long}${value}`);
    }
  }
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
