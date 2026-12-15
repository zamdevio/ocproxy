import { style } from './style';
import type { CommandSpec, OptionSpec } from './types';

export interface ResolvedCommand {
  spec: CommandSpec;
  path: string[];
  rest: string[];
}

export function resolveCommand(root: CommandSpec, positional: string[]): ResolvedCommand | null {
  let spec = root;
  const path: string[] = [];
  let index = 0;
  while (index < positional.length) {
    const next = positional[index] as string;
    const child = spec.commands?.find((cmd) => cmd.name === next);
    if (!child) break;
    spec = child;
    path.push(next);
    index++;
  }
  return { spec, path, rest: positional.slice(index) };
}

export function supportsJson(path: string[], spec?: CommandSpec): boolean {
  if (spec?.json === false) return false;
  const head = path[0] ?? '';
  const leaf = path[path.length - 1] ?? '';
  if (head === 'help' || head === 'version' || head === 'upgrade') return false;
  if (head === 'completions' && ['bash', 'zsh', 'fish', 'powershell', 'man'].includes(leaf)) return false;
  return true;
}

const HELP_EXTRAS: Record<string, { examples: string[]; related: string[] }> = {
  '': {
    examples: ['ocproxy service start', 'ocproxy pair start --remote auto', 'ocproxy doctor check'],
    related: ['service', 'pair', 'doctor'],
  },
  service: {
    examples: ['ocproxy service start', 'ocproxy service start --port 7420', 'ocproxy service status'],
    related: ['pair', 'doctor', 'service logs'],
  },
  'service start': {
    examples: [
      'ocproxy service start',
      'ocproxy service start --port 7420 --host 127.0.0.1',
      'ocproxy service start --yes',
    ],
    related: ['service status', 'service stop', 'pair start'],
  },
  'service status': {
    examples: ['ocproxy service status', 'ocproxy service status --json'],
    related: ['service start', 'service logs', 'doctor check'],
  },
  token: {
    examples: ['ocproxy token add cursor', 'ocproxy token list', 'ocproxy token rotate cursor'],
    related: ['upstream', 'policy', 'usage'],
  },
  upstream: {
    examples: ['ocproxy upstream list', 'ocproxy upstream add', 'ocproxy upstream test'],
    related: ['token', 'models', 'policy'],
  },
  policy: {
    examples: ['ocproxy policy rule list', 'ocproxy policy client', 'ocproxy policy rule add --action deny'],
    related: ['token', 'upstream', 'usage'],
  },
  pair: {
    examples: ['ocproxy pair start --remote local', 'ocproxy pair start --tunnel', 'ocproxy pair rotate --serve'],
    related: ['service start', 'tunnel start', 'tailscale serve'],
  },
  'pair start': {
    examples: ['ocproxy pair start --remote local', 'ocproxy pair start --tunnel', 'ocproxy pair start --serve'],
    related: ['pair rotate', 'pair url', 'pair restart'],
  },
  'pair rotate': {
    examples: ['ocproxy pair rotate', 'ocproxy pair rotate --tunnel', 'ocproxy pair rotate --serve'],
    related: ['pair start', 'pair url', 'tunnel url'],
  },
  'pair restart': {
    examples: ['ocproxy pair restart --tunnel', 'ocproxy pair restart --serve'],
    related: ['pair rotate', 'pair start'],
  },
  'pair url': {
    examples: ['ocproxy pair url', 'ocproxy pair url --tunnel', 'ocproxy pair url --json'],
    related: ['pair rotate', 'tunnel url'],
  },
  tunnel: {
    examples: ['ocproxy tunnel start --quick', 'ocproxy tunnel url', 'ocproxy tunnel stop'],
    related: ['pair start', 'cloudflare check', 'service status'],
  },
  tailscale: {
    examples: ['ocproxy tailscale status', 'ocproxy tailscale serve', 'ocproxy tailscale ip'],
    related: ['pair start', 'service status'],
  },
  config: {
    examples: ['ocproxy config list', 'ocproxy config get port', 'ocproxy config set port 7420'],
    related: ['service start', 'doctor check'],
  },
  doctor: {
    examples: ['ocproxy doctor check', 'ocproxy doctor install'],
    related: ['service status', 'completions auto'],
  },
  completions: {
    examples: ['ocproxy completions auto', 'ocproxy completions zsh', 'ocproxy completions man'],
    related: ['doctor check', 'help'],
  },
  upgrade: {
    examples: ['ocproxy upgrade', 'ocproxy upgrade --apply'],
    related: ['version', 'service status'],
  },
  version: {
    examples: ['ocproxy version'],
    related: ['upgrade', 'doctor check'],
  },
};

const WORKFLOWS = [
  'First start          service start → token add → upstream list',
  'Pair a phone         service start → pair start --remote auto',
  'Broken install       doctor check → service status → service logs',
];

function globals(path: string[], spec: CommandSpec): OptionSpec[] {
  const options: OptionSpec[] = [];
  if (supportsJson(path, spec) && path.length > 0) {
    options.push({ flags: '-j, --json', summary: 'Machine-readable output' });
  } else if (path.length === 0) {
    options.push({ flags: '-j, --json', summary: 'Machine-readable output, on commands that support it' });
  }
  options.push(
    { flags: '-v, --verbose', summary: 'Extra detail on stderr' },
    { flags: '-q, --quiet', summary: 'Suppress success lines' },
    { flags: '-h, --help', summary: 'Show help' },
  );
  return options;
}

function colorEnabled(): boolean {
  return Boolean(process.stdout.isTTY) && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
}

function paint(text: string): string {
  if (!colorEnabled()) return text;
  const lines = text.split('\n');
  return lines
    .map((line) => {
      if (/^(Usage|Commands|Options|Examples|Related|Workflows):$/.test(line)) return style.bold(style.magenta(line));
      const row = /^(\s{2})(\S(?:.*?\S)?)(\s{2,})(.*)$/.exec(line);
      if (row) {
        const indent = row[1] ?? '  ';
        const term = row[2] ?? '';
        const gap = row[3] ?? '  ';
        const desc = row[4] ?? '';
        const colored = term.startsWith('-') ? style.cyan(term) : style.bold(style.cyan(term));
        return `${indent}${colored}${gap}${style.dim(desc)}`;
      }
      if (line.startsWith('ocproxy')) return `${style.bold(style.cyan(line))}`;
      return line;
    })
    .join('\n');
}

export function renderHelp(root: CommandSpec, target?: ResolvedCommand): string {
  const spec = target?.spec ?? root;
  const pathParts = target?.path ?? [];
  const path = pathParts.length ? ['ocproxy', ...pathParts].join(' ') : 'ocproxy';
  const lines: string[] = [];
  lines.push('Usage:');
  lines.push(`  ${path}${spec.commands?.length ? ' <command>' : ''} [options]`);
  lines.push('');
  lines.push(spec.summary);
  if (spec.usage) {
    lines.push('');
    lines.push(`  ${spec.usage}`);
  }
  const commands = (spec.commands ?? []).filter((cmd) => !cmd.hidden);
  if (commands.length) {
    lines.push('');
    lines.push('Commands:');
    const width = Math.max(...commands.map((cmd) => cmd.name.length));
    for (const cmd of commands) lines.push(`  ${cmd.name.padEnd(width)}  ${cmd.summary}`);
  }
  const options = [...(spec.options ?? []), ...globals(pathParts, spec)];
  lines.push('');
  lines.push('Options:');
  const optWidth = Math.max(...options.map((opt) => opt.flags.length));
  for (const opt of options) {
    lines.push(`  ${opt.flags.padEnd(optWidth)}  ${opt.summary}${opt.default ? ` (default: ${opt.default})` : ''}`);
  }
  const extras = HELP_EXTRAS[pathParts.join(' ')] ?? {
    examples:
      pathParts.length > 1
        ? [`${path}`, supportsJson(pathParts, spec) ? `${path} --json` : `${path} --help`]
        : [`${path}${commands[0] ? ` ${commands[0].name}` : ''}`],
    related: pathParts.length > 1 ? [pathParts.slice(0, -1).join(' ') || (pathParts[0] as string)] : ['help'],
  };
  if (spec.examples?.length || extras.examples.length) {
    lines.push('');
    lines.push('Examples:');
    for (const example of spec.examples ?? extras.examples) lines.push(`  ${example}`);
  }
  if (spec.related?.length || extras.related.length) {
    lines.push('');
    lines.push('Related:');
    lines.push(`  ${(spec.related ?? extras.related).join('  ·  ')}`);
  }
  if (pathParts.length === 0) {
    lines.push('');
    lines.push('Workflows:');
    for (const line of WORKFLOWS) lines.push(`  ${line}`);
  }
  return paint(lines.join('\n'));
}
