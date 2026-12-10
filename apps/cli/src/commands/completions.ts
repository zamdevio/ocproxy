import { generateCompletions, generateManPage } from '../completions';
/**
 * Completions command: generate script snippets for bash/zsh/fish, emit a man
 * page, and install completions into the user's shell config idempotently
 * (marker-guarded rc snippets, or a real completions file where the shell has
 * a per-user completions directory).
 */
import { fail, ok, print } from '../output';
import type { CliContext } from '../types';
import type { CommandSpec } from '../types';

type Shell = 'bash' | 'zsh' | 'fish';

const SH_DIR = (home: string) => `${home}/.config/fish/completions/ocproxy.fish`;
const BASH_COMPLETIONS = (home: string) => `${home}/.local/share/bash-completion/completions/ocproxy`;
const ZFUNC = (home: string) => `${home}/.zfunc/_ocproxy`;

const MARKER_BEGIN = '# >>> ocproxy completions >>>';
const MARKER_END = '# <<< ocproxy completions <<<';

function shellName(ctx: CliContext): Shell {
  const shell = ctx.runtime.system.env('SHELL') ?? '';
  if (shell.includes('zsh')) return 'zsh';
  if (shell.includes('fish')) return 'fish';
  return 'bash';
}

function writeSnippet(ctx: CliContext, rcFile: string, lines: string[]): void {
  let existing = '';
  try {
    if (ctx.runtime.fs.statKind(rcFile) === 'file') existing = ctx.runtime.fs.readText(rcFile);
  } catch {}
  if (existing.includes(MARKER_BEGIN)) {
    // Replace the old block so updates land on re-install.
    const start = existing.indexOf(MARKER_BEGIN);
    const end = existing.indexOf(MARKER_END, start);
    if (start !== -1 && end !== -1) {
      const before = existing.slice(0, start);
      const after = existing.slice(end + MARKER_END.length);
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

export async function completionsCommand(ctx: CliContext, args: string[], root: CommandSpec): Promise<void> {
  const sub = args[0] ?? '';

  if (sub === '' || sub === 'help') {
    print('usage: ocproxy completions <bash|zsh|fish|man|install|status> [shell]', ctx.opts);
    print('');
    print('commands:');
    print('  bash|zsh|fish   print the completion script (pipe it into your shell config)');
    print('  man             print the roff man page');
    print('  install         install completions for your shell (or the named one)');
    print('  status          show what is installed and where');
    return;
  }

  if (sub === 'status') {
    const home = ctx.runtime.system.homedir();
    const shell = shellName(ctx);
    const fish = ctx.runtime.fs.statKind(SH_DIR(home));
    const bash = ctx.runtime.fs.statKind(BASH_COMPLETIONS(home));
    const zsh = ctx.runtime.fs.statKind(ZFUNC(home));
    if (ctx.opts.json) {
      print({ shell, fish: fish === 'file', bash: bash === 'file', zsh: zsh === 'file' }, ctx.opts);
      return;
    }
    print(`shell          ${shell}`, ctx.opts);
    print(`fish  ${fish === 'file' ? `installed  ${SH_DIR(home)}` : 'not installed'}`, ctx.opts);
    print(`bash  ${bash === 'file' ? `installed  ${BASH_COMPLETIONS(home)}` : 'not installed'}`, ctx.opts);
    print(`zsh   ${zsh === 'file' ? `installed  ${ZFUNC(home)}` : 'not installed'}`, ctx.opts);
    return;
  }

  if (sub === 'install') {
    const target = (args[1] as Shell | undefined) ?? shellName(ctx);
    if (!['bash', 'zsh', 'fish'].includes(target)) {
      fail(`unknown shell: ${target} (supported: bash, zsh, fish)`, ctx.opts);
    }
    const home = ctx.runtime.system.homedir();
    const script = generateCompletions(root, target);
    if (target === 'fish') {
      const file = SH_DIR(home);
      ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
      ctx.runtime.fs.writeText(file, script);
      ok(`fish completions installed: ${file} (restart your shell or run: exec fish)`, ctx.opts);
      return;
    }
    if (target === 'bash') {
      // Prefer the user completions dir; fall back to a guarded .bashrc block.
      const bashrc = `${home}/.bashrc`;
      if (ctx.runtime.fs.statKind(`${home}/.local/share/bash-completion/completions`) === 'directory') {
        const file = BASH_COMPLETIONS(home);
        ctx.runtime.fs.writeText(file, script);
        ok(`bash completions installed: ${file}`, ctx.opts);
        return;
      }
      writeSnippet(ctx, bashrc, [
        MARKER_BEGIN,
        '# bash completion for ocproxy (managed by `ocproxy completions install`)',
        script,
        MARKER_END,
      ]);
      ok(`bash completions installed into ${bashrc} (start a new shell)`, ctx.opts);
      return;
    }
    // zsh: function file + fpath hook in .zshrc.
    const file = ZFUNC(home);
    ctx.runtime.fs.mkdirp(ctx.runtime.path.dirname(file));
    ctx.runtime.fs.writeText(file, script);
    writeSnippet(ctx, `${home}/.zshrc`, [
      MARKER_BEGIN,
      '# ocproxy completions (managed by `ocproxy completions install`)',
      `fpath=(${ctx.runtime.path.dirname(file)} $fpath)`,
      'autoload -Uz compinit && compinit -u >/dev/null 2>&1 || true',
      MARKER_END,
    ]);
    ok(`zsh completions installed: ${file} (start a new shell)`, ctx.opts);
    return;
  }

  if (sub === 'bash' || sub === 'zsh' || sub === 'fish') {
    process.stdout.write(generateCompletions(root, sub));
    return;
  }
  if (sub === 'man') {
    process.stdout.write(generateManPage(root));
    return;
  }
  fail(`completions ${sub}: unknown subcommand`, ctx.opts);
}
