# Xolace

One repo for every Xolace client (mobile, web, desktop, CLI, internal admin) and the
docs site, all on **one Convex backend with Clerk auth**. Many people and agents work
here at once: stay inside your task, your worktree and your Convex dev deployment.

Web, desktop, CLI and docs are still placeholders until Phase 4. Plan and decisions:
`docs/plan/workspace-migration-plan.md`.

## Repo map

| Path | Package | What it is |
|---|---|---|
| `apps/mobile` | `@xolace/mobile` | Expo (SDK 58) app for iOS/Android; EAS builds and OTA |
| `apps/web` | `@xolace/web` | User-facing Next.js app. Server build on Vercel; static export (`TAURI_BUILD=1`) for desktop |
| `apps/admin` | `@xolace/admin` | Internal dashboard, Next.js, own Vercel project. Never bundled into web/desktop |
| `apps/desktop` | `@xolace/desktop` | Tauri shell only (`src-tauri/`); loads `apps/web`'s static build |
| `apps/cli` | `@xolace/cli` | OpenTUI terminal client on Bun |
| `apps/docs` | `@xolace/docs` | fumadocs site |
| `packages/backend` | `@xolace/backend` | Convex functions, schema, auth config; the contract every client uses |
| `packages/ui` | `@xolace/ui` | Web-only shadcn components shared by web + admin |
| `packages/config` | `@xolace/config` | Shared tsconfig bases |
| `.agents/rules/` | | Topic rules; index in `.agents/README.md` |

Each app/package has its own `AGENTS.md` with commands, boundaries and gotchas. Read it
before editing there.

**Layout rules.** Apps ship; packages are imported. An app never imports another app.
`packages/ui` is web-only; mobile keeps its own UI. Put a dependency in the package
that uses it; shared versions come from the root `catalog:`. Don't create
`packages/shared` until a second client needs the same code.

## Glossary

`GLOSSARY.md` pins words that mean one thing here: user, admin, agent, surface,
deployment, spark, credit, outreach, letter, piece, gift and more. Read it before you
name a domain concept in code, copy, an issue, a PR or a test, and use its term
exactly.

## Hit every surface

When you change behavior, walk this list and say in the PR which ones you checked:

- [ ] **Convex contract**: schema and function args/returns. Shipped mobile binaries
      keep calling the old API for weeks (see "store-gap rule" below). Additive only.
- [ ] **mobile**: Expo app; also its offline/loading states and both platforms.
- [ ] **web**: server build on Vercel; Clerk middleware and server components available.
- [ ] **desktop**: the *static* export of web. No server components with dynamic data,
      no route handlers, no Clerk server features, no middleware. Guard with
      `TAURI_BUILD`.
- [ ] **admin**: needs its own view or permission? Admin-only functions go in
      `convex/admin/*`.
- [ ] **cli**: does the TUI expose this? Bun runtime, no DOM.
- [ ] **docs**: user-visible behavior or setup changed? Update `apps/docs` or the
      relevant `AGENTS.md`.

## Releases

- Push to `dev` → `staging.yml`: staging Convex deploy (+ preview OTA if
  `STAGING_MOBILE_OTA` is on). Vercel Previews of web/admin use staging.
- Push to `main` → `release.yml`: prod Convex first, then the EAS release and the
  web/admin deploy hooks.
- Agents never run deploys, EAS builds or updates, or these workflows. Setup:
  `docs/setup/release.md`, `docs/setup/staging.md`.

## Ways to hurt yourself

- **Never** run `convex deploy`, or anything against the prod or staging Convex
  deployments. Only the release, staging and PR-preview pipelines deploy.
- **Never** run `convex dev` against a deployment you share. Each worktree gets its own
  dev deployment (`bun run setup:worktree --convex new`, below).
- **Never** commit secrets: `.env*` values, `google-services.json`,
  `GoogleService-Info.plist`, service-account / firebase-adminsdk JSON, deploy keys.
  Names go in `.env.example` / `.env.schema`; values go in EAS / Convex / Vercel env.
  See `.agents/rules/env-and-secrets.md`.
- **Never** kill processes by name pattern (`pkill node`, `killall bun`): other agents'
  dev servers and simulators run on this machine. Kill the PID you started.
- **Never** run repo-wide checks while iterating (`turbo run test` with no filter,
  `bun run check-types`). Use `bun run check:changed`.
- **Never** use `--no-verify` or skip hooks. Fix what the hook reports.
- **Never** delete a Convex function, field or argument a shipped app may still call.
  Deprecate it (see `packages/backend/AGENTS.md`).
- **Never** add a third-party skill without recording it in `skills-lock.json`. Keep
  agent context lean: no vendored docs dumps, no auto-generated rule blocks.
- Don't edit a symlinked env file in a worktree: it is the main worktree's file.

## Worktrees and ports

Fresh worktree: `bun run setup:worktree` (idempotent). It installs with
`--frozen-lockfile`, symlinks gitignored `.env`/`.env.local` files from the main
worktree (except the backend's `.env.local`, which the Convex CLI owns), and writes
`.xolace/ports.json` plus `.xolace/setup-{running,done,failed}` markers.

When the task needs a backend or stacks on another branch:

```sh
bun run setup:worktree --convex new --base <branch>
```

- `--convex new` creates this worktree's dev deployment (`dev/<folder>-<hash>`,
  expires in 5 days, the most Convex allows; `--convex-expiration` shortens it), or
  makes a new one when the old one expired. `--convex <ref>` selects an existing dev
  deployment instead. App env files with a `*CONVEX_URL` become copies pointing at
  it. Deployments another worktree uses are refused.
- Convex env vars are copied only into a deployment this worktree created, never
  `TELEGRAM_BOT_TOKEN` or `EMAIL_TEST_MODE`. By default they come from the main
  worktree's dev deployment (its `packages/backend/.env.local`), and only while the
  target has none yet, so re-running `--convex new` fills an empty deployment but
  never overwrites. `--convex-env-from <dev deployment>` picks another source and
  copies over existing values (alone, it copies into the deployment you already
  have); `--convex-env-from none` copies nothing.
- `--base` saves the branch to `.xolace/base`; `check:changed` diffs against it.
  `--base none` clears it.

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

Desktop dev (`tauri dev`) still expects web on 3001; run it from one worktree at a time.

## Verifying

| When | Run |
|---|---|
| Iterating | `bun run check:changed` (Biome on changed files, `check-types` for affected packages and dependents, sibling tests) since the merge-base with `origin/dev` (or `.xolace/base`). `--base <ref>` to compare elsewhere, `--list` to dry-run |
| One test file | `bunx vitest run <file>` inside the package, or `bunx turbo run test -F <pkg> -- <file>`; root scripts: `bun test scripts/` |
| Before a PR | `bunx turbo run check-types lint test`, `bun run check` and `bun run knip` (unused files, exports and dependencies; mobile only for now) |

Tiers and commands: `.agents/rules/testing.md`.

**Proof in PRs.** Before reproducing a bug, pick the evidence it needs:
visual → before/after screenshots; timing or animation → a recording; logic → a test
that fails before the fix and passes after. State what the simulator **can't** prove:
microphone and voice, purchases, push, native auth sheets.

**Mobile on a simulator:** use the argent MCP tools. Sign in with
`xolace://e2e-sign-in?reset=1&onboarded=1` (dev builds), never a person's account;
E2E tests and how to write them: `docs/testing/mobile-e2e.md`. Stop the simulator
sessions you started when done (scope the stop to your devices; an unscoped
stop kills other agents' sessions).

## Convex in one screen

Full rules: `.agents/rules/convex.md` and `packages/backend/AGENTS.md`.

- Functions live in domain folders (`convex/<feature>/`), not one flat directory.
- Validators on **every** `args` and `returns`. `internal*` for anything not called by a
  client.
- Query with `.withIndex(...)`, never `.filter(...)` on a table scan.
- Auth through the shared helper (`requireAuth`), never ad-hoc identity checks.
- Admin functions only in `convex/admin/*`, built with `adminQuery` / `adminMutation` /
  `adminAction`. Clients other than `apps/admin` never import `api.admin.*`.
- Clients import only `@xolace/backend/api` (+ `dataModel`, `shared` and allowlisted
  client-safe modules). Never server-only code (`"use node"`, `ai/providers`, `jobs`).
- **Store-gap rule:** backend deploys before store review clears, so old app builds run
  against the new backend. Only additive changes: new functions, new optional args,
  widened arg types. Scheduled functions run the *current* code with *old* args.

## Coding standards

Ultracite/Biome enforces the mechanics: run `bun run fix`. Full rules:
`.agents/rules/code-style.md`. The ones that bite most:

- `unknown` over `any`; narrow instead of asserting; named constants, no magic numbers.
- **React Compiler is on**: no `useMemo`/`useCallback`/`memo()` for performance
  (exceptions listed in code-style.md).
- Colocate by feature; no new files in horizontal dirs (`hooks/`, `services/`,
  `types/`); no barrel files.
- No `console.log`/`debugger` in shipped code.

## Commits and PRs

- Conventional Commits (`feat(web): ...`, `fix(backend): ...`). One logical change per
  commit.
- Work on a branch; nothing lands on `main` or touches prod Convex without review.
- PR body: the template in `.github/pull_request_template.md` (Problem / Change /
  Surfaces touched / Merge danger / Verification / Model & harness). How to fill it:
  `.agents/rules/pull-requests.md`.

### Merging a PR

| Button | Use for | Lands as |
|---|---|---|
| **Squash and merge** (default) | Most PRs: one logical change, even with fix-up commits on the branch | One commit titled like the PR, e.g. `chore(mobile): bump uniwind to 1.12.2 (#615)` |
| **Create a merge commit** | Big PRs whose commits each stand alone (a migration done in steps), and `dev` → `main` releases | Every branch commit plus a merge commit; keeps the steps and the branch link |
| **Rebase and merge** | Rarely: a few clean, independent commits you want without a merge commit | The commits replayed onto the base, with new hashes |

- The PR title becomes the squash commit title, so it must be a Conventional Commit
  (the PR title check enforces it).
- After a squash, the branch's commits aren't on `dev`. A branch cut from it must drop
  them: `git rebase --onto origin/dev <last-squashed-commit>`.
- Stacked or overlapping PRs (same `package.json` / `bun.lock`): merge in order, then
  rebase the next one. On a `bun.lock` conflict take the base's lockfile and re-run
  `bun install`; never hand-merge it. After force-pushing a rebase, check the PR
  still has its approval: the `dev` ruleset can ask for a new one after a push.

## Agent skills

### Issue tracker

GitHub Issues on `xolace-official/xolace`, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles (`needs-triage`, `needs-info`, `ready-for-agent`,
`ready-for-human`, `wontfix`), label string = role name. See
`docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
