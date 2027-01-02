#!/usr/bin/env bun
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { captureScreenshots, findChrome } from './capture.ts';

const DEMO_DIR = path.resolve(import.meta.dirname, '..');
const REPO_ROOT = path.resolve(DEMO_DIR, '..', '..');
const PROJECT = path.join(DEMO_DIR, '.work', 'project');
const WORK = path.join(DEMO_DIR, '.work');
const OUT = path.join(DEMO_DIR, 'out');
const TEMPLATE = path.join(DEMO_DIR, 'project/compositions/main/index.template.html');
const SCREEN_NAMES = ['overview', 'providers', 'models', 'tokens', 'policies', 'playground', 'usage'];
const TRANSITION_WORDS = ['Watch', 'Bring', 'Translate', 'Give', 'Enforce', 'Test', 'Track', 'Keep', 'Install'];

const args = new Set(process.argv.slice(2));
const skipBuild = args.has('--skip-build');
const skipCapture = args.has('--skip-capture');
const publish = args.has('--publish');

function run(
  cmd: string,
  cmdArgs: string[],
  options: { cwd?: string; env?: NodeJS.ProcessEnv; allowFail?: boolean } = {},
) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd: options.cwd ?? REPO_ROOT,
    env: options.env ?? process.env,
    encoding: 'utf8',
    stdio: options.allowFail ? 'pipe' : ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(`${cmd} ${cmdArgs.join(' ')} failed (${result.status})\n${result.stderr || result.stdout}`);
  }
  return result;
}

function cuthol(cmdArgs: string[], options: { allowFail?: boolean } = {}) {
  const result = spawnSync('cuthol', [...cmdArgs, '--dir', '.'], {
    cwd: PROJECT,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  if (result.error) throw result.error;
  if (result.status !== 0 && !options.allowFail) {
    throw new Error(`cuthol ${cmdArgs.join(' ')} failed\n${result.stderr || result.stdout}`);
  }
  return result;
}

function cutholJson(cmdArgs: string[]): Record<string, any> {
  const result = cuthol(cmdArgs);
  const text = result.stdout.trim();
  const start = text.indexOf('{');
  if (start === -1) throw new Error(`cuthol ${cmdArgs[0]} returned no JSON:\n${text}`);
  return JSON.parse(text.slice(start));
}

function runStreaming(cmd: string, cmdArgs: string[], env?: NodeJS.ProcessEnv) {
  const result = spawnSync(cmd, cmdArgs, {
    cwd: PROJECT,
    env: env ?? process.env,
    encoding: 'utf8',
    stdio: 'inherit',
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${cmd} ${cmdArgs.join(' ')} failed (${result.status})`);
}

function normalizeWord(word: string): string {
  return String(word || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '');
}

function readSequence(): any {
  return JSON.parse(fs.readFileSync(path.join(PROJECT, 'cuthol.sequence.json'), 'utf8'));
}

function renderTemplate(theme: 'dark' | 'light', version: string, duration: string, tokens: string[]): string {
  return fs
    .readFileSync(TEMPLATE, 'utf8')
    .replaceAll('__THEME__', theme)
    .replaceAll('__VERSION__', version)
    .replaceAll('__DURATION__', duration)
    .replaceAll('__SCRIPT_TOKENS__', JSON.stringify(tokens));
}

function copyThemeAssets(
  theme: 'dark' | 'light',
  screenshotsDir: string,
  version: string,
  duration: string,
  tokens: string[],
) {
  const compAssets = path.join(PROJECT, 'compositions/main/assets');
  fs.mkdirSync(compAssets, { recursive: true });
  for (const name of SCREEN_NAMES) {
    fs.copyFileSync(path.join(screenshotsDir, `${name}.png`), path.join(compAssets, `${name}.png`));
  }
  fs.copyFileSync(path.join(DEMO_DIR, 'project/assets/logo.svg'), path.join(compAssets, 'logo.svg'));
  fs.copyFileSync(path.join(DEMO_DIR, 'project/assets/inter.woff2'), path.join(compAssets, 'inter.woff2'));
  fs.writeFileSync(
    path.join(PROJECT, 'compositions/main/index.html'),
    renderTemplate(theme, version, duration, tokens),
  );
}

function adoptChanges() {
  const result = cuthol(['workspace', 'changes', 'adopt'], { allowFail: true });
  if (result.status === 0) {
    console.log(result.stdout.trim().split('\n').slice(-1)[0]);
    return;
  }
  const msg = `${result.stdout}\n${result.stderr}`;
  if (/no (external )?changes|up to date/i.test(msg)) return;
  throw new Error(`workspace changes adopt failed\n${msg}`);
}

function createChromeWrapper(): string | undefined {
  if (process.platform !== 'linux') return undefined;
  const chrome = findChrome();
  const wrapper = path.join(WORK, 'chrome-no-gl');
  fs.writeFileSync(
    wrapper,
    `#!/usr/bin/env bash\nargs=()\nfor a in "$@"; do\n  case "$a" in\n    --use-gl=*|--use-angle=*|--enable-unsafe-swiftshader|--enable-gpu-rasterization|--disable-software-rasterizer) ;;\n    *) args+=("$a") ;;\n  esac\ndone\nexec ${JSON.stringify(chrome)} "\${args[@]}"\n`,
    { mode: 0o755 },
  );
  return wrapper;
}

async function main() {
  const version = (JSON.parse(fs.readFileSync(path.join(REPO_ROOT, 'package.json'), 'utf8')) as { version: string })
    .version;
  const narration = fs.readFileSync(path.join(DEMO_DIR, 'project/narration.txt'), 'utf8').trim().replace(/\s+/g, ' ');
  const narrationTokens = narration.split(' ').filter(Boolean);

  if (!skipBuild) {
    console.log('building workspace…');
    run('pnpm', ['build']);
  }

  let screenshots: { dark: string; light: string };
  if (skipCapture) {
    screenshots = { dark: path.join(WORK, 'screenshots/dark'), light: path.join(WORK, 'screenshots/light') };
    if (!fs.existsSync(path.join(screenshots.dark, 'overview.png'))) {
      throw new Error('--skip-capture requested but .work/screenshots is missing');
    }
    console.log('reusing existing screenshots');
  } else {
    screenshots = await captureScreenshots();
  }

  fs.rmSync(PROJECT, { recursive: true, force: true });
  fs.mkdirSync(PROJECT, { recursive: true });
  fs.mkdirSync(OUT, { recursive: true });
  for (const file of ['ocproxy.dark.mp4', 'ocproxy.light.mp4', 'ocproxy.dark.png', 'ocproxy.light.png']) {
    fs.rmSync(path.join(OUT, file), { force: true });
  }

  console.log('preparing Cuthol project…');
  cuthol(['workspace', 'init', '--aspect', '16:9', '--fps', '30', '--title', `ocproxy ${version} demo`]);
  cuthol(['workspace', 'backdrop', '--color', '#0A0C11']);

  console.log('synthesizing voiceover…');
  cuthol([
    'speech',
    'synthesize',
    '--text',
    narration,
    '--voice',
    'andrew',
    '--provider',
    'ext:tts-command',
    '--place-on-lane',
    'ln_vo',
  ]);

  const sequence = readSequence();
  const voLane = sequence.lanes.find((lane: any) => lane.id === 'ln_vo');
  const voCue = voLane?.cues?.[0];
  const voAsset = sequence.library.find((item: any) => item.handle === voCue?.asset_handle);
  if (!voCue || !voAsset) throw new Error('voiceover cue was not created');
  const voMs = Number(voCue.duration_ms);
  const compMs = Math.ceil((voMs + 12) / 100) * 100;
  const duration = (compMs / 1000).toFixed(2);

  const transcript = cutholJson([
    'library',
    'query',
    '--handle',
    String(voAsset.handle),
    '--kind',
    'transcript',
    '--limit',
    '300',
    '--max-tokens',
    '8000',
  ]);
  const words = (
    transcript.items as Array<{ word?: string; text?: string; source_start_ms?: number; source_end_ms?: number }>
  )
    .map((item) => ({ text: String(item.word ?? item.text ?? ''), start: Number(item.source_start_ms ?? 0) }))
    .filter((item) => item.text);
  const tokens = words.length === narrationTokens.length ? narrationTokens : words.map((item) => item.text);
  if (words.length !== narrationTokens.length) {
    console.warn(
      `note: transcript has ${words.length} words for ${narrationTokens.length} script tokens; using transcript words`,
    );
  }

  const findWord = (word: string, afterMs = 0) => {
    const target = normalizeWord(word);
    return words.find((item) => item.start >= afterMs && normalizeWord(item.text) === target);
  };
  const transitions: number[] = [];
  for (const word of TRANSITION_WORDS) {
    const hit = findWord(word);
    if (!hit) throw new Error(`narration anchor word not found: ${word}`);
    transitions.push(Math.max(0, hit.start - 300));
  }
  const installHit = findWord('Install');
  const outroHit = [...words]
    .reverse()
    .find((item) => normalizeWord(item.text) === 'ocproxy' && item.start > (installHit?.start ?? 0));
  if (!outroHit) throw new Error('narration outro anchor not found');
  transitions.push(Math.max(0, outroHit.start - 300));
  const chimeAt = Math.max(0, outroHit.start - 200);

  cuthol([
    'composition',
    'scaffold',
    '--comp-dir',
    'compositions/main',
    '--preset',
    'blank',
    '--duration',
    `${compMs}ms`,
    '--force',
  ]);
  copyThemeAssets('dark', screenshots.dark, version, duration, tokens);
  adoptChanges();

  console.log('building audio assets…');
  const synthDir = path.join(PROJECT, 'assets/synth');
  run('python3', [path.join(DEMO_DIR, 'scripts/synth_audio.py'), synthDir]);
  fs.copyFileSync(path.join(DEMO_DIR, 'project/audio/air_swell.wav'), path.join(synthDir, 'air_swell.wav'));
  cuthol(['library', 'ingest', 'assets/synth/music_bed.wav', '--handle', 'mus_01']);
  cuthol(['library', 'ingest', 'assets/synth/chime.wav', '--handle', 'sfx_03']);
  cuthol(['library', 'ingest', 'assets/synth/air_swell.wav', '--handle', 'sfx_04']);

  cuthol([
    'lane',
    'add-composition',
    '--comp-dir',
    'compositions/main',
    '--lane',
    'ln_motion',
    '--at',
    '0s',
    '--duration',
    `${compMs}ms`,
  ]);
  cuthol([
    'lane',
    'add-cue',
    '--lane',
    'ln_bgm',
    '--kind',
    'music',
    '--asset',
    'mus_01',
    '--at',
    '0s',
    '--duration',
    `${compMs}ms`,
    '--gain-db',
    '0',
  ]);
  for (const ms of transitions) {
    cuthol([
      'lane',
      'add-cue',
      '--lane',
      'ln_sfx',
      '--kind',
      'sfx',
      '--asset',
      'sfx_04',
      '--at',
      `${ms}ms`,
      '--gain-db',
      '-6',
    ]);
  }
  cuthol([
    'lane',
    'add-cue',
    '--lane',
    'ln_sfx',
    '--kind',
    'sfx',
    '--asset',
    'sfx_03',
    '--at',
    `${chimeAt}ms`,
    '--gain-db',
    '-14',
  ]);

  cuthol(['mix', 'duck', '--duck-db', '-12']);
  const normalized = cutholJson(['mix', 'normalize', '--target-lufs', '-14', '--true-peak', '-1']);
  if (!normalized.ok) throw new Error('mix normalize failed');
  console.log(`mix: ${normalized.achieved_lufs} LUFS, ${normalized.achieved_true_peak_dbtp} dBTP`);

  const verify = cutholJson(['verify']);
  if (!verify.ok || verify.error_count > 0) throw new Error(`verify failed: ${JSON.stringify(verify.diagnostics)}`);

  const chromeWrapper = createChromeWrapper();
  const renderEnv = chromeWrapper ? { ...process.env, HYPERFRAMES_BROWSER_PATH: chromeWrapper } : process.env;

  console.log('rendering dark master…');
  runStreaming(
    'cuthol',
    ['render', '--preset', 'master_1080p', '--out', path.join(OUT, 'ocproxy.dark.mp4'), '--dir', '.'],
    renderEnv,
  );

  console.log('switching composition to light theme…');
  copyThemeAssets('light', screenshots.light, version, duration, tokens);
  adoptChanges();
  cuthol(['workspace', 'backdrop', '--color', '#FFFFFF']);
  const verifyLight = cutholJson(['verify']);
  if (!verifyLight.ok || verifyLight.error_count > 0)
    throw new Error(`light verify failed: ${JSON.stringify(verifyLight.diagnostics)}`);

  console.log('rendering light master…');
  runStreaming(
    'cuthol',
    ['render', '--preset', 'master_1080p', '--out', path.join(OUT, 'ocproxy.light.mp4'), '--dir', '.'],
    renderEnv,
  );

  console.log('extracting posters…');
  const posterSec = Math.min(7.5, (compMs / 1000) * 0.5);
  for (const theme of ['dark', 'light'] as const) {
    run('ffmpeg', [
      '-v',
      'error',
      '-ss',
      String(posterSec),
      '-i',
      path.join(OUT, `ocproxy.${theme}.mp4`),
      '-frames:v',
      '1',
      '-y',
      path.join(OUT, `ocproxy.${theme}.png`),
    ]);
  }

  if (publish) {
    const docsDemo = path.join(REPO_ROOT, 'apps/docs/public/demo');
    fs.mkdirSync(docsDemo, { recursive: true });
    for (const theme of ['dark', 'light'] as const) {
      fs.copyFileSync(path.join(OUT, `ocproxy.${theme}.mp4`), path.join(docsDemo, `ocproxy.${theme}.mp4`));
      fs.copyFileSync(path.join(OUT, `ocproxy.${theme}.png`), path.join(docsDemo, `ocproxy.${theme}.png`));
    }
    // Keep the historical poster/video URLs working for older embeds.
    fs.copyFileSync(path.join(OUT, 'ocproxy.dark.mp4'), path.join(docsDemo, 'demo.mp4'));
    fs.copyFileSync(path.join(OUT, 'ocproxy.dark.png'), path.join(docsDemo, 'poster.png'));
    console.log(`published to ${path.relative(REPO_ROOT, docsDemo)}`);
  }

  console.log('done:');
  for (const file of ['ocproxy.dark.mp4', 'ocproxy.light.mp4', 'ocproxy.dark.png', 'ocproxy.light.png']) {
    const full = path.join(OUT, file);
    const stat = fs.existsSync(full) ? `${(fs.statSync(full).size / 1024 / 1024).toFixed(1)} MB` : 'missing';
    console.log(`  ${path.relative(REPO_ROOT, full)} (${stat})`);
  }
}

await main();
