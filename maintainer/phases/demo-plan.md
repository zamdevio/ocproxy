# Demo recording plan (agent-driven, headless browser + vidagent post)

Not started. Plan for the `polish.md` §1 demo: instead of a human screen
recording, the agent drives a (head)less browser end-to-end, captures frames
and clips, and assembles the 60–90s video programmatically.

## Directory layout (all gitignored or temp — decided before build)

```
maintainer/temp/demo/
  scripts/            ← driver + assembly scripts (commit-worthy, moves to scripts/demo/ when proven)
  assets/             ← raw stills (PNG) from the browser pass
  video/              ← assembled clip(s) + intermediate segments (MP4)
```

Assets and video stay under `maintainer/temp/` until the final MP4 is chosen;
final deliverables are a release asset / docs-site file, never blobs in git
history.

## Pipeline, step by step

1. **Seed a throwaway home.** `scripts/demo/seed.ts` creates
   `OCPROXY_HOME=/tmp/ocproxy-demo-$$` with made-up names only
   (`demo-laptop`, `worker-1`, `https://worker.example.com`, `192.0.2.x`) and
   a **local fake provider** (a tiny OpenAI-compatible stub on a spare port)
   so no real key/account is ever on screen.
2. **Boot ocproxy on port 7411** (never touch the production 7410 instance),
   detached, with the demo home. Tear down afterwards.
3. **Drive the dashboard with the browser automation tools** (IDE browser or
   zenrows hosted browser) over the storyboard:
   - a. add provider (form, with the fake endpoint)
   - b. create API token (mint dialog, copy token)
   - c. Playground: pick model, send prompt, watch the stream finish
   - d. Inspector: open the request trace, parsed stream view
   - e. Token policies: set a rate limit / model rule
   - f. Overview: traffic chart with seeded data
   Each step: record a clipped screen segment (CDP screencast or per-step
   screenshots stitched) + at least one high-res still for docs screenshots.
4. **Assemble.** Stitch segments to 60–90s with `ffmpeg`
   (crossfade/trims, title cards per step, 24fps, muted track — narration is
   captions, not audio).
5. **Post-edit (optional) with vidagent.** If the rough cut needs polishing,
   feed it to the vidagent setup at `~/Tools/vidagent` (driven by the user's
   opencode CLI as its brain — the same pipeline that produced
   `C:\Users\abdizamed\Downloads\ocproxy_gateway_light.mp4`, reachable at
   `/mnt/c/Users/abdizamed/Downloads/ocproxy_gateway_light.mp4`). Rough cut
   goes in, polished cut comes out; keep both under `maintainer/temp/demo/video/`
   until the user picks one.
6. **Privacy pass.** Frame-by-frame check for usernames, hostnames, home
   paths, tailnet names, tunnel URLs, emails, browser tabs, notifications,
   terminal history (storyboard requirement from `polish.md`).
7. **Deliver.**
   - `README.md`: animated preview (GIF/WebM, ≤ a few MB) linking to the full video.
   - Docs home: muted looping `<video controls poster>` honoring
     `prefers-reduced-motion`, served from `apps/docs/public/` or a release asset.
   - Alt-text one-liner for screen readers.
8. **Cleanup.** Demo home, fake provider process, sandbox browser — deleted.
   `maintainer/temp/demo/` pruned to the chosen final cut + stills used by docs.

## Open items

- Fake provider stub: smallest viable OpenAI-compatible chat/completions
  responder with a fixed streamed reply (~30 lines, lives in demo scripts).
- Screencast capture method: CDP `Page.startScreencast` vs per-step
  screenshot stitching — decide when building step 3; whichever gives
  smoother motion wins.
- Whether the seed script grows a `--fake-provider` flag to boot the stub
  itself (preferred: one command starts everything for the recording).
