# @xolace/backend

The single Convex backend for every client: schema, queries/mutations/actions, crons,
HTTP routes, Clerk auth config. Its generated API is **the contract** that shipped
mobile binaries, web, admin, desktop and the CLI all call. How to write functions,
read data, check auth and what clients may import: `.agents/rules/convex.md`.

## Commands

- Own dev deployment (once per worktree): `bun run setup:worktree --convex new`
  from the root (flags: `.agents/rules/worktrees.md`).
- Dev sync: `bun run dev:server` from the root (`convex dev`, against *your* dev
  deployment only).
- Typecheck: `bun run check-types` here (incremental: a no-change rerun takes seconds;
  `rm -rf node_modules/.cache/tsc` forces a cold one).
- Tests: `bun run test` here. Live evals spend Anthropic credits and run only on
  request: `.agents/rules/testing.md`, "Live evals".

## Deploy topology

Only CI deploys Convex: what each push or label ships is the table in
`.agents/rules/release.md`; setup, deployment names and keys are in
`docs/setup/release.md`, `staging.md` and `pr-previews.md`.

- Each `CONVEX_DEPLOY_KEY` is a secret of its GitHub environment (`production` /
  `staging`) and nowhere else: not Vercel, EAS or a local `.env`.
- Staging uses the Clerk dev instance, so test accounts work there.

## Public surface

What clients may import, and how a refusal reaches them: `.agents/rules/convex.md`,
"Client imports". Beyond that:

- A value moved into `convex/lib/shared.ts` stays importable from its owning server
  module under its old name, as an alias; `lib/shared.test.ts` snapshots the values.
- The marketing site reads server-side, with no one signed in. A new public read
  follows its two routes in `http.ts` (`library/preview.ts`, `gifts/lookup.ts`): the
  route calls an internal function whose `returns` validator is the allow-list.

## Store-gap rule (backward compatibility)

The backend deploys before app-store review clears, so the *old* app runs against the
*new* backend for days or weeks. Every change is additive.

- Safe: new tables, new functions, new optional args, making an arg optional,
  widening an arg to a union that still accepts the old type.
- Behavior changes must stay acceptable to a client sending the old args.
- Scheduled functions run the *currently deployed* code with the args they were
  scheduled with; keep accepting those.
- Never delete a function, field or arg the minimum supported app may call. Mark it:
  JSDoc `@deprecated` plus
  `// DEPRECATED(remove-after: app >= X.Y.Z): <reason + replacement>`, and add a line
  to `packages/backend/DEPRECATIONS.md`. Read that ledger before removing anything.
  Delete only once the minimum supported store version no longer references it.

## Gotchas

Read a module before changing it. This list holds only what no single file shows.

- Codegen: never hand-edit `convex/_generated`. Regenerate it here with
  `bun run codegen --local` (your dev deployment, else a throwaway local backend) and
  commit it with the code. Claude Code agents can hand this to the `convex-codegen` subagent,
  which also lists the modules the change adds and removes. A merge where both sides
  added modules resolves `api.d.ts` by itself (`scripts/merge-convex-api.ts`); if it
  still conflicts, regenerate rather than pick lines.
- Every `users.getOrCreate` sign-up (so every `asNewUser`) schedules the welcome 30
  minutes on. A test that moves the clock past that and counts outreach calls
  `cancelWelcome` (`test/fixtures.helpers.ts`) unless the welcome is what it tests.
- Personal memory (`convex/memory/`):
  - Every reader goes through the memory gate (`memory/gate.ts`);
    `memory/boundary.test.ts` fails on a new way around it.
  - Every memory save rechecks erasure: a wipe since the read (`readAt`) or a session
    gone since keeps nothing.
  - Every reader that blocks by the do-not-record list reads all of it through
    `doNotRecordOf`, and every model or embedding call records through
    `recordMemoryCost` with a feature in `memory/costPrices.ts`:
    `memory/costBoundary.test.ts` checks both in `convex/memory/`.
  - Tests register both components (`batchWorkerTest`, `workpoolTest` as
    `"memoryWork"`) and mock the model reply.
  - Backfills and one-off runs (`memory/backfill.ts`, `memory/purge.ts`) are run by
    hand, never on deploy, and never by an agent against staging or prod.
- Chat: only `convex/chat/core/` touches `chat_*` tables, and it imports only `lib/` and
  `_generated` (ADR 0018); `chat/boundary.test.ts` checks it, and its header lists what it misses.
- `preferences.notifications` changes only through `updateNotificationPrefs`, which keeps
  `daily_quote_pushes` in step (`lib/notificationPrefs.writers.test.ts`).
- A fresh dev deployment lacks: a Telegram bot (`docs/setup/telegram.md`), quote
  backgrounds (`bun run quote-backgrounds:upload`, so `catalogue.list` is empty) and
  `audio_tracks.bestAt` (Explore's "For the hour" fills from the New pool until three
  tracks carry one; `browse/explore:setBestAt`).
