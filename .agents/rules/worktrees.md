# Worktrees and ports

Each worktree is set up by one idempotent script and gets its own ports and, when the
task needs a backend, its own Convex dev deployment.

## Setup

`bun run setup:worktree`:

- installs with `--frozen-lockfile`;
- symlinks the gitignored `.env` / `.env.local` files from the main worktree, except
  `packages/backend/.env.local`: the Convex CLI writes `CONVEX_DEPLOYMENT` there, and
  each worktree needs its own dev deployment. Editing a symlink edits the main
  worktree's file (`.agents/rules/env-and-secrets.md`);
- writes `.xolace/ports.json` and a `.xolace/setup-{running,done,failed}` marker.

`setup-running` names the PID of the run in progress. Another `setup:worktree` in the
same worktree waits for it (up to 15 minutes); a PID that no longer runs is cleared.
Before your own `bun install`, check the marker: wait while `setup-running` names a live
process, and read `setup-failed` for why the last run stopped.

## A Convex dev deployment, and stacking on a branch

When the task needs a backend or stacks on another branch:

```sh
bun run setup:worktree --convex new --base <branch>
```

- `--convex new` creates this worktree's dev deployment (`dev/<folder>-<hash>`,
  expires in 5 days, the most Convex allows; `--convex-expiration` shortens it), or
  makes a new one when the old one expired. `--convex <ref>` selects an existing dev
  deployment instead. A deployment another worktree uses is refused.
- Once this worktree has a deployment, each linked app env file that sets a
  `*CONVEX_URL` / `*CONVEX_SITE_URL` becomes a copy pointing at it. Other values in
  the copy stay as they were in main's file. A file that is already a copy changes
  only on a `--convex` run.
- Convex env vars are piped, unprinted, only into a deployment this worktree created,
  and never `TELEGRAM_BOT_TOKEN` or `EMAIL_TEST_MODE`. By default they come from the
  main worktree's dev deployment (its `packages/backend/.env.local`), and only while
  the target has none yet, so re-running `--convex new` fills an empty deployment but
  never overwrites. `--convex-env-from <dev deployment>` picks another source and
  copies over existing values (alone, it copies into the deployment you already
  have); `--convex-env-from none` copies nothing.
- The `ELEVENLABS_*` keys are not copied, and the run names the ones it skipped: with
  them set, every full reflection makes real, paid audio. For work that needs speech,
  music or talk, add `--with-voice`; on a deployment that already has env vars, add
  `--convex-env-from <dev deployment>` too.
- `--base` saves the branch to `.xolace/base`; `bun run check:changed` diffs against
  it. `--base none` clears it.

## Ports

Ports are stable per worktree path (main worktree = defaults):

| Service | Default | Worktree |
|---|---|---|
| web | 3001 | `3001 + 10·slot` |
| admin | 3002 | `3002 + 10·slot` |
| docs | 4000 | `4000 + 10·slot` |
| metro | 8081 | `8081 + 10·slot` |

Pass them explicitly; the dev scripts still hard-code the defaults:

```sh
bun run dev:web -- --port "$(jq -r .web .xolace/ports.json)"
bun run dev:mobile -- --port "$(jq -r .metro .xolace/ports.json)"
```

Desktop dev (`tauri dev`) still expects web on 3001; run it from one worktree at a
time.
