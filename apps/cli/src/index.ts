#!/usr/bin/env bun
import { failureEnvelope } from '@ocproxy/core';
import { assertRuntimeAdapters } from '@ocproxy/core/runtime';
import { createBunRuntimeAdapters } from '@ocproxy/core/runtime/bun';
import { parseArgs, unknownFlagHints } from './args';
import { renderHelp, resolveCommand } from './help';
import { usageError } from './output';
import { style } from './style';

function styleHint(hint: string): string {
  return `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${style.yellow('warn')}${style.dim(']')} ${hint}`;
}
import { resolvePaths } from './paths';
import { buildRegistry } from './registry';
import type { CliContext, OutputOpts } from './types';

const runtime = createBunRuntimeAdapters();
assertRuntimeAdapters(runtime);

const argv = runtime.system.argv.slice(2);
const { flags, positional } = parseArgs(argv);
const opts: OutputOpts = { json: !!flags.json, verbose: !!flags.verbose, quiet: !!flags.quiet };
const root = buildRegistry();
for (const hint of unknownFlagHints(flags, root)) {
  process.stderr.write(`${styleHint(hint)}\n`);
}

if (positional[0] === 'help') {
  const rest = positional.slice(1);
  const target = resolveCommand(root, rest);
  if (rest.length > 0 && (!target || target.path.join(' ') !== rest.join(' ') || target.rest.length > 0)) {
    usageError(`unknown help target '${rest.join(' ')}'`, !!flags.json, 'help');
  }
  process.stdout.write(`${renderHelp(root, target?.path.length ? target : undefined)}\n`);
  runtime.system.exit(0);
}

const first = positional[0];
const known = root.commands?.find((cmd) => cmd.name === first);

if (flags.help || flags.h || positional.length === 0) {
  const target = known ? resolveCommand(root, positional) : null;
  process.stdout.write(`${renderHelp(root, target ?? undefined)}\n`);
  runtime.system.exit(0);
}

if (!known || !first) usageError(`unknown command '${first ?? ''}'. Run: ocproxy --help`, opts.json, first ?? '');
const target = resolveCommand(root, positional);
if (!target) usageError(`unknown command '${first}'`, opts.json, first);

// A group invoked bare shows its own help: `ocproxy service` never runs
// `service status`, `ocproxy policy rule` never runs `rule list`, and so on.
// Exception: `ocproxy completions` prints the per-shell guide via the group run.
const bareCompletionsGuide = target.path.length === 1 && target.path[0] === 'completions' && Boolean(target.spec.run);
if (target.spec.commands?.length && target.rest.length === 0 && !bareCompletionsGuide) {
  process.stdout.write(`${renderHelp(root, target)}\n`);
  runtime.system.exit(0);
}

const resolved = resolvePaths(runtime);
opts.command = target.path.join(' ');
const ctx: CliContext = {
  runtime,
  paths: resolved.paths,
  configFile: typeof flags.config === 'string' ? runtime.path.resolve(flags.config) : resolved.configFile,
  flags,
  opts,
};

try {
  // A subcommand without its own handler is passed to the nearest ancestor
  // handler as `[subcommand, ...args]`, e.g. `nodes list` -> nodesCommand.
  let run = target.spec.run;
  let runArgs = target.rest;
  for (let i = target.path.length - 1; !run && i >= 0; i--) {
    const ancestor = resolveCommand(root, target.path.slice(0, i));
    if (ancestor?.spec.run) {
      run = ancestor.spec.run;
      runArgs = [...target.path.slice(i), ...target.rest];
    }
  }
  if (!run) {
    const message = `'${target.path.join(' ')}' is planned but not implemented yet`;
    if (opts.json) {
      process.stderr.write(
        `${JSON.stringify(failureEnvelope(opts.command ?? '', 'unimplemented', message), null, 2)}\n`,
      );
    } else {
      process.stderr.write(
        `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${style.red('error')}${style.dim(']')} ${message}\n`,
      );
    }
    runtime.system.exit(1);
  } else {
    await run(ctx, runArgs);
  }
} catch (e) {
  const message = (e as Error).message;
  if (opts.json) {
    process.stderr.write(`${JSON.stringify(failureEnvelope(opts.command ?? '', 'error', message), null, 2)}\n`);
  } else {
    process.stderr.write(
      `${style.dim('[')}${style.bold(style.cyan('ocproxy'))}${style.dim(']')} ${style.dim('[')}${style.red('error')}${style.dim(']')} ${message}\n`,
    );
  }
  runtime.system.exit(1);
}
