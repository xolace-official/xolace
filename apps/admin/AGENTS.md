# @xolace/admin

Internal Xolace dashboard (Next.js 16, Clerk, Convex): content ingestion, moderation
and feedback queues, user support, ops views. Own Vercel project and domain. Never
bundled into the user web app or desktop.

## Commands

- Dev: `bun run dev:admin` from the root (port 3002; in a worktree add
  `-- --port <admin from .xolace/ports.json>`).
- Env types: `bun run codegen` (`varlock codegen` → `src/env.ts`).
- Check: `bun run check:changed` from the root.

## Boundaries

- May import: `@xolace/ui/*`, `@xolace/backend/api` (including `api.admin.*`),
  `@xolace/backend/dataModel`, `@xolace/backend/shared` (limits the server
  checks too, e.g. the goodwill grant's).
- Must not import: `apps/*`. Nothing in `apps/web`, `apps/mobile` or `apps/cli` may
  import from here.

## Security model

- **Convex is the security boundary, not this UI.** Every admin capability is a
  function in `packages/backend/convex/admin/*` built with `adminQuery` /
  `adminMutation` / `adminAction`, which reject tokens without `role: "admin"`.
- The middleware/proxy check on `role` only hides pages. Never rely on it alone, and
  never call a non-admin function and filter the result client-side instead.
- Same Clerk instance as web; admin = `publicMetadata.role === "admin"`, copied into
  a `role` claim by the customized session token (Clerk Dashboard → Sessions;
  Convex gets that token, there is no JWT template).
- Staff sign in at `/sign-in` with work email + password; a new device also asks
  for an email code (Device Trust). There is no sign-up. The route-group layouts
  (`src/features/auth/guards.ts`) send signed-out visitors to `/sign-in` and
  non-admins to `/no-access`; `src/proxy.ts` only runs Clerk's session handling
  (Clerk deprecated path matching in middleware).
- Grant or revoke access with `bun run grant-admin <email> [--name "First Last"]
  [--revoke]` (creates the Clerk account if missing; asks for the password without
  echoing it). It uses this app's `CLERK_SECRET_KEY`, so dev keys hit the dev
  instance; live keys ask for confirmation. No Convex user row is needed.

## Gotchas

- Admin never deploys Convex; it reads `NEXT_PUBLIC_CONVEX_URL` from this project's
  Vercel env. `vercel.json` runs a plain `turbo run build -F @xolace/admin` and turns
  off Vercel's Git deploys of `main`; Production comes from the release workflow's
  deploy hook. `next.config.ts` fails the build if `CONVEX_DEPLOY_KEY` is set.
  Topology: `packages/backend/AGENTS.md`.
- Media uploads go straight from the browser to R2 under keys Convex picks. An
  import uploads only what compare says changed (unchanged items and media are
  skipped), and apply writes server-side. Don't reintroduce "re-upload everything"
  flows.
- Credits (`/credits*`, `api.admin.credits`): a user is looked up by Clerk user id
  or profile id, never email. Talk usage comes from `talk_usage_months`, written as
  each talk settles since #971 shipped; nothing earlier is backfilled.
- Memory cost (`/credits/memory`, `api.admin.memoryCost`, #1076): totals per month,
  tier, feature and model in integer nanodollars; one user's by Clerk or profile id
  through `userMemoryCost` (no screen yet). Counted from when the ledger shipped.
- Memory (`/memory`, `api.admin.memoryView`, #1085): one user's memory items with
  their version chains, the memory profile with each line's evidence, emotional
  signatures and the sessions behind them (ids, dates and kinds, never a session's
  words; an item's own quote shows). Looked up by Clerk user id. Each look is the
  mutation `viewUserMemory`, which writes a `memory_viewed` audit row, so the screen
  runs it only on Look up. It reads through the memory gate's admin reader, so
  forgotten items (inside their undo window too), crisis sessions and anything with
  personal memory off never show; older versions, declined and expired items do,
  marked "Not held". "Shown" on a line or signature means readers may see it; the
  memory profile's token cap can still trim a line. Its Follow-ups section (#1114)
  puts each card (newest 50) beside the outcome events it recorded: what it asked
  about (anchor kind, item, questions; "Touches care" when push and Telegram
  withhold the question), the answer ("a feeling, not the anchor's answer" when
  it has no anchor answer), the What helped? pick, a pick undone and the I'll do
  it, and each credit's tool and weight before and after ("before not recorded"
  on events from before #1109). An old card reads as Mirror with "no anchor
  stored"; a forgotten or purged anchor as "Forgotten or purged since", its
  questions and day withheld. Acute cards, and cards on a crisis session, a
  Talk at elevated or a session from before memory was last turned on, never
  show.
- Memory backfill (`/memory/backfill`, `api.admin.memoryBackfill`, #1086): plan
  for everyone active in the last 90 days or for Clerk user ids (full history if
  asked; at most `MEMORY_BACKFILL_MAX_NAMED_USERS` from `@xolace/backend/shared`),
  read `backfill` for its size and estimated cost once `ready`, then start (behind
  a confirm stating the cost), pause or resume it (a stalled run can skip its
  failing user). Planning is free; starting spends money. Each step writes a
  `memory_backfill_*` audit row. Its cost shows as "Backfill" on the memory cost
  screen.
- Pieces (`/credits/pieces`, User credits' Pieces list, `api.admin.pieces`):
  facts and titles only, never a piece's audio, link, description, lyrics,
  sections or plan; the backend's returns validators enforce it, so don't widen
  them for a view. Made and failed counts come from `piece_usage_days` and
  `piece_failure_days` (#1004 on), refusals from `piece_refusal_days` (#999 on);
  nothing earlier is backfilled. Goodwill for a broken piece is the ordinary
  goodwill grant.
- Gifts (`/gifts`, User credits' Gifts given and received, `api.admin.gifts`):
  facts only, never the giver's typed name or note (`signed`/`noted` say whether
  there was one); the returns validator enforces it. Cancel is not a refund: no
  store call, no credits move. It refuses claimed and refunded gifts and a Plus
  month held for its claimer (`unclaimed` with a `claimerProfileId`). A refund
  is the store's; goodwill stays the goodwill grant.
- Make (`/make`, `api.admin.makeSettings`): the switch and the monthly ceiling hold
  coded defaults until an admin sets them (`CEILING_MINUTES_DEFAULT` 1,000 and the
  plan's `PLAN_MINUTES` 1,100 in `convex/pieces/pause.ts`; the plan figure is
  unconfirmed, #982). Month minutes come from `piece_months`, kept from #1003 on;
  nothing earlier is backfilled. An open page reads the month it was loaded in:
  reload it after the UTC month turns.
- Feedback (`/feedback`, `api.admin.productFeedback`, #1066): every product
  feedback item (GLOSSARY), kinds shown as Problem (`bug`), Idea, Concern, Flag and
  Other (`general`). A row with no status reads as new, no `mayContact` as no. The
  sender's email is read from Clerk when an item is opened and only when they said
  yes; it's never stored. Resolve and reopen record which admin and when.
- Escalations (`/escalations`, `api.admin.escalations`, #992): every escalation
  event, the review queue (`?review=unreviewed`), mark reviewed with notes. Never
  the person's words (the returns validators enforce it). One event shows who it
  was (profile id linked to their credits page, Clerk user id, session), so staff
  can find them in an emergency; the list doesn't. A review is final. The staff inbox's alert for each new
  event: `docs/setup/email.md`, "Escalation alerts".
- Chat reports (`/chat-reports`, `api.admin.chatReports`, #1316): what was said comes from
  `openReport` alone, which logs each visit, so no other function or view may carry a word
  of it. A decision is final. A lock, and lifting a restriction or a ban, are apart from it
  (`api.admin.chatSanctions`, #1317), and every one of them writes an audit row. Its emails:
  `docs/setup/email.md`, "Chat report alerts".
- Support kits (`/kits*`, `api.admin.kits`, #1244): a reviewer never edits a kit's
  words, and never sees who added one. A kit its maker never shared isn't listed, and
  a version never sent isn't shown. Decisions live on `kit_reviews`, not the audit log.
  Team and partner kits have no account behind them: New kit, New version and Withdraw
  (`api.admin.kitEntry`, #1246) are audited, and another admin approves each entry.
  Reports (`api.admin.kitReports`, #1247) says how many reported a kit, never who; a
  web reporter's email shows only while the case is open. Takedowns and maker pauses
  (`api.admin.kitTakedowns`, #1248) are audited. Watch (`api.admin.kitWatch`, #1255)
  never links a crisis row to Escalations, nor Escalations to a kit.
- Next.js 16 differs from training data; read `node_modules/next/dist/docs/` first.
- The managed block below is re-added by `next dev` if missing; keep it verbatim.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
