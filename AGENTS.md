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
| `.agents/` | | Topic rules (indexed under "Rules" below) and repo-owned skills |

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

## Ways to hurt yourself

- **Never** run `convex deploy`, an EAS build or update, the release or staging
  workflows, or anything against the prod or staging Convex deployments. Only the
  release, staging and PR-preview pipelines deploy (`.agents/rules/release.md`).
- **Never** run `convex dev` against a deployment you share. Each worktree gets its own
  dev deployment (`bun run setup:worktree --convex new`).
- **Never** commit secrets: `.env*` values, `google-services.json`,
  `GoogleService-Info.plist`, service-account / firebase-adminsdk JSON, deploy keys.
  Names go in `.env.example` / `.env.schema`; values go in EAS / Convex / Vercel env.
  See `.agents/rules/env-and-secrets.md`.
- **Never** kill processes by name pattern (`pkill node`, `killall bun`): other agents'
  dev servers and simulators run on this machine. Kill the PID you started, and scope
  argent's simulator stop to the `devices` you used: an unscoped stop kills other
  agents' sessions.
- **Never** run repo-wide checks while iterating (`turbo run test` with no filter,
  `bun run check-types`). Iterate with `bun run check:changed`.
- **Never** use `--no-verify` or skip hooks. Fix what the hook reports.
- **Never** delete a Convex function, field or argument a shipped app may still call.
  Deprecate it (see `packages/backend/AGENTS.md`).
- **Never** add a third-party skill without recording it in `skills-lock.json`. Keep
  agent context lean: no vendored docs dumps, no auto-generated rule blocks.
- Don't edit a symlinked env file in a worktree: it is the main worktree's file.

## Worktrees

Fresh worktree: `bun run setup:worktree` (idempotent). Add `--convex new` when the
task needs a backend, `--base <branch>` when it stacks on another branch.

## Verifying

Iterate with `bun run check:changed`: Biome on changed files, `check-types` for
affected packages and their dependents, and sibling tests, since the merge-base with
`origin/dev` (or `.xolace/base`).

## Convex contract

Every client calls one backend, so two rules bind every surface (the rest:
`.agents/rules/convex.md`):

- **Store-gap rule:** backend deploys before store review clears, so old app builds run
  against the new backend. Only additive changes: new functions, new optional args,
  widened arg types. Scheduled functions run the *current* code with *old* args.
  Deprecation steps: `packages/backend/AGENTS.md`.
- **Client imports:** clients reach the backend only through `@xolace/backend/api`
  (+ `dataModel`, `shared` and the allowlisted client-safe modules), never server-only
  code (`"use node"`, `ai/providers`, `jobs`). Only `apps/admin` imports `api.admin.*`.

## Rules

Read a rule file when your task reaches its trigger:

- **Writing or reviewing code:** `CODING_STANDARDS.md`.
- **Backend:** `.agents/rules/convex.md`, when you touch `packages/backend/convex` or
  a client's Convex calls.
- **Tests and proof:** `.agents/rules/testing.md`, when you write a test, run one test
  file, run the before-a-PR checks, or pick the evidence a PR needs.
- **Worktree setup:** `.agents/rules/worktrees.md`, before `--convex` / `--base`
  flags or starting a dev server (per-worktree ports).
- **Env vars:** `.agents/rules/env-and-secrets.md`, when you add, read or edit one.
- **PRs:** `.agents/rules/pull-requests.md`, when you write a PR body or merge,
  squash or rebase a PR.
- **Mobile dependencies:** `.agents/rules/expo-monorepo.md`, when you change them, Metro
  or EAS config.
- **Analytics:** `.agents/rules/analytics.md`, when you add or change a PostHog event.
- **Releases:** `.agents/rules/release.md`, when you need what ships where on merge.
- **Skills:** `.agents/README.md`, before you add or change an agent skill.

## Commits and PRs

- Conventional Commits (`feat(web): ...`, `fix(backend): ...`). One logical change per
  commit.
- Work on a branch; nothing lands on `main` or touches prod Convex without review.
- PR body: the template in `.github/pull_request_template.md`, filled per
  `.agents/rules/pull-requests.md`. Squash and merge is the default.

## Agent skills

### Issue tracker

GitHub Issues on `xolace-official/xolace`, via `gh`. See `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, label string = role name. See `docs/agents/triage-labels.md`.

### Domain docs

Single-context: one root `GLOSSARY.md` and `docs/adr/`. See `docs/agents/domain.md`.
