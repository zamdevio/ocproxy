# Phase — Public surface polish (proposed)

**Status: PROPOSED 2026-12-29.** Make the repo, the docs site, and the install path
clear and trustworthy for someone seeing ocproxy for the first time. Record the demo
after the blocker fixes in [`bugs.md`](./bugs.md), the provider rename in
[`checklist.md`](./checklist.md), and the [`console.md`](../shipped/console.md) pass, so the
footage and the commands match what ships.

## Goal

A newcomer understands what ocproxy does within a few seconds, sees it working, installs
it from a script they can read first, and gets a first request through without guessing.

## 1. Demo recording

One short recording of ocproxy in action, used on both `README.md` and the docs home
page.

### Demo data

- Record against a throwaway `OCPROXY_HOME` filled by a committed seed script
  (`scripts/demo/seed.ts`). Never use a copy of a real home.
- Use made-up names only: `demo-laptop`, `worker-1`, `editor`, `ci-bot`,
  `https://worker.example.com`, `192.0.2.x` addresses.
- Serve traffic from a local fake provider so no real API key or account is involved.
- Tokens shown on screen are generated for the recording and thrown away with the home.
- Before publishing, check every frame for usernames, hostnames, home paths, tailnet
  names, tunnel URLs, emails, browser tabs, notifications, and terminal history.
- The same seed can drive screenshots for the docs pages.

### Storyboard (60–90 seconds)

1. Add a provider and create an API token.
2. Send a request from Playground and watch it stream.
3. Open the request in Inspector.
4. Set a rate limit or model rule on the token.
5. Show Overview with traffic from the seeded data.

### Delivery

- `README.md`: a GitHub-hosted video or an animated preview that links to the full
  recording. Keep large video files out of the git history.
- Docs site: a muted, looping `<video>` with a poster image and controls, served from
  `apps/docs/public/` or a release asset. Respect `prefers-reduced-motion`.
- Add a one-line text description for screen readers.
- Re-record when the dashboard changes noticeably.

## 2. README

Rewrite `README.md` around the path a new user takes. The same file is copied into the
npm package by `apps/cli/scripts/build.ts`, so relative links must also work on npm.

Proposed order:

1. Name, one-sentence pitch, and the demo.
2. What it does, in a short feature list.
3. Install, with the recommended method first.
4. Quick start that ends with a working request.
5. Connect a client (Cursor, Claude Code, OpenAI SDK, Gemini SDK).
6. Dashboard.
7. Links to the guides for mesh, exposure, backup, and service.
8. Update and uninstall.
9. Development.
10. Disclaimer and license.

Fixes to make along the way:

- [ ] `ocproxy doctor` and `ocproxy pair` only print help now. Use `doctor check` and
      `pair start` everywhere, including `docs/install.md`, `docs/dashboard.md`,
      `docs/guides/pairing.md`, `docs/guides/exposure.md`, `docs/endpoints.md`, and
      `llms-full.txt`.
- [ ] Say that Bun is needed only for the npm and source installs.
- [ ] Quick start: let `token add` generate the secret instead of showing a
      hand-written one, drop `--protocol`, include the probe step if BUG-026 leaves it
      required, and finish with a `curl` request that shows the expected output.
- [ ] Document protocol translation. No user doc mentions it today.
- [ ] Replace "Client tokens", "Cloudflared" page, "Scan/paste", and the "default token"
      wording with the current names.
- [ ] Move internal details (expgov, mesh cooldown internals) to `maintainer/` or the
      guides.
- [ ] Trim the badge row to the ones a user cares about, such as release, license, and CI.
- [ ] Add uninstall steps and a short troubleshooting section.
- [ ] Update the CORS paragraph once BUG-003 is fixed.

## 3. Docs site (`apps/docs/`)

`docs/*.md` stays the source; `apps/docs/scripts/sync.js` mirrors it into the site.

- [ ] Put the demo on the home page (`apps/docs/index.md`) and refresh the hero and
      feature cards.
- [ ] Add `guides/nodes.md` and `guides/playground.md` to the sidebar in
      `apps/docs/.vitepress/config.mts`. They are built but not listed.
- [ ] Add a quick start page and guides for providers, protocol translation, and
      connecting clients.
- [ ] Add Pairing and Config to `docs/dashboard.md`.
- [ ] `docs/cli.md`: drop the line calling backup future work and add the probe command.
- [ ] `docs/endpoints.md`: match the local-only rules and the failover behavior.
- [ ] Add screenshots from the demo seed to the dashboard and guide pages.
- [ ] Match the site theme to the console tokens in [`console.md`](../shipped/console.md).
- [ ] Use a PNG social preview image; most platforms ignore the SVG `og:image`.
- [ ] Add edit-on-GitHub links that point at `docs/`.
- [ ] Generate `llms.txt` and `llms-full.txt` from `docs/` so they stop drifting.
- [ ] Build the docs site in CI and fail on broken links.
- [ ] Add a test that checks commands shown in `README.md` and `docs/` exist in the CLI
      registry.

## 4. Install scripts you can read first

Replace the `curl … | bash` and `irm … | iex` instructions with a download, read, and
run flow.

Linux and macOS:

```bash
curl -fsSLO https://raw.githubusercontent.com/zamdevio/ocproxy/<tag>/scripts/install.sh
less install.sh
bash install.sh
```

Windows PowerShell:

```powershell
Invoke-WebRequest https://raw.githubusercontent.com/zamdevio/ocproxy/<tag>/scripts/install.ps1 -OutFile install.ps1
notepad install.ps1
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

Options become plain arguments: `bash install.sh --yes` and
`.\install.ps1 -BinDir …`.

- [ ] Update every place that shows the old commands: `README.md`, `docs/install.md`,
      `apps/docs/public/llms-full.txt`, `scripts/release/notes.mjs`, and the Windows hint
      in `scripts/install.sh`.
- [ ] Pin the script URL to a release tag instead of `main`. Attach `install.sh` and
      `install.ps1` to each GitHub release and include them in `SHA256SUMS`.
- [ ] Let the installers take a version (`--version`, `-Version`) and default to the tag
      they were released with.
- [ ] Add a `--dry-run` / `-WhatIf` mode that prints what would be downloaded and written.
- [ ] Add a short header comment to each script listing what it downloads, where it
      writes, and how it changes `PATH`.
- [ ] Document a manual install from the release archive with a checksum check.
- [ ] Check whether `Invoke-WebRequest` marks the file as downloaded from the internet
      on supported PowerShell versions, and document the working command.
- [ ] Add a CI check that fails when a pipe-to-shell install command comes back.

## 5. Repo and package

- [ ] Update the npm description in `apps/cli/package.json` and add keywords.
- [ ] Add `CONTRIBUTING.md`, `SECURITY.md`, and issue templates under `.github/`.
- [ ] Set the GitHub description, topics, and social preview.
- [ ] Rename `apps/docs/public/opencode.svg` to an ocproxy name and use one mark across
      the dashboard, docs, and README.

## Done when

- The demo is on `README.md` and the docs home page, recorded from the seed data.
- A fresh install following only the README reaches a successful request on Linux and
  Windows.
- No public doc tells users to pipe a script into a shell.
- Every docs page is reachable from the sidebar and the docs build passes in CI.
- A receipt is added to [`../shipped/README.md`](../shipped/README.md).
