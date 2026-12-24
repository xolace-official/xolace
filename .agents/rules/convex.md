# Convex

One Convex backend (`packages/backend/convex`) serves mobile, web, admin, desktop and
the CLI. Package-level commands and the store-gap rule: `packages/backend/AGENTS.md`.

## Deployments

| Deployment | Who touches it |
|---|---|
| prod | `release.yml` on push to `main` only. Never by hand, never by an agent |
| staging | `staging.yml` on push to `dev` only; Vercel Previews of web/admin read it |
| preview (`pr-<n>`) | `pr-preview.yml`, for a PR labelled `preview-backend` |
| dev (one per worktree) | you, through `convex dev` in your worktree (`.agents/rules/worktrees.md`) |
| e2e | E2E runs only; test-only functions refuse to run unless `E2E_ENABLED=1` |

Topology and deploy keys: `packages/backend/AGENTS.md`, "Deploy topology".

Never share a dev deployment between worktrees: two `convex dev` processes overwrite
each other's functions. Never run `convex env set` / `convex import` / `convex run`
against prod or staging.

## Functions

- Read `convex/_generated/ai/guidelines.md` when present: it overrides training data
  on Convex APIs.
- Object syntax with validators on every `args` **and** `returns`
  (`returns: v.null()` when nothing comes back).
- `query` / `mutation` / `action` only for what clients call; everything else is
  `internalQuery` / `internalMutation` / `internalAction`, referenced via `internal.*`.
- Domain folders, not one flat directory: `convex/<feature>/<fn>.ts`, tests beside
  them. File names are
  camelCase or kebab-case (Biome enforces it).
- Some older modules still sit flat in `convex/`. When you substantially change one,
  move that domain into its folder in the same branch, following #778: a public
  function keeps a deprecated one-line wrapper at its old path until shipped apps
  stop calling it. Don't move modules you aren't otherwise changing.
- Actions don't touch `ctx.db`; they call internal queries/mutations. Put `"use node"`
  only in files that need Node APIs, and never import those from client code.
- Keep each mutation's transaction small; batch large work with the scheduler.
- Queries don't read the clock (`Date.now()`, `new Date()`): the
  `no-date-now-in-query` Biome plugin fails them. A public query takes
  `now: queryNowArg` (`convex/lib/queryClock.ts`) and reads `clientNow(args.now)`;
  mobile passes `useQueryNow(step)` (or `queryNow(step)` for a one-shot
  `convex.query`), rounded so its args change only when the answer should and
  never before local midnight. Subscribe with `useStableQuery`, so the last answer
  stays up while the next hour's loads, except for a read keyed by an id that can
  change under an open screen (it would show the last id's answer). An internal query takes `now` from the
  action that calls it. A day the thing happened on comes from its own time, not
  `now`. A count that warns before the server deletes something can't trust the
  phone's clock: an action reads the time and passes it in
  (`privacy/retention.previewRetention`). The plugin sees only a query's own
  body, so a helper a query reaches takes `now` as a required parameter, never a
  `Date.now()` default; a mutation or action caller passes its own clock. A
  paginated query's `now` holds still across pages: a day's step
  (`useQueryNow(DAY_MS)`), or `useQueryUtcDay()` when the server buckets by the
  UTC day; page it with `useStablePaginatedQuery`. A `now` that decides what a
  query lets the caller see (the free timeline's window) goes through `gateNow`,
  so a client can't widen it by sending an old one. What
  mustn't show before its time goes by `serverNow()`, and `now` only re-runs it.

## Data access

- Read with `.withIndex("by_x", (q) => q.eq(...))`. Don't `.filter()` a table scan;
  add an index to the table in its feature's `tables.ts` instead. `.collect()` only on
  bounded results; paginate or `.take(n)` otherwise.
- `.take(n)` before a JS filter cuts rows the filter would keep: filter in the index
  range, or page until n rows survive (`CODING_STANDARDS.md`, "Bugs review keeps
  catching").
- Schema changes are additive. Existing documents must always validate. New fields
  start optional; backfill with a migration before tightening.

## Auth

- Users are keyed by `identity.tokenIdentifier` (`iss|sub`, `by_token` index). Every
  client must present Clerk-issued tokens or the same person becomes a new user.
- Resolve the caller with the shared helpers in `convex/lib/auth.ts` (`requireAuth()`,
  `requireSessionOwnership()`), never by trusting a `userId` argument. Check ownership on every document you read or
  write on a user's behalf.
- Admin: functions in `convex/admin/*` only, built with `adminQuery` /
  `adminMutation` / `adminAction` (they check the `role` claim and throw). Only
  `apps/admin` imports `api.admin.*`; `tools/biome/no-admin-api.grit` fails the
  import in web, mobile, cli, docs and `packages/ui`.

## Client imports

- Clients import only `@xolace/backend/api`, `@xolace/backend/dataModel` and
  `@xolace/backend/shared` (`convex/lib/shared.ts`: shared limits, error codes and
  pure helpers; no runtime imports, no env, which `lib/shared.test.ts` enforces).
  Put a value both sides need there, not in a client copy. A shipped binary keeps
  the value it was built with, so changing one is a store-gap change: say in the PR
  which way it may move.
- `@xolace/backend/convex/*` is a temporary bridge for the mobile move (lint refuses it
  in every other app); only
  `_generated` and the client-safe modules listed in
  `apps/mobile/src/features/backend-imports.ts`. Never `"use node"` files,
  `process.env`, `ai/providers`, `jobs` or `lib/elevenLabsVoices.ts`, directly or
  through a runtime import; mobile's import-graph test fails on either. Type imports
  are fine: Metro drops them.
- A refusal the client reacts to is a `ConvexError({ code, message })` with a code
  from `ERROR_CODES`. A plain `Error` reaches a production client as "Server Error".
  Keep the old text in `message` for clients that still match on it.
  One exception: a refusal that must keep a rate-limit try it counted (a wrong
  guess at a gift code, `gifts/claim.ts`) is returned as `{ ok: false, code }`,
  since a throw rolls the count back.

## AI

All model calls live under `convex/ai/`. Features take the session's Understanding
(`internal.understanding.getUnderstanding`) and Memory as input instead of calling a
model to re-derive them; a new model call needs genuinely new signal (a new modality
or artifact type). Changes under `convex/ai/**` trigger the live eval gates in CI.

## Tests

`convex-test` on the edge-runtime vitest environment, beside the code. Security suite
expectations: one user can't read/modify another's data (`withIdentity`), anonymous
HTTP calls get 401 (except the website's public reads, which answer only their
allow-listed fields: `library/preview.ts`), `api.admin.*` rejects
non-admins, quota/idempotent mutations survive concurrent calls
(`Promise.allSettled`).
