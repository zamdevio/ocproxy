# ocproxy demo video

This folder holds the complete, repeatable setup for the public demo video and
docs posters. Nothing here is hand-cut or checked in as a huge Cuthol project:
the rebuild script creates a fresh isolated Cuthol project, captures current
dashboard screenshots in dark and light themes, and renders both 1080p masters.

## One command

```bash
bun maintainer/demo/scripts/rebuild.ts --publish
```

Outputs:

- `out/ocproxy.dark.mp4` and `out/ocproxy.light.mp4` (1920×1080, 30 fps)
- `out/ocproxy.dark.png` and `out/ocproxy.light.png` (theme posters)
- with `--publish`: copies those plus legacy `demo.mp4` / `poster.png` aliases
  into `apps/docs/public/demo/`

Flags: `--skip-build` reuses the existing CLI/web build; `--skip-capture`
reuses `.work/screenshots` when only the composition is being iterated on.

## Prerequisites

- `pnpm` and `bun` (repo build; `pnpm build` runs unless `--skip-build`)
- Python 3 (stdlib only, for `scripts/synth_audio.py`)
- `ffmpeg` and `ffprobe` on `PATH`
- `cuthol` with the `ext:tts-command` speech provider backed by `edge-tts`
  (online), and Chrome/Chromium for headless screenshots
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
   script tokens into `project/compositions/main/index.template.html`; adds
   generated music/chime and `project/audio/air_swell.wav`; ducks and normalizes
   audio to −14 LUFS; verifies; renders dark, then switches the template and
   screenshots to the white light theme and renders light.
4. Extracts posters from both masters.

## Sources

- `project/narration.txt` — voiceover text. Editing it updates captions and
  section cue timing on the next rebuild; `SCRIPT_TOKENS` and cue anchors are
  derived from the transcript automatically. On-screen headlines/chips live in
  `project/compositions/main/index.template.html` if copy changes.
- `project/audio/air_swell.wav` — section transition effect (Air Swell).
- `project/assets/` — logo and Inter font.
- `scripts/` — seed/fake-provider, screenshot capture, synth audio, rebuild.
- `.work/` and `out/` are gitignored scratch and artifacts.

The dashboard screenshots visibly contain the app version and current UI, and
the composition prints the package version on the first/last card. Always
rebuild before a release or docs deploy after UI/version changes.

See [`../systems/demo.md`](../systems/demo.md) for the durable system map and
release checklist.
