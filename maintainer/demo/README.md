# ocproxy demo video

This folder holds the complete, repeatable setup for the public demo video and
docs posters. Nothing here is hand-cut or checked in as a huge Cuthol project:
the rebuild script creates a fresh isolated Cuthol project, captures current
dashboard screenshots in dark and light themes, and renders both 1080p masters.

## Setup and rebuild

```bash
bash maintainer/demo/setup.sh --yes          # or: setup.ps1 -y on Windows
bun maintainer/demo/scripts/rebuild.ts --publish
```

`rebuild.ts -y --publish` also runs the setup automatically if anything is
missing. Both scripts support `-h` / `--help`:

```bash
bash maintainer/demo/setup.sh --help
bun maintainer/demo/scripts/rebuild.ts --help
powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1 -h
```

Windows PowerShell equivalent:

```powershell
powershell -ExecutionPolicy Bypass -File maintainer/demo/setup.ps1 -y
bun maintainer/demo/scripts/rebuild.ts -y --publish
```

Outputs:

- `out/ocproxy.dark.mp4` and `out/ocproxy.light.mp4` (1920×1080, 30 fps)
- `out/ocproxy.dark.png` and `out/ocproxy.light.png` (theme posters)
- with `--publish`: copies those plus legacy `demo.mp4` / `poster.png` aliases
  into `apps/docs/public/demo/`

Flags: `-y` / `--yes` auto-installs missing deps; `--skip-build` reuses the
existing CLI/web build; `--skip-capture` reuses `.work/screenshots` when only
the composition is being iterated on.

## Prerequisites

`setup.sh --yes` / `setup.ps1 -y` checks everything up front and installs what
it safely can: repo dependencies (`pnpm install`), Bun, pnpm, cuthol, the Cuthol
`tts-command` example extension, uv, ffmpeg/ffprobe, and Chrome/Chromium using
the platform package manager when available. It also creates the Python venv at
`.work/.venv` with `uv` (falling back to system Python if uv is unavailable).
Without `--yes` both setup scripts only report what is missing and exit non-zero.

Manual requirements if not auto-installed:

- `pnpm` and `bun` (repo build; `pnpm build` runs unless `--skip-build`)
- `uv` preferred for the Python generator venv, or Python 3 as fallback
- `ffmpeg` and `ffprobe` on `PATH`
- `cuthol` with the `ext:tts-command` speech provider (edge-tts comes through
  `uv --with edge-tts`; free, keyless, online) and Chrome/Chromium for headless
  screenshots (set `CHROME_PATH` to override)
- On Linux, the rebuild script automatically wraps Chrome to strip software-GL
  flags that hang HyperFrames screenshot capture on this machine

## What it does

1. Builds the workspace.
2. Seeds a throwaway ocproxy home with `scripts/seed.ts`, starts the fake
   provider and built ocproxy service on free loopback ports (never the
   production 7410 port), sends deterministic demo traffic, signs in, and captures the seven dashboard
   pages in dark and light themes with headless Chrome.
3. Creates a fresh Cuthol project in `.work/project`; synthesizes the voiceover
   from `project/narration.txt`; injects the root package version, duration and
   script tokens into `project/compositions/main/index.template.html`; generates
   the music/chime with the Python venv (`.work/.venv` via uv, or system Python
   fallback); adds `project/audio/air_swell.wav`; ducks and normalizes audio to
   −14 LUFS; verifies; renders dark, then switches the template and screenshots
   to the white light theme and renders light.
4. Extracts posters from both masters.

## Sources

- `project/narration.txt` — voiceover text. Editing it updates captions and
  section cue timing on the next rebuild; `SCRIPT_TOKENS` and cue anchors are
  derived from the transcript automatically. On-screen headlines/chips live in
  `project/compositions/main/index.template.html` if copy changes.
- `project/audio/air_swell.wav` — section transition effect (Air Swell).
- `project/assets/` — logo and Inter font.
- `scripts/` — setup/check (`setup.ts`, `setup.sh`, `setup.ps1`), dependency
  detection (`deps.ts`), seed/fake-provider, screenshot capture, synth audio,
  rebuild.
- `.work/` and `out/` are gitignored scratch and artifacts (including
  `.work/.venv`).

The dashboard screenshots visibly contain the app version and current UI, and
the composition prints the package version on the first/last card. Always
rebuild before a release or docs deploy after UI/version changes.

See [`../systems/demo.md`](../systems/demo.md) for the durable system map and
release checklist.
