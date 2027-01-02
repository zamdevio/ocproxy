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
    related: ['provider', 'policy', 'usage'],
  },
  provider: {
    examples: ['ocproxy provider list', 'ocproxy provider add', 'ocproxy provider test'],
    related: ['token', 'models', 'policy'],
  },
  policy: {
    examples: [
      'ocproxy policy rule list',
      'ocproxy policy token set cursor --rpm 60',
      'ocproxy policy provider set openai --concurrency 4',
      'ocproxy policy rule add --action deny --model demo',
    ],
    related: ['token', 'provider', 'nodes', 'usage'],
  },
  'token update': {
    examples: [
      'ocproxy token update cursor --rpm 60 --providers go',
      'ocproxy token update cursor --rpm none --expires 30d',
      'ocproxy token update cursor --allow "gpt-*,claude-*"',
    ],
    related: ['token get', 'token audit', 'policy token'],
  },
  'token audit': {
    examples: ['ocproxy token audit', 'ocproxy token audit cursor --lines 20'],
    related: ['token get', 'provider list'],
  },
  'policy token': {
    examples: ['ocproxy policy token cursor', 'ocproxy policy token set cursor --rpm 60 --allow gpt-4o'],
    related: ['policy provider', 'policy rule', 'token'],
  },
  'policy provider': {
    examples: ['ocproxy policy provider openai', 'ocproxy policy provider set openai --rpm 60'],
    related: ['policy token', 'provider', 'policy rule'],
  },
  'policy rule': {
    examples: ['ocproxy policy rule list', 'ocproxy policy rule add --action deny', 'ocproxy policy rule rm ID'],
    related: ['policy token', 'policy provider'],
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
  'pair logout': {
    examples: ['ocproxy pair logout', 'ocproxy pair logout --json'],
    related: ['sessions revoke', 'sessions list', 'pair start'],
  },
  sessions: {
    examples: ['ocproxy sessions list', 'ocproxy sessions revoke all', 'ocproxy sessions revoke <id>'],
    related: ['pair logout', 'pair start', 'service start'],
  },
  'sessions list': {
    examples: ['ocproxy sessions list', 'ocproxy sessions list --json'],
    related: ['sessions revoke', 'pair logout'],
  },
  'sessions revoke': {
    examples: ['ocproxy sessions revoke all', 'ocproxy sessions revoke <id>'],
    related: ['sessions list', 'pair logout'],
  },
  tunnel: {
    examples: ['ocproxy tunnel start --quick', 'ocproxy tunnel url', 'ocproxy tunnel stop'],
    related: ['pair start', 'cloudflare check', 'service status'],
  },
  'tunnel route': {
    examples: ['ocproxy tunnel route --dry-run', 'ocproxy tunnel route', 'ocproxy tunnel route --force'],
    related: ['tunnel use', 'tunnel start'],
  },
  'context set': {
    examples: [
      'ocproxy context set --on --strategy trim-oldest',
      'ocproxy context set --max-tokens 64000',
      'ocproxy context set --max-tokens auto',
    ],
    related: ['context show', 'context reset'],
  },
  'tunnel use': {
    examples: ['ocproxy tunnel use home --hostname proxy.example.com', 'ocproxy tunnel use home'],
    related: ['tunnel route', 'sessions list'],
  },
  settings: {
    examples: ['ocproxy settings show', 'ocproxy settings set --port 7420 --expose false'],
    related: ['config', 'cors', 'service start'],
  },
  'settings show': {
    examples: ['ocproxy settings show', 'ocproxy settings show --json'],
    related: ['settings set', 'config get'],
  },
  'settings set': {
    examples: ['ocproxy settings set --metrics true', 'ocproxy settings set --expose-cloudflared false'],
    related: ['settings show', 'cors'],
  },
  tailscale: {
    examples: ['ocproxy tailscale status', 'ocproxy tailscale serve', 'ocproxy tailscale ip'],
    related: ['pair start', 'service status'],
  },
  config: {
    examples: ['ocproxy config list', 'ocproxy config get port', 'ocproxy config set port 7420'],
    related: ['config export', 'service start', 'doctor check'],
  },
  'config export': {
    examples: [
      'ocproxy config export',
      'ocproxy config export --json',
      'ocproxy config export --save-to ./ocproxy-config.json',
    ],
    related: ['config import', 'config path'],
  },
  'config import': {
    examples: [
      'ocproxy config import ./ocproxy-config.json --dry-run',
      'ocproxy config import ./ocproxy-config.json',
      'ocproxy config import ./partial.json --merge',
    ],
    related: ['config export', 'backup import'],
  },
  backup: {
    examples: ['ocproxy backup export', 'ocproxy backup import ./ocproxy-backup.zip --dry-run'],
    related: ['backup bundles', 'config export'],
  },
  'backup export': {
    examples: [
      'ocproxy backup export',
      'ocproxy backup export --include config,secrets,nodes',
      'ocproxy backup export --all --save-to ~/ocproxy.ocbackup',
    ],
    related: ['backup bundles', 'backup import'],
  },
  'backup import': {
    examples: [
      'ocproxy backup import ~/ocproxy.ocbackup --dry-run',
      'ocproxy backup import ~/ocproxy.ocbackup --only config,secrets --yes',
    ],
    related: ['backup export', 'service restart'],
  },
  doctor: {
    examples: ['ocproxy doctor check', 'ocproxy doctor install'],
    related: ['service status', 'completions auto'],
  },
  completions: {
    examples: [
      'ocproxy completions guide',
      'ocproxy completions auto',
      'ocproxy completions zsh',
      'ocproxy completions man',
    ],
    related: ['doctor check', 'help'],
  },
  'completions guide': {
    examples: ['ocproxy completions guide'],
    related: ['completions auto', 'completions status'],
  },
  upgrade: {
    examples: ['ocproxy upgrade', 'ocproxy upgrade --apply'],
    related: ['version', 'service status'],
  },
  version: {
    examples: ['ocproxy version'],
    related: ['upgrade', 'doctor check'],
  },
  nodes: {
    examples: [
      'ocproxy nodes list',
      'ocproxy nodes rotate --providers opencode-free',
      "ocproxy nodes enroll '<enrollment-json>'",
      'ocproxy nodes set worker --url https://worker.example.com:7410 --cap 150',
    ],
    related: ['nodes rotate', 'nodes enroll', 'service start'],
  },
  'nodes rotate': {
    examples: [
      'ocproxy nodes rotate --url https://worker.example.com:7410 --providers opencode-free',
      'ocproxy nodes rotate --json',
    ],
    related: ['nodes enroll', 'nodes reset', 'service start'],
  },
  'nodes enroll': {
    examples: ["ocproxy nodes enroll '<enrollment-json>'", 'ocproxy nodes enroll --enrollment \'{"v":1,...}\''],
    related: ['nodes rotate', 'nodes list', 'nodes probe'],
  },
  'nodes reset': {
    examples: ['ocproxy nodes reset', 'ocproxy nodes reset worker'],
    related: ['nodes set', 'nodes status', 'nodes rotate'],
  },
  'nodes add': {
    examples: [
      'ocproxy nodes add worker http://WORKER_HOST:7410 --token TOKEN',
      'ocproxy nodes add worker https://worker.example.com:7410 --token TOKEN --label vps --cap 150',
    ],
    related: ['nodes set', 'nodes remove', 'nodes probe', 'nodes enroll'],
  },
  'nodes set': {
    examples: [
      'ocproxy nodes set worker --url https://worker.example.com:7410',
      'ocproxy nodes set worker --token TOKEN --label vps --cap 150',
    ],
    related: ['nodes add', 'nodes probe', 'nodes enable'],
  },
  'nodes rm': {
    examples: ['ocproxy nodes remove worker', 'ocproxy nodes rm worker'],
    related: ['nodes add', 'nodes set', 'nodes list'],
  },
  'nodes list': {
    examples: ['ocproxy nodes list', 'ocproxy nodes list --json'],
    related: ['nodes status', 'nodes probe'],
  },
  'nodes status': {
    examples: ['ocproxy nodes status', 'ocproxy nodes status --json'],
    related: ['nodes list', 'nodes probe'],
  },
  'nodes probe': {
    examples: ['ocproxy nodes probe', 'ocproxy nodes probe worker'],
    related: ['nodes wake', 'nodes status'],
  },
  'nodes wake': {
    examples: ['ocproxy nodes wake', 'ocproxy nodes wake worker'],
    related: ['nodes probe', 'nodes status'],
  },
  'nodes capabilities': {
    examples: ['ocproxy nodes capabilities worker', 'ocproxy nodes capabilities worker --refresh --json'],
    related: ['nodes wake', 'models'],
  },
  egress: {
    examples: ['ocproxy egress list', 'ocproxy egress add socks5://127.0.0.1:1080', 'ocproxy egress remove URL'],
    related: ['egress probe', 'service status'],
  },
  'egress add': {
    examples: ['ocproxy egress add socks5://127.0.0.1:1080', 'ocproxy egress add direct'],
    related: ['egress remove', 'egress probe'],
  },
  'egress rm': {
    examples: ['ocproxy egress remove socks5://127.0.0.1:1080', 'ocproxy egress rm URL'],
    related: ['egress add', 'egress list'],
  },
  'egress probe': {
    examples: ['ocproxy egress probe', 'ocproxy egress probe socks5://127.0.0.1:1080'],
    related: ['egress list', 'egress reset'],
  },
};

const WORKFLOWS = [
  'First start          service start → token add → provider list',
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
        const colored = term.startsWith('-') ? style.cyan(term) : style.bold(term);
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
