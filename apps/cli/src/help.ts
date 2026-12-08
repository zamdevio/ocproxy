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

const GLOBAL_OPTIONS: OptionSpec[] = [
  { flags: '-j, --json', summary: 'Machine-readable output' },
  { flags: '-v, --verbose', summary: 'Extra detail on stderr' },
  { flags: '-q, --quiet', summary: 'Suppress success lines' },
  { flags: '-h, --help', summary: 'Show help' },
];

export function renderHelp(root: CommandSpec, target?: ResolvedCommand): string {
  const spec = target?.spec ?? root;
  const path = target?.path.length ? ['ocproxy', ...target.path].join(' ') : 'ocproxy';
  const lines: string[] = [];
  lines.push(`${path}${spec.commands?.length ? ' <command>' : ''} [options]`);
  lines.push('');
  lines.push(spec.summary);
  if (spec.usage) {
    lines.push('');
    lines.push('Usage:');
    lines.push(`  ${spec.usage}`);
  }
  const commands = (spec.commands ?? []).filter((cmd) => !cmd.hidden);
  if (commands.length) {
    lines.push('');
    lines.push('Commands:');
    const width = Math.max(...commands.map((cmd) => cmd.name.length));
    for (const cmd of commands) lines.push(`  ${cmd.name.padEnd(width)}  ${cmd.summary}`);
  }
  const options = [...(spec.options ?? []), ...GLOBAL_OPTIONS];
  lines.push('');
  lines.push('Options:');
  const optWidth = Math.max(...options.map((opt) => opt.flags.length));
  for (const opt of options) {
    lines.push(`  ${opt.flags.padEnd(optWidth)}  ${opt.summary}${opt.default ? ` (default: ${opt.default})` : ''}`);
  }
  lines.push('');
  lines.push(`Help: ocproxy help ${target?.path.join(' ') ?? ''}`.trim());
  return lines.join('\n');
}
