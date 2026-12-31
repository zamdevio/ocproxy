# Maintainer

Contributor-only docs. User docs: [`../README.md`](../README.md). Repo-root
entry point for agents: [`../AGENTS.md`](../AGENTS.md).

| Entry point | What it is |
|-------------|-----------|
| [`../AGENTS.md`](../AGENTS.md) | Repo orientation for coding agents — layout, commands, enforced conventions, environment cautions |
| [`HANDOFF.md`](./HANDOFF.md) | **Live work-state handoff.** Freshness-anchored to a commit hash; every session re-syncs it so the next context starts current |
| [`focus.md`](./focus.md) | Remaining work queue (stable view; the "Now" ordering lives in [`./phases/README.md`](./phases/README.md)) |
| [`shipped/README.md`](./shipped/README.md) | Receipts of completed work, one file per area |
| [`systems/`](./systems/) | Durable engineering maps per subsystem |
| [`agents/`](./agents/README.md) | Agent operating rules: architecture, hard constraints, git norms |
| [`phases/`](./phases/README.md) | Open phase designs + running defect/checklist lists |
| [`templates/`](./templates/README.md) | Doc skeletons for the above |

Division of labor: `HANDOFF.md` is the volatile "what just happened / what's
next" document and should be rewritten (not appended) at each session boundary;
`focus.md`, receipts, and systems maps are the slow-moving layer underneath it.
If `HANDOFF.md`'s anchor hash is behind recent commits, trust git and the
receipts over the handoff text, and re-sync it when your session ends.
