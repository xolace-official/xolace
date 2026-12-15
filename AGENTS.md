# Xolace

Every Xolace client (mobile, web, desktop, CLI, internal admin) and the docs site, on
**one Convex backend with Clerk auth**. Many people and agents work here at once: stay
inside your task, your worktree and your Convex dev deployment.

## Repo map

Packages are `@xolace/<folder>`; each has an `AGENTS.md` to read before editing there.

- `apps/mobile`: Expo app for iOS and Android; EAS builds and OTA.
- `apps/web`: Next.js; server build on Vercel, static export (`TAURI_BUILD=1`) for desktop.
- `apps/admin`: internal Next.js dashboard, own Vercel project; never in web or desktop.
- `apps/desktop`: Tauri shell around web's static export.
- `apps/cli` (OpenTUI on Bun), `apps/docs` (fumadocs), `packages/config` (tsconfig bases).
- `packages/backend`: Convex functions, schema, auth config; the contract every client calls.
- `packages/ui`: web-only shadcn components for web and admin; mobile keeps its own UI.

An app imports no other app; clients reach the backend only through `@xolace/backend/api`
and the allowlisted client-safe modules. Dependencies go in the package that uses them
(shared versions: root `catalog:`); `packages/shared` waits for a second client to need it.

## Guardrails

- **Pipelines deploy, never agents**: no `convex deploy`, EAS build or update, release
  tag, run of the release or staging workflows, or command against prod or staging Convex.
- **Own dev deployment**: `convex dev` only against this worktree's, never a shared one.
- **Store-gap**: shipped apps call the new backend for weeks, so Convex changes stay
  additive and what they may call is deprecated, never deleted (`packages/backend/AGENTS.md`).
- **Names, not values**: commit env var names, never a secret (`.env*` values, Firebase/Google
  service files, deploy keys). Worktree env files link to main's: copy one before editing.
- **Kill only the PID you started**, never by name pattern (`pkill node`): other agents'
  servers and simulators share this machine.
- **Iterate** with `bun run check:changed`; repo-wide checks (`check-types`) wait for the PR.
- **Hooks run**: fix what they report; never `--no-verify` or skip them.
- **Commits**: Conventional Commits, one logical change each, on a branch off `dev`; PR
  body from `.github/pull_request_template.md`. Nothing reaches `main` unreviewed.

## Hit every surface

For a behavior change, tick each one you checked under the PR's "Surfaces touched":

- [ ] **Convex contract**: schema, args and returns changed additively (*store-gap*).
- [ ] **mobile**: works on iOS and Android, offline and loading states included.
- [ ] **web**: works in the Vercel server build.
- [ ] **desktop**: works in web's static export (limits: `apps/web/AGENTS.md`).
- [ ] **admin**: has the view or permission it needs; admin functions in `convex/admin/*`.
- [ ] **cli**: the TUI exposes it where it should (Bun runtime, no DOM).
- [ ] **docs**: the new behavior has one home: a comment on the code for how a feature
  works; a doc a pointer reaches (`apps/docs`, `docs/setup`, `docs/adr`, `.agents/rules`)
  for setup and decisions; an `AGENTS.md` line only for a gotcha no file shows. Lines it
  made stale are gone.

## Read when

- **Glossary** (`GLOSSARY.md`): naming a domain concept anywhere; use its exact term.
- **Code** (`CODING_STANDARDS.md`): writing or reviewing code.
- **Convex** (`.agents/rules/convex.md`): backend code, or a client's Convex calls.
- **Tests** (`.agents/rules/testing.md`): writing or running tests, pre-PR checks, PR evidence.
- **Worktrees** (`.agents/rules/worktrees.md`): a fresh worktree (`bun run setup:worktree`),
  or one that needs a backend, a base branch or dev server ports.
- **Env** (`.agents/rules/env-and-secrets.md`): adding, reading or editing a variable.
- **PRs** (`.agents/rules/pull-requests.md`): writing a PR body, or merging one.
- **Expo** (`.agents/rules/expo-monorepo.md`): changing mobile dependencies, Metro or EAS.
- **Analytics** (`.agents/rules/analytics.md`): adding or changing a PostHog event.
- **Releases** (`.agents/rules/release.md`): what ships where on merge.
- **Skills** (`.agents/README.md`): adding or changing an agent skill or rule file.
- **Decisions** (`docs/adr/`, `docs/plan/`): changing an area an ADR or plan covers, or
  building out a placeholder (web, desktop, CLI and docs until Phase 4).

## Agent skills

### Issue tracker

GitHub Issues on `xolace-official/xolace`, via `gh`: `docs/agents/issue-tracker.md`.

### Triage labels

The five default roles, label string = role name: `docs/agents/triage-labels.md`.

### Domain docs

Single-context: `docs/agents/domain.md`.
