# Xolace

One repo for every Xolace client (mobile, web, desktop, CLI, internal admin) and the
docs site, all on **one Convex backend with Clerk auth**. bun 1.3.14 workspaces
(isolated linker) + Turborepo + Biome/Ultracite. Many people and agents work here at
once: stay inside your task, your worktree and your Convex dev deployment.

The mobile app, backend and internal admin are real (mobile and backend moved in
Phase 2). Web, desktop, CLI and docs are still placeholders until Phase 4. Plan and
decisions: `docs/plan/workspace-migration-plan.md`.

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
| `scripts/` | (root) | `check-changed.ts`, `setup-worktree.ts` |
| `.agents/rules/` | | Topic rules; index in `.agents/README.md` |

Each app/package has its own `AGENTS.md` with commands, boundaries and gotchas. Read it
before editing there.

**Layout rules.** Apps ship; packages are imported. An app never imports another app.
Clients reach the backend only through `@xolace/backend/api` (+ `dataModel`, + the
allowlisted client-safe modules). `packages/ui` is web-only; mobile keeps its own UI.
Put a dependency in the package that uses it; shared versions come from the root
`catalog:`. Don't create `packages/shared` until a second client needs the same code.

## Glossary

- **user**: a person using Xolace on any client. Identified by Clerk's
  `tokenIdentifier` (`iss|sub`); a token from another issuer is a different user.
- **admin**: Xolace staff with `role: "admin"` in Clerk `publicMetadata`, carried as a
  JWT claim. Checked in Convex, not just the admin UI.
- **agent**: an AI coding agent working in this repo (you). Not the product's AI
  features, which live in `packages/backend/convex/ai/`.
- **surface**: anything that ships: mobile, web, desktop, cli, admin, docs, plus the
  Convex contract itself.
- **deployment**: a Convex deployment unless said otherwise: `prod`, `staging`
  (the shared backend for `dev`), `preview`, a per-worktree `dev`, and the dedicated
  `e2e` one.
- **achievement**: one specific thing a user has done that Xolace recognizes (joined,
  a 10-day streak). Rewards showing up and trying things, never how much someone
  struggles. Not a streak **milestone**, which only drives savers.
- **badge**: the visual mark of exactly one achievement. No tiers; each rung of a
  ladder (5-, 10-, 20-day streak) is its own achievement with its own badge.
- **spark**: the points an achievement awards; sized by how much showing up it took,
  never by struggle. A user has **sparks earned** (lifetime, only grows) and a
  **spark balance** (what's left to spend, e.g. on a streak freeze). Earned only,
  never bought. Distinct from a **credit**, *ember*, *kindling*, and the vent's spark
  particles.
- **credit**: the one currency a user spends on features that cost Xolace per use
  (talk, making a piece). Each such feature has a price in credits. Credits
  are given or bought, never earned by showing up, and never convert to or from
  sparks. A user's **credit balance** is their allotted credits plus their purchased
  credits.
- **allotment**: the credits Xolace gives a user each month (the user's local
  calendar month): one size for free users, a larger one with Plus. Each month refills
  the user's **allotted credits** back up to the allotment; what was left does not
  carry over. Plus ending drops allotted credits to the free allotment. A new user's first allotment
  arrives at signup; there is no separate welcome grant. Allotted credits are spent
  before purchased ones.
- **purchased credits**: credits a user bought in a **credit pack**, claimed from a
  **gift**, or that Xolace staff granted them as goodwill. They never expire, survive Plus starting or ending,
  and belong to the Xolace account that holds them: they never move to another
  account and are forfeited when the account is deleted.
- **showed up** (a day): a local day on which the user did at least one thing that
  counts toward the streak. Several actions are still one day; a day a freeze or
  revive covered is not one. **Days showed up** is the lifetime total, gaps
  allowed, never resets. Same days as the **streak**, which counts them only in a
  row.
- **follow-up**: the check-in card Xolace keeps for a session that ended unresolved,
  from creation until it's answered, dismissed or expires.
- **answer**: a user's response to a follow-up (lighter, still with it, heavier),
  given in the app or on a channel. Dismissing a follow-up or letting it expire is
  not an answer.
- **outreach**: a message Xolace itself initiates to a user outside the app. Its
  reason is its **intent** (a nudge, a gentle return, a pattern nudge…). A message
  relaying something another person did (a chat message) is a notification, not
  outreach.
- **channel**: a place outreach can land: push, Telegram, email, later SMS and others. A user
  **links** a channel before Xolace may reach them there; signing up links email,
  since the address comes verified from the sign-in provider. Each channel is open to
  free users or only to Plus, and that can change at any time.
- **delivery**: one outreach landing, or failing to land, on one channel. One outreach
  can have several deliveries.
- **nudge**: an outreach a follow-up sends to invite the user back to its card.
  Gentle returns and pattern nudges are other intents, not nudges.
- **welcome**: the one outreach every user gets once, after signing up. Never sent
  twice, never to someone who signed up before it existed.
- **gist**: a weekly piece of mental-health reading that every subscriber gets in the
  same form. Drafted by AI, sent only once a person at Xolace approves it; a week
  with no approved gist sends nothing. Nothing in it is about the user. Opt-in.
- **recap**: an outreach summarizing one user's own week. It carries only
  showing-up facts (days showed up, streak, achievements, sparks), never what the
  user said, felt or struggled with. Opt-in. Not a gist, which is the same for
  everyone.
- **account notice**: a message about the user's account itself (data export ready,
  deletion confirmed, trial ending). Sent because something happened to the account,
  not to bring the user back, so it is not outreach and ignores outreach opt-outs.
- **letter**: a short, anonymous message of encouragement that one user (the
  **sender**) writes for a stranger, and Xolace chooses who receives it (the
  **recipient**, always someone who opted in to receive letters). A letter is
  **received** once Xolace places it with its recipient, whether or not they have
  read it (not "delivered": that is outreach's word). The recipient can
  **acknowledge** a letter once, without words, and never reply to it. Not a peer
  reflection (Xolace distils that from a user's own session) and not outreach (a
  person writes a letter, not Xolace). The push telling someone a letter reached them, or that
  theirs was received or acknowledged, is a notification.
- **peer reflection**: a short first-person line Xolace distils from one user's
  session or follow-up answer and, with their consent, adds anonymously to a shared
  pool that others feeling something similar are shown. The user it came from is
  its **contributor**; a contributor is never shown their own. Not a letter (a
  person writes that to a stranger, Xolace only distils a peer reflection).
  Avoid "echo", an early name for these.
- **offline**: the user's device has no internet: mobile data off or out of range,
  airplane mode, no Wi-Fi. Being offline means Xolace can't be reached either, but
  Xolace being unreachable while the device has internet is not being offline.
- **widget**: Xolace on the user's home screen or lock screen. It shows one
  **headline** and one **quick action**. Not a channel: what it shows is not outreach
  and has no delivery; removing the widget is the opt-out.
- **headline**: what a widget says right now. Either Xolace speaking first (a
  follow-up waiting, an unopened letter, a streak not yet kept today, a new
  achievement) or, when it has nothing to say, a showing-up fact. Avoid "prompt"
  and "nudge" for it.
- **quick action**: a widget's one-tap way into the app. Every widget has one, in
  every state; it follows the headline unless the widget is pinned.
- **pinned widget**: a widget the user set to always show one thing (a showing-up
  fact or today's quote), with a quick action they pick, instead of letting Xolace
  choose its headline. Not a pinned badge, which is a badge the user put on their
  profile row.
- **public surface**: anywhere someone other than the user may see what Xolace
  shows: widgets, the lock screen, notification previews. Telegram counts too, at
  a stricter bar, since its history outlives the lock screen. Not a **surface**
  (something that ships).
- **piece**: a piece of music a user had Xolace make for them, from a description
  and, if they want, lyrics (their own or ones Xolace drafted). It belongs to the
  user who made it (its **maker**), and no one else hears it unless the maker
  chooses to share it. It is theirs until they delete it or their account. Not a
  library track, though a piece its maker offers up may one day become one.
- **gift**: credits (in a credit pack's size) or one month of Plus that one user
  (the **giver**) buys new for someone else, never taken from what the giver already
  holds. It reaches that person however the giver chooses to send it, and becomes
  theirs once they **claim** it. The giver learns only whether it was claimed, never
  anything about the account that claimed it. A Plus month claimed by someone who
  already has Plus waits and starts when their Plus ends. A gift the giver is refunded
  for before it's claimed is cancelled. Not a letter (a gift has a price) and
  not a referral. A maker sending someone their piece is sharing it, not gifting it.
- **gift offer**: Xolace inviting a user, inside the app, to give a gift. It is never
  outreach and never shown to anyone under 18. Not a gift.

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

`check:changed` prints a timed summary and what only CI covers (builds, E2E, codegen
drift, evals). Tiers and commands: `.agents/rules/testing.md`.

**Proof in PRs.** Before reproducing a bug, pick the evidence it needs:
visual → before/after screenshots; timing or animation → a recording; logic → a test
that fails before the fix and passes after. State what the simulator **can't** prove:
microphone and voice, purchases, push, native auth sheets.

**Mobile on a simulator:** use the argent MCP tools. `describe` (or
`debugger-component-tree`) before every tap; never guess coordinates. Sign in with
`xolace://e2e-sign-in?reset=1&onboarded=1` (dev builds), never a person's account; E2E
tests and how to write them: `docs/testing/mobile-e2e.md`. Stop the
simulator sessions you started when done (scope the stop to your devices; an unscoped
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
- `for...of`, `?.`/`??`, `const`; always `await`; throw `Error` objects.
- React: function components, hooks at top level, full deps, stable `key`s, no
  components defined inside components, `ref` as a prop.
- **React Compiler is on**: no `useMemo`/`useCallback`/`memo()` for performance
  (exceptions listed in code-style.md).
- Colocate by feature; no new files in horizontal dirs (`hooks/`, `services/`,
  `types/`); no barrel files.
- No `console.log`/`debugger` in shipped code. Accessible, semantic markup.

## Commits and PRs

- Conventional Commits (`feat(web): ...`, `fix(backend): ...`). One logical change per
  commit.
- Work on a branch; nothing lands on `main` or touches prod Convex without review.
- PR body: the template in `.github/pull_request_template.md` (Problem / Change /
  Surfaces touched / Merge danger / Verification / Model & harness). How to fill it:
  `.agents/rules/pull-requests.md`.
- Issues live in GitHub Issues; use `gh`.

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

Single-context: one root `GLOSSARY.md` (for now, the Glossary section above) and
`docs/adr/`. See `docs/agents/domain.md`.
