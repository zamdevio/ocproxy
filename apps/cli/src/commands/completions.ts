/**
 * Completions command: generate script snippets for bash/zsh/fish/powershell,
 * emit or install a man page, and install completions for the detected shell.
 */
import path from 'node:path';
import { generateCompletions, generateManPage } from '../completions';
import { fail, ok, print, show, showTable, warn } from '../output';
import type { CliContext } from '../types';
import type { CommandSpec } from '../types';

type Shell = 'bash' | 'zsh' | 'fish' | 'powershell';

const SH_DIR = (home: string) => path.join(home, '.config', 'fish', 'completions', 'ocproxy.fish');
const BASH_COMPLETIONS = (home: string) =>
  path.join(home, '.local', 'share', 'bash-completion', 'completions', 'ocproxy');
const ZFUNC = (home: string) => path.join(home, '.zfunc', '_ocproxy');
const MAN_PAGE = (home: string) => path.join(home, '.local', 'share', 'man', 'man1', 'ocproxy.1');

const MARKER_BEGIN = '# >>> ocproxy completions >>>';
const MARKER_END = '# <<< ocproxy completions <<<';
const MAN_BEGIN = '# >>> ocproxy man >>>';
const MAN_END = '# <<< ocproxy man <<<';

function shellName(ctx: CliContext): Shell {
  const shell = ctx.runtime.system.env('SHELL') ?? '';
  if (shell.includes('zsh')) return 'zsh';
  if (shell.includes('fish')) return 'fish';
  if (shell.includes('pwsh') || shell.includes('powershell')) return 'powershell';
  if (shell.includes('bash')) return 'bash';
  if (ctx.runtime.system.platform === 'win32') return 'powershell';
  return 'bash';
}

function writeSnippet(ctx: CliContext, rcFile: string, lines: string[], begin = MARKER_BEGIN, end = MARKER_END): void {
  let existing = '';
  try {
    if (ctx.runtime.fs.statKind(rcFile) === 'file') existing = ctx.runtime.fs.readText(rcFile);
  } catch {}
  if (existing.includes(begin)) {
    const start = existing.indexOf(begin);
    const stop = existing.indexOf(end, start);
    if (start !== -1 && stop !== -1) {
      const before = existing.slice(0, start);
      const after = existing.slice(stop + end.length);
      ctx.runtime.fs.writeText(rcFile, `${before}${lines.join('\n')}${after}`);
    } else {
      ctx.runtime.fs.writeText(rcFile, `${existing}\n${lines.join('\n')}\n`);
    }
    return;
  }
  ctx.runtime.fs.writeText(
    rcFile,
    `${existing}${existing && !existing.endsWith('\n') ? '\n' : ''}${lines.join('\n')}\n`,
  );
}

async function commandExists(ctx: CliContext, command: string): Promise<boolean> {
  const platform = ctx.runtime.system.platform;
  const probe =
    platform === 'win32'
      ? await ctx.runtime.process.run('where', [command], { timeoutMs: 4000 })
      : await ctx.runtime.process.run('sh', ['-c', `command -v ${command}`], { timeoutMs: 4000 });
  return probe.exitCode === 0 && probe.stdout.trim().length > 0;
}

async function shellAvailable(ctx: CliContext, shell: Shell): Promise<boolean> {
  if (shell === 'powershell') {
    return (await commandExists(ctx, 'pwsh')) || (await commandExists(ctx, 'powershell'));
  }
  return commandExists(ctx, shell);
}

function powershellProfile(ctx: CliContext): string {
  const home = ctx.runtime.system.homedir();
  if (ctx.runtime.system.platform === 'win32') {
    return path.join(home, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1');
  }
  return path.join(home, '.config', 'powershell', 'Microsoft.PowerShell_profile.ps1');
}

function bashRc(ctx: CliContext): string {
  const home = ctx.runtime.system.homedir();
  if (ctx.runtime.system.platform === 'darwin') {
    const profile = path.join(home, '.bash_profile');
    if (ctx.runtime.fs.statKind(profile) === 'file') return profile;
    if (ctx.runtime.fs.statKind(path.join(home, '.bashrc')) !== 'file') return profile;
  }
  return path.join(home, '.bashrc');
}

async function installManPage(ctx: CliContext, root: CommandSpec): Promise<void> {
  if (ctx.runtime.system.platform === 'win32') {
    warn('man pages are not available on Windows; use ocproxy --help', ctx.opts);
    return;
  }
  const file = MAN_PAGE(ctx.runtime.system.homedir());
  ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
  ctx.runtime.fs.writeText(file, generateManPage(root));
  ok(`man page installed: ${file}`, ctx.opts);

  const manDir = ctx.runtime.path.dirname(ctx.runtime.path.dirname(file));
  const manpath = await ctx.runtime.process.run('manpath', [], { timeoutMs: 4000 });
  const paths = manpath.stdout.split(':').map((item) => item.trim());
  if (manpath.exitCode === 0 && paths.includes(manDir)) {
    ok('man ocproxy can read that directory', ctx.opts);
    return;
  }
  const rc =
    shellName(ctx) === 'zsh'
      ? path.join(ctx.runtime.system.homedir(), '.zshrc')
      : shellName(ctx) === 'fish'
        ? path.join(ctx.runtime.system.homedir(), '.config', 'fish', 'config.fish')
        : bashRc(ctx);
  const line =
    shellName(ctx) === 'fish' ? `set -gx MANPATH ${manDir} $MANPATH` : `export MANPATH="${manDir}:\${MANPATH:-}"`;
  writeSnippet(
    ctx,
    rc,
    [MAN_BEGIN, '# ocproxy man page (managed by `ocproxy completions auto`)', line, MAN_END],
    MAN_BEGIN,
    MAN_END,
  );
  ok(`man path added to ${rc}; open a new shell, then run: man ocproxy`, ctx.opts);
}

async function installShell(ctx: CliContext, root: CommandSpec, target: Shell): Promise<void> {
  ok(`checking ${target}`, ctx.opts);
  if (!(await shellAvailable(ctx, target))) {
    fail(`${target} is not available on this machine, so completions were not installed`, ctx.opts);
  }
  ok(`${target} is available`, ctx.opts);
  const home = ctx.runtime.system.homedir();
  const script = generateCompletions(root, target);
  if (target === 'fish') {
    const file = SH_DIR(home);
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
    ctx.runtime.fs.writeText(file, script);
    const conf = path.join(home, '.config', 'fish', 'conf.d', 'ocproxy.completions.fish');
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(conf));
    ctx.runtime.fs.writeText(
      conf,
      `# Load ocproxy completions at startup so Tab and the right arrow can finish commands.\nsource "${file}"\n`,
    );
    ok(`fish completions installed: ${file} (restart your shell or run: exec fish)`, ctx.opts);
    return;
  }
  if (target === 'bash') {
    const dir = path.join(home, '.local', 'share', 'bash-completion', 'completions');
    if (ctx.runtime.fs.statKind(dir) === 'directory') {
      const file = BASH_COMPLETIONS(home);
      ctx.runtime.fs.writeText(file, script);
      ok(`bash completions installed: ${file}`, ctx.opts);
      return;
    }
    const rc = bashRc(ctx);
    writeSnippet(ctx, rc, [
      MARKER_BEGIN,
      '# bash completion for ocproxy (managed by `ocproxy completions auto`)',
      script,
      MARKER_END,
    ]);
    ok(`bash completions installed into ${rc} (start a new shell)`, ctx.opts);
    return;
  }
  if (target === 'powershell') {
    const profile = powershellProfile(ctx);
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(profile));
    const file = path.join(ctx.runtime.path.dirname(profile), 'ocproxy.ps1');
    ctx.runtime.fs.writeText(file, script);
    writeSnippet(ctx, profile, [
      MARKER_BEGIN,
      '# ocproxy completions (managed by `ocproxy completions auto`)',
      `. "${file}"`,
      MARKER_END,
    ]);
    ok(`powershell completions installed: ${file} (open a new PowerShell window)`, ctx.opts);
    return;
  }
  const file = ZFUNC(home);
  ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
  ctx.runtime.fs.writeText(file, script);
  writeSnippet(ctx, path.join(home, '.zshrc'), [
    MARKER_BEGIN,
    '# ocproxy completions (managed by `ocproxy completions auto`)',
    `fpath=(${ctx.runtime.path.dirname(file)} $fpath)`,
    'autoload -Uz compinit && compinit -u >/dev/null 2>&1 || true',
    MARKER_END,
  ]);
  ok(`zsh completions installed: ${file} (start a new shell)`, ctx.opts);
}

/** Post-install tip after `completions auto` / `install`. */
export const COMPLETIONS_TAB_TIP = 'in a new shell, type ocproxy and press Tab to complete commands';

/**
 * Per-shell guide printed by bare `ocproxy completions` (no subcommand).
 * Tab everywhere; fish also has richer right-arrow accept; others are Tab-first.
 */
export function formatCompletionsGuide(): string {
  return [
    'ocproxy completions — shell guide',
    '',
    'bash        Tab completion',
    '            eval "$(ocproxy completions bash)"',
    'zsh         Tab completion',
    '            eval "$(ocproxy completions zsh)"',
    'fish        Tab + richer arrow UX (right arrow accepts a unique match / shared prefix)',
    '            ocproxy completions fish | source',
    'powershell  Tab completion',
    '            ocproxy completions powershell | Out-String | Invoke-Expression',
    '',
    'Install for this shell:  ocproxy completions auto',
    'Print a script only:     ocproxy completions bash|zsh|fish|powershell',
    'Status / man:            ocproxy completions status|man',
  ].join('\n');
}

function printCompletionsGuide(ctx: CliContext): void {
  print(formatCompletionsGuide(), ctx.opts);
}

export async function completionsCommand(ctx: CliContext, args: string[], root: CommandSpec): Promise<void> {
  const sub = args[0] ?? '';

  if (sub === '' || sub === 'help') {
    printCompletionsGuide(ctx);
    return;
  }

  if (sub === 'status') {
    const home = ctx.runtime.system.homedir();
    const shell = shellName(ctx);
    const fish = ctx.runtime.fs.statKind(SH_DIR(home));
    const bash = ctx.runtime.fs.statKind(BASH_COMPLETIONS(home));
    const zsh = ctx.runtime.fs.statKind(ZFUNC(home));
    const man = ctx.runtime.fs.statKind(MAN_PAGE(home));
    const pwsh = ctx.runtime.fs.statKind(path.join(ctx.runtime.path.dirname(powershellProfile(ctx)), 'ocproxy.ps1'));
    const status = {
      shell,
      fish: fish === 'file',
      bash: bash === 'file',
      zsh: zsh === 'file',
      powershell: pwsh === 'file',
      man: man === 'file',
      paths: {
        fish: SH_DIR(home),
        bash: BASH_COMPLETIONS(home),
        zsh: ZFUNC(home),
        powershell: path.join(ctx.runtime.path.dirname(powershellProfile(ctx)), 'ocproxy.ps1'),
        man: MAN_PAGE(home),
      },
    };
    showTable(
      `completions status  ${shell}`,
      ['shell', 'installed', 'path'],
      [
        ['fish', status.fish ? 'yes' : 'no', status.paths.fish],
        ['bash', status.bash ? 'yes' : 'no', status.paths.bash],
        ['zsh', status.zsh ? 'yes' : 'no', status.paths.zsh],
        ['powershell', status.powershell ? 'yes' : 'no', status.paths.powershell],
        ['man', status.man ? 'yes' : 'no', status.paths.man],
      ],
      ctx.opts,
      status,
    );
    return;
  }

  if (sub === 'auto' || sub === 'install') {
    const requested = args[1];
    if (requested && !['bash', 'zsh', 'fish', 'powershell'].includes(requested)) {
      fail(`unknown shell: ${requested} (supported: bash, zsh, fish, powershell)`, ctx.opts);
    }
    const target = (requested as Shell | undefined) ?? shellName(ctx);
    const available = await shellAvailable(ctx, target);
    const silent = ctx.opts.silent;
    if (ctx.opts.json) ctx.opts.silent = true;
    ok(`detected shell: ${target}`, ctx.opts);
    if (sub === 'install') print('  completions install is the same as completions auto', ctx.opts);
    await installShell(ctx, root, target);
    await installManPage(ctx, root);
    ok(COMPLETIONS_TAB_TIP, ctx.opts);
    ctx.opts.silent = silent;
    if (ctx.opts.json) {
      show('completions auto', [], ctx.opts, {
        shell: target,
        available,
        alias: sub === 'install',
        man: ctx.runtime.system.platform === 'win32' ? 'unavailable' : 'installed',
        tip: COMPLETIONS_TAB_TIP,
      });
    }
    return;
  }

  if (sub === 'bash' || sub === 'zsh' || sub === 'fish' || sub === 'powershell') {
    process.stdout.write(generateCompletions(root, sub));
    return;
  }
  if (sub === 'man') {
    if (process.stdout.isTTY) {
      await installManPage(ctx, root);
      if (ctx.runtime.system.platform !== 'win32') {
        print('  print the page instead with: ocproxy completions man | cat', ctx.opts);
      }
      return;
    }
    process.stdout.write(generateManPage(root));
    return;
  }
  fail(`completions ${sub}: unknown subcommand`, ctx.opts);
}
