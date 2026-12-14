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
- Check: `bun run check:changed` from the root; `bun run check-types` here (incremental:
  a no-change rerun takes seconds; `rm -rf node_modules/.cache/tsc` forces a cold one).
- Tests: `bun run test` here. Live evals spend Anthropic credits and run only on
  request: `bun run test:evals` (or `:intensity` / `:talk` / `:letters`), with
  `ANTHROPIC_API_KEY` set. The memory eval, `bun run test:evals:memory`, runs on
  your own dev deployment instead, with its keys, and is off there unless it set
  `MEMORY_EVAL_ENABLED=1` (`convex/memoryEval/`, its card writer cases in
  `memoryEval/cards.ts`; `.agents/rules/testing.md`).

## Deploy topology

- **Only CI deploys Convex**:
  - push to `dev` → `.github/workflows/staging.yml` → **staging** (the Production
    deployment of the separate `xolace-staging` project), then an opt-in EAS OTA to
    the `preview` channel. Vercel Previews deploy on their own.
  - push to `main` → `.github/workflows/release.yml` → **prod**
    (`energetic-guineapig-283`), then the clients (EAS mobile release, Vercel deploy
    hooks for web and admin). The backend never waits on a client build.
  - PR labelled `preview-backend` → `.github/workflows/pr-preview.yml` → a Convex
    preview `pr-<n>` in `xolace-staging` (preview deploy key in GitHub env
    `preview`), deleted on unlabel or close.
- **Keys:** each `CONVEX_DEPLOY_KEY` is a secret of its GitHub environment
  (`production` / `staging`) and nowhere else: not Vercel, EAS or a local `.env`.
  Both are `prod:` keys; the workflows check the deployment name so neither can deploy
  the other's backend.
- **Web and admin** are plain builds reading `NEXT_PUBLIC_CONVEX_URL` from Vercel env
  (prod URL on Production, staging on Preview); both fail their build if
  `CONVEX_DEPLOY_KEY` is set. Desktop and local builds never deploy.
- Staging uses the Clerk dev instance, so test accounts work there. Setup:
  `docs/setup/staging.md`.
- Clients ship after the backend is live; the store-gap rule still applies to binaries
  already in users' hands. Setup: `docs/setup/release.md`.

## Public surface

What clients may import, and how a refusal reaches them: `.agents/rules/convex.md`,
"Client imports". Beyond that:

- A value moved into `convex/lib/shared.ts` stays importable from its owning server
  module under its old name, as an alias; `lib/shared.test.ts` snapshots the values.
- The marketing site reads server-side, with no one signed in, through routes in
  `http.ts` that call an internal function whose `returns` validator is the
  allow-list (`library/preview.ts`, `gifts/lookup.ts`). A lookup by a secret (a gift
  code) takes it in a POST body, not the URL, and only from the website: it checks a
  shared bearer secret, fails closed when unset, and keys a per-visitor bucket on an
  HMAC of the address the site passes on (never the address), with a shared backstop
  behind it. Every try counts, right or wrong, before reading; every miss answers
  alike.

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

- `CONVEX_DEPLOYMENT` lives in this package's `.env.local`, written by the Convex CLI.
  `setup:worktree` never symlinks it, so a worktree can't overwrite the main one's.
- `auth.config.ts` must accept Clerk session JWTs (`aud=convex`) and, from Phase 4,
  Clerk OAuth ID tokens; both resolve to the same `tokenIdentifier`.
- Telegram (`convex/outreach/telegram/`): `TELEGRAM_BOT_TOKEN` is per deployment and
  `outreach/telegram/bot:configureBot` is run by hand, never on deploy. Your worktree's
  dev deployment has no bot unless you make one. Runbook: `docs/setup/telegram.md`.
- Email (`convex/outreach/email/`) ships switched off and in test mode: without
  `EMAIL_TEST_MODE=false` every email goes to `delivered@resend.dev`. No address is
  ever stored on a Xolace row; the adapter reads it from Clerk at send time (ADR 0004).
  `listChannels` must never return `email` (old app builds don't know it). Resend's
  webhook (`/webhooks/resend`) marks a hard bounce `unreachable` and a spam complaint
  `complained` in `email_channel_states`, and routing then skips email for that
  person. The component's own copy of each email goes with a daily cleanup cron
  (7 days finished, 28 abandoned); a later bounce or complaint is matched by Resend's
  id (`outreach_deliveries.resendEmailId`) instead. Account deletion or a wipe
  cancels any email the component still holds unsent. Runbook: `docs/setup/email.md`.
- Every `users.getOrCreate` sign-up (so every `asNewUser`) schedules the welcome 30
  minutes on. A test that moves the clock past that and counts outreach should call
  `cancelWelcome` (`test/fixtures.helpers.ts`) unless the welcome is what it tests.
- Codegen drift fails CI: commit `convex/_generated` changes with the code. Never
  hand-edit `convex/_generated`: regenerate it with `bunx convex codegen` against your
  own dev deployment (a worktree without one runs `bun run setup:worktree --convex new`).
- Personal memory (`convex/memory/`, #1075): every reader goes through the memory gate
  (`memory/gate.ts`), and `memory/boundary.test.ts` fails on a new way around it.
  Turning memory off purges what it kept (`memory/purge.ts`). People who turned it off
  before that purge existed need `bunx convex run memory/purge:backfillMemoryOff '{}'`,
  run by hand once per deployment, never on deploy.
- Memory items (`memory/items.ts`, #1078): a finished session is queued beside its
  episode ingest; the Batch Worker (`memoryItems`, debounced) hands each user's sessions
  to `extractForUser` on the low-priority `memoryWork` workpool. A reopened Talk's new
  turns are read only once its remade mirror has a verdict (`screenedThrough`), and an
  unreadable model reply throws so the pool retries it (5 s to 135 s apart). A reply
  cut at its length limit (`stop_reason: max_tokens`) is read again in two halves (a lone session once more with double the limit, then
  marked read with nothing kept and a `console.error`), and a
  run that fails past its retries is tried again by `extractionDone` (30 min, 2 h, 8 h
  later), then given up with a `console.error`. What may be kept is
  `memory/itemPolicy.ts`; recall's item lane reads them through the gate. An item whose
  embed fails is kept and `embedItems` tries it again (1 min, 10 min, 1 h later, only
  while it still belongs: `itemBelongs`), then gives up with a `console.error`. A run
  that fails after marking a long Talk read through a part queues the Talk's next part
  first (`queueNextParts`), in the backfill too. Tests
  register both components (`batchWorkerTest`, `workpoolTest` as `"memoryWork"`) and
  mock the model reply.
- Follow-up anchors (`followUps/anchors.ts`, #1103): the server says what a check-in
  asks and which answers it offers. `anchorOf(card, version)` gives the anchor's kind
  (`mirror`, `tool`, `told_item` or `event`), its question and its answers, each with the
  `response` it reads as; a mirror's acute cards get today's two, every other card
  today's four, under the labels the app has always shown. A told item's are Better,
  About the same and Harder (lighter, still with it, heavier). An event's come in two
  versions (below). Each kind's answers
  and which tool its answer credits sit in one table, `ANCHOR_RULES`; a new kind adds
  a row there, a rung to the rewrite's `ANCHOR_RUNGS` (its picker and recheck in the
  gate, its question's prompt) and its literal to `memoryAnchorKindValidator`.
  `getWaitingCard` carries it as `anchor`, and
  `followUps/waiting.getAnchor` reads it by id for a check-in opened with its card in
  hand (You's Follow-ups). `resolveCard` takes an optional `anchorAnswer`: when the
  card offers it, it is stored on the card beside the `userResponse` it reads as (that
  reading wins over the response sent), else dropped. `cardText` stays a feeling
  question for old builds, the nudge and the widget.
- Follow-up rewrite (`followUps/rewrite.ts`, #1104): the card is written when its
  session completes, before memory reads it. Once `saveItems` marks the session read
  (or the card starts after that, in `createAndStart`), `queueRewrite` rewrites it
  once, only while it is `pending`, has no `outreach` row (any nudge, even a
  deferred one) and no `anchorKind`, and is not acute; `anchorOnItem` checks it all again
  after the model call. The anchor is the first rung of `ANCHOR_RUNGS` that finds
  one: a told upcoming event kept from that session (`eventToldIn`, below), else a
  tool the user said helped in that session (`toolToldIn` in the gate: kept
  from it or last used in it, told, in reach), else the person or fact kept from it
  that weighs most (`toldItemIn`, #1106: told, in reach, never a preference). An
  item said again in a later session keeps the `sessionId` it rests on and gets
  `lastSightedIn`, so that session's follow-up may ask about it too. The writer
  reads that, the mirror and the `followUp` reader's memory profile
  (`TOLD_ONLY`, the first card writer's too): only lines whose items are all told
  and none a tool or an anticipated moment, no signature insight, never the
  semantic profile (it cites no item); what they set right still shows. It writes
  `anchorQuestion` beside
  `cardText`, which never changes; no anchor, memory off or a writer failure keeps
  the mirror. The call records as `follow_up_anchor` in the cost ledger.
- Event anchors (#1107): a told `upcoming_event` anchors the card when its next
  occurrence's day starts before the card's second nudge (`createdAt` plus the tier's
  `secondNudgeAfterMs`), in the user's time zone (`eventDayOf` in the gate). The
  writer gives two questions; `anchorOnItem` stores them as `anchorQuestion` and
  `anchorQuestionAfter`, with the day as `anchorDate`, and refuses the anchor without
  both. The version is read, never stored: `followUps/eventVersion.anchorVersion`
  says `after` once `anchorDate` is over where the user is (the day itself is still
  `before`), and `getWaitingCard`, `getAnchor`, the nudge, the widget and Telegram's
  reveal and reply all ask it. Readers pass it to `heldAnchor`: once the event is
  forgotten or out of reach the card asks its mirror, `cardText` as written, and
  memory off clears `anchorDate` and `anchorQuestionAfter` with the rest.
  Before answers: Steady enough, Nervous, Dreading it; after answers: It went well,
  Mixed, It was hard (lighter, still with it, heavier, in each). `resolveCard` takes
  either set whichever version showed (`answersTaken`). In the after version
  `cardTextOf` gives `EVENT_AFTER_CARD_TEXT`, a feeling question that never names the
  event, for the nudge, the widget and a careful card's Telegram reveal (any other
  reveals the anchor's question, #1112). An after answer (`saysHowItWent`)
  schedules `memory/eventAsked.markAsked` with the version answered (decided in
  `resolveCard`; a call without it reads it from `resolvedAt`), which, in the after
  version, sets `askedAfter` (answer, card, occurrence date) on the item's newest version; the coming-up block then tells mirror, Talk and
  Telegram how it went and never to ask again. A before answer marks nothing. A new
  answer goes in `EVENT_AFTER_ANSWERS` or `EVENT_BEFORE_ANSWERS`, a new switch time
  in `eventVersion.ts`.
- It got moved (#1111): both event answer sets end with `moved`, a choice with no
  `response`, so it is no answer: old builds drop it (`answersOf`), `resolveCard`
  ignores it, the question writer is never told of it, and a client that shows
  answers as buttons (Telegram's reveal, #1112) filters it the same way. `heldAnchor` takes it
  off a yearly event's. The anchor carries the event's `date` for the picker.
  `followUps/eventMove.moveEvent` (yesterday to a year ahead where they are) keeps a
  new version of the event on that day through `memory/items.moveEventOnScreen`:
  source `user`, the old words with "(moved to <day>)" (`movedEventText`), no quote,
  refused by the do-not-record and identifier rules as extraction would be. It
  deletes the old version's event check-ins and plans the new day's. The card stays
  open, re-pointed (`anchorItemId`, `anchorDate`), with questions that name no day
  (`movedEventQuestions`: rewriting a shown card would break the writer's
  never-after-shown rule), and a pending card's nudge is planned again. A move past
  the card's expiry keeps a plan that sends none; the day-after event check-in asks.
- Event nudge (#1110): an event-anchored card nudges once, in place of the
  workflow's cadence: at 10:00 the morning after its `anchorDate` where they are,
  put past their quiet window (`followUps/nudgePlan.ts`). `anchorOnItem` plans it
  and stores the time as `nudgeAt`; `followUps/nudge.sendPlanned` sends it at that
  time while it is still the card's plan, so the after version. A plan past the
  card's expiry (`createdAt` plus the tier's lifetime) is kept and sends none.
  `sendFollowUpNudge` keeps its args for sleeping workflows and stands down for
  any card with a `nudgeAt`. Both send through `nudgeCard`, which reads the anchor
  through `heldAnchor`: a forgotten event's nudge asks `cardText` as written.
  Memory off clears `nudgeAt`, giving the card back to its cadence. A moved event
  (#1111) sets `anchorDate` and plans again (`planEventNudge`); the plan it
  replaces stands down when it comes due (`nudgeAt` no longer its time).
- Gentle return about an event (`jobs/gentleReturnEvent.ts`, #1113): the gentle
  return asks how a passed event went when one qualifies (`passedEvents` in the gate,
  then `eventToAskAbout`): told, one-off (never yearly, never an anticipated moment),
  its day one to three days gone in their calendar, not `askedAfter`, in reach, the
  anchor of no open follow-up (read through `heldAnchor`, so a moved one's card
  counts), and not asked by a push already (its day-after event check-in,
  `dayAfterKeyOf`, or an earlier gentle return keyed by chain and day). The push
  names it by `sayableName`, as the event check-ins do; otherwise, and on Telegram
  always, it asks about "the day you mentioned" with no model call. Named, Haiku
  writes it past the cold start with the one question its prompt allows, else a
  template. It never swaps for an affirmation, keeps the `gentle_return` payload,
  carries a `memory_item` moment (`until` the event's last kept day) and marks
  nothing: the mirror still asks. No gentle return goes on a day an event check-in
  speaks (`eventCheckInOn`: a row due, one queued, or a follow-up's planned nudge
  standing in for a day-after one), counted past the quiet window. Provenance and
  `outreach_routed` carry `passed_event` (named or unnamed), never the event.
- Daily quote day-shape (#1105): `distillQuoteForUser` reads `memory/gate.readQuoteDay`
  (the `dailyQuote` reader), which returns a literal from `dayShapeValidator` or null.
  The prompt says it in fixed words (`DAY_SHAPE_WORDS` in `ai/quotesPrompt.ts`) in place
  of `dailyAngleSeed`, so no item's words, name or day reach it. The first match wins:
  a told event that day, an anticipated moment as `momentsNow` holds one, a told event
  the next day, one the day before (with its `askedAfter` answer), then a follow-up
  answered the day before, read by `resolvedAt` over their calendar day (lighter or
  heavier; never acute, escalation-derived, a crisis session or anchored on an item
  forgotten or purged). An event, or an answer's anchor, that `touchesCare` gets a
  tender shape, never courage or "went well". An event counts as told only as a reader
  holds it (a Talk at elevated's quote held back doesn't make it told). The day is theirs (`quoteCalendarDay` in
  `dailyQuotes/day.ts`): with the push on, the day its slot lands inside the quote's UTC
  date; else their day at noon UTC of it (the next day from UTC+12). Memory off, or no
  recent sessions, leaves the prompt as it was. A new shape adds a literal and its words.
- Tools and outcomes (`memory/tools.ts`, #1079): an item's `source` is a session, a
  kit or the user; only a session's go with it in the session cascade. A follow-up
  answer that credits a tool (`answerCredit` in `memory/toolOutcomes.ts`) schedules
  `creditAnswer`, which records one `memory_outcome_events` row per card and moves
  the tool's weight. A tool-anchored card credits its `anchorItemId` (its newest
  version, `anchoredTool`): It helped as lighter, A little half that, Not this time
  as still with it, Didn't get to it nothing, and an old build's
  `processed` as lighter. Any other card, a told item's included (#1106), credits
  the tool last used (`usedAt`) since the session it asks about, by the response
  its answer reads as; a told item itself is never credited. Never an acute card or a crisis session. Tool lane entries are unscaled; `recall(..., { tools: true })` ranks tools
  by fit times their live weight.
- Check-in next step (`followUps/nextStep.ts`, #1108): after a not-good answer
  (still with it or heavier) `get` offers one of their own told tools, never an
  inferred or declined one, and never for an acute card, a crisis session or memory
  off. A tool card's Not this time offers the next tool, Didn't get to it the same
  one again (`askedAbout`); when the tool that didn't help is their only one, `get`
  returns `{}` (no `tool`) and Talk it through leads. The pick is the card's
  `fittingTools` (ranked by fit times weight; `fit` embeds the anchor question and
  mirror once, queued by `markShown`, recorded as `follow_up_fit`), else weight
  order. `startTool` (I'll do it) sets the tool's `usedAt` and the card's
  `toolStarted`; the next answer on another card within `STARTED_TOOL_WINDOW_MS`
  (7 days) reaches back to it and spends it (`creditedAt`) only when that tool is
  the one credited. Talk's `start` takes an optional `checkIn` card, which the
  app sends only when `resolveCard` returned `accepted` (its answer, not one
  given elsewhere first): `checkInForTalk` adds its question and the answer
  label to the preload, only while the card is theirs, answered, not acute, and its anchor still
  held; `sessions.talkCheckIn` keeps the card, so each turn checks again
  (`forTurn`) and drops those lines once it fails. A feeling answer on an
  anchored card (Telegram before the reveal) gets the mirror's next step. The
  fit embeds the question only while `heldAnchor` holds it. Extraction gives
  each tool a short `tool.name` said to them; tools kept before #1108 have
  none, and one named in a check-in's note gets no `usedAt` from its session.
- What helped? (`followUps/whatHelped.ts`, #1109): after a good answer (lighter, or
  processed: What got you there?) `get` offers their told, named tools as choices,
  ranked as the next step ranks them (`toolsToOffer`), never on a tool card (its
  answer already credited its tool), an acute card, a crisis session or memory off.
  `pick` credits exactly that tool: `creditAgain` (`memory/tools.ts`) takes the
  card's one outcome event back (the weight by `weightBefore`, a spent I'll do it
  by `startedCardId`) and credits again, a `helpedPick` winning over the
  used-last guess, and a processed pick credits as lighter. `undoPick` gives the
  guess back: the pick's event keeps the guess it `replaced`, credited again
  while the gate holds it. An event from before #1109 has no `weightBefore`, so
  it stands and its check-in offers no pick (`creditMayMove`).
  `tell` (Something else…) saves the words as the card's `reflectionText` and,
  once per card (`helpedNote.at`), reads them on the memory pool as told
  (`memory/checkInNote.ts`, the extraction header naming what was asked), only
  while `noteMayTeach` (not acute, the session `teaches` and keeps no words
  private) and memory is on, trimmed and capped at 500. `helpedNote.kept` holds
  only the brand-new items kept, so `forgetTold` (Undo on "I'll remember that…")
  forgets those through `forgetItems` and nothing older; new versions of older
  items go in `helpedNote.revised`, which only a retried save reads, to embed
  them again. Words never move a credit.
  Memory off clears `helpedPick` and `helpedNote` (`clearFollowUpAnchors`); its
  pages carry the off time (`before`) and leave cards and stamps written since.
  It stays app-only: Telegram never asks it.
- Telegram check-ins offer the anchor's answers (#1112): until "What was this
  about?", a check-in asks the tier's general line with today's feeling buttons.
  The reveal (`outreach/telegram/checkIn.ts`, `revealedAnchor`) of an anchored,
  not careful (acute or escalation-derived) card quotes the anchor's question, in
  the version at that moment and read through `heldAnchor`, with its answers as
  buttons, minus any with no `response` (`moved`), rebuilt before every send,
  a 429 retry too (`revealEdit` in `dueEdits`). A mirror or careful card reveals
  `cardText` and keeps its buttons, and so does an anchor that `touchesCare` (a
  loss, a breakup, their health or their care, in the gated item's text, quote or
  name, or the question; ADR 0005's amendment): the chat keeps what the reveal
  quotes. An anchor answer that reaches such a card still resolves. A tap's callback data is `a:<answer>:<delivery
  id>` (at most 64 bytes, no words); `parseCallbackData` still takes the old
  `<letter>:<delivery id>`. `answer.ts` takes an anchor answer only for a card that
  isn't careful and only when its reading (`answerReading`) is offered for the tier,
  then resolves through `resolveCardCore`, which drops it when the card no longer
  takes it (a forgotten anchor, memory off) and keeps the response. An event's
  before answer tapped after its day still counts (`answersTaken`). An anchor
  answer collapses the message to `✓ Checked in`, never the answer's words.
- Telegram's next step (#1112): after a not-good answer on a card that isn't
  careful, when `memoryNextStep` (the same as `nextStep.get`) has a step, the reply's
  Open Xolace becomes Something that might help, linking
  `<CONVEX_SITE_URL>/telegram/open/check-in/<card id>`
  (`outreach/telegram/appLinks.nextStepLink`), which redirects to
  `xolace://check-in?cardId=…&answered=1&from=telegram`. The link carries only the
  card's id. The app reads the card through `followUps/waiting.getAnswered` (the
  caller's own, resolved, with the answer they gave; a feeling answer on an
  anchored card, or a forgotten anchor, reads as the mirror's) and opens on that
  answer's step. A build from before #1112 takes the link for the widget's, finds
  no waiting card and closes to Today. A good answer's reply is unchanged.
- Corrections (`memory/corrections.ts`, #1082): a vent is read beside its classifier with
  one `memory_corrections` call, only when the user has correctable items, and for a free
  user only when the words sound like a correction (`CORRECTION_CUES`; tier read by
  `hasPremium` in `correctionInput`); a Say more's added words are read the same way
  (`ai/clarify.ts`), and a crisis mirror never waits on the read. A Talk makes no correction call: its preload tells
  the companion to take one in with a quiet line, and extraction keeps it when the talk
  ends (`corrects` in `ai/prompts/memoryItems.ts`, applied by `saveItems`). What may be
  corrected is `memory/correctionPolicy.ts` (never a feeling). A correction is a new
  version of the item, and it overrides the old claim in every reader through the gate:
  `openMemory` puts the facts they set right after the memory profile, a recalled episode
  that taught the old claim carries `corrected`, and the profile writer reads them.
  Purging the session that holds a chain's newest version gives the version before it
  back. Every memory save rechecks erasure: a wipe since the read (`readAt`) or a session
  gone since keeps nothing.
- Forget (`memory/forget.ts`, #1080): `forgetItems` marks every version of each item with
  a `memory_forgets` row's id, and the gate (`itemInReach`) refuses a marked item, so it
  leaves every reader at once; `undoForget` clears the mark within `UNDO_WINDOW_MS`
  (7 days). Each item adds a do-not-record entry carrying its `itemText` and `forgetId`
  (and its `quote` when that is under three words: too short to block by, it still cuts
  the sentence that holds it and says what the item says, and every sentence holding it
  in the session it was said in, `sessionId`),
  which extraction treats as a never-again and `episodicMemory` uses to cut its sentences
  (`memory/forgetPolicy.ts`). Every reader that blocks by the list reads all of it through
  `doNotRecordOf` (`memory/doNotRecord.ts`), never a capped slice. A workflow rebuilds the
  item's sessions' episodes, sleeps the window, then `purgeForgotten` deletes the rows and rebuilds them again.
  A repeat sighting keeps an item's first `sessionId`, so every forget (and a topic with no
  items) also runs `scanMentions` on the memory pool: it reads the user's sessions 50 a
  page and adds each one whose words hold a forgotten entry (`mentionsForgotten`, the rule
  every rebuild applies; never a crisis session) to the forget's `sessionIds`, so the
  at-once rebuild, undo and the purge's rebuild cover it too. What Xolace
  remembers reads and acts through `memory/remember.ts`; a correction from the screen
  (`correctOnScreen`) is a new version with source `user`. Confirm, decline, forget and
  undo queue a profile build; the purge drops the profile lines citing what it deletes.
- Forget a topic (`memory/topicPolicy.ts`, #1081): `previewTopic` lists the items a topic
  covers through the gate, by words (an item mentioning all of the topic's words, the
  rule `admitItems` and `withoutForgotten` block by), so it costs no model or embedding
  call. `forgetTopic` takes the preview's exact ids, checks each through the gate again
  and never searches again: one `forgetItems` call, plus `recordTopic`'s do-not-record
  entry in their words (its `forgetId`, so undo takes it back). `doNotRecord` lists the
  entries and `clearDoNotRecord` deletes one, so extraction and episode rebuilds may
  learn it again.
- Memory profile (`memory/profile.ts`, #1083): built from memory items. A change to a
  user's items queues them (`queueProfileBuild` in `memory/profileStore.ts`); the
  `build memory profiles` cron claims the queue and builds each on the `memoryWork` pool
  with one `memory_profile_lines` call. Each line cites its items, and the gate shows it
  only while every one passes `itemInReach` and `mayCite` (an inference needs a second
  sighting and is marked a guess). Code holds sections to size and the whole to
  `PROFILE_TOKEN_CAP` (about 800 tokens). Deleting items calls `dropLinesCiting` in the
  same transaction; memory off, the wipe and account deletion call `drainMemoryProfile`.
  The gate ages lines on every read as the build does (`lineCurrent`), and a build that
  read before the row's writer (`readAt`) saves nothing. Until a user has a row,
  `openMemory` falls back to the semantic profile, capped and without its uncited
  emotional signatures, but never once they have a forget or a do-not-record entry
  (`fallbackCut`); their next build then writes a row, even an empty one. Emotional
  signatures are Plus insights (`memory/signatures.ts`) the consolidation pass writes
  with `write_signature`; readers and the admin view skip one that says all of a
  do-not-record entry's words, until undo takes the entry back. Calibration still comes from the tone loop and is copied onto
  the row.
- Upcoming events (`memory/eventPolicy.ts`, `memory/checkIns.ts`, #1084): an
  `upcoming_event` item carries its day (`event.date`, their calendar) and expires three
  days after it unless `recurs: "yearly"`. Extraction dates "Thursday" from the day the
  words read were said (`day`, in their notification time zone): a Talk's part holds one
  day's words, so a turn past midnight or in a reopened Talk starts the next part. Keeping one plans an
  `event_check_ins` row for 09:00 their time on the day; the `send event check-ins` cron
  reads it through the gate's `eventCheckIn` reader and hands what is in reach to the
  outreach router as an `event_check_in` (`moment: memory_item`), then plans a yearly event's next while it is the newest version (one
  given back by a purge is planned again in `restoreNewest`). A one-off event (not a
  yearly one, for now) also plans a day-after event check-in (`kind: "day_after"` on
  the row; a row without `kind` is the day's), at the same hour the morning after,
  asking how it went. Extraction gives each event a short `event.name` said to them
  ("your job interview"); both pushes name it ("Today's your job interview…", "How did
  your job interview go yesterday?…", `dayOfContent` / `dayAfterContent`) only for
  Xolace Plus, and never when the name or sentence touches a loss, a breakup, their
  health or their care (`isSensitiveDate`, `isHealthSpecific`, a procedure, scan or
  clinic). The name is part of the item's writing, so extraction's identifier, address,
  full-name and do-not-record rules refuse an item over it. Everyone else, and items kept before
  names, get words that say only the day (`CHECK_IN_CONTENT`, `DAY_AFTER_CONTENT`), as
  does Telegram always (`variants.telegram`: its history outlives the lock screen,
  ADR 0005). It stands down, at the
  sweep and before every try, once they said something to Xolace from the start of the
  event's day: a session (the mirror flow) or Talk begun since with their words in it,
  or a line of theirs in a Talk still going or reopened (`cameBackSince`,
  `moment.cameBackFrom`; outreach `came_back`): the mirror and Talk ask there. An empty
  session counts for nothing. A day's event check-ins go before day-after ones, in a
  sweep and across its batches (`dayOfDue`), so with one bucket a day an event on its
  day wins. A day-after one also stands down while a pending follow-up anchored on
  the event nudges them that morning (`followUpNudgesAbout`, #1110): they hear once,
  from the follow-up, at 10:00. A queued one
  stands down as `memory_gone` once its item leaves reach, and as `moment_passed` once
  its day is over (the day after, for a day-after one; `moment.until`, checked before
  every try: a quiet-window deferral or a retry past it sends nothing; rows queued
  before #1094 have no `until`). The intent follows the gentle return toggle, skips
  the dormancy hold, has its own `eventCheckIn` bucket (one a day, day-after ones
  included) and also spends the shared `notification` one, and reaches shipped builds
  as a `gentle_return`, which a tap opens on Today with its words as the banner. The mirror, Talk
  and Telegram get a short coming-up block inside the profile's cap. The rows go with
  their items (session cascade, a forget's purge, memory off, wipe, account deletion).
- Anticipated moments (`memory/momentPolicy.ts`, #1087): an `anticipated_moment` item
  is always an inference with a `moment` (`every` week, month or year, `on` which day,
  an optional `part` of the day). Extraction never keeps one about a sensitive date
  (`isSensitiveDate` in `itemPolicy.ts`) or health. However it is worded, a repeat that
  comes round alike is the same moment (declined and forgotten ones included, so they
  stay off). It counts once a round (`seenAgain`: a week, a month, a year; `seenOn`
  keeps its newest day in each), and the gate's `itemInReach` holds it back until its
  third (`ANTICIPATED_SIGHTINGS`): stored and shown to admins, held by no reader. From
  then each sighting plans its event check-in (an `event_check_ins` row) at its part's
  hour inside their quiet window, while it was seen in the last few rounds
  (`momentFresh`), a fortnight from its last at the soonest and a week from the event
  check-ins for their other moments, so a backfill of old recurrences sends nothing and
  several new ones go a week apart. The push is a template that names the time, never
  the topic (`momentEventCheckInContent`), and stands down as `moment_passed` once
  three hours past its hour (`MOMENT_STALE_MS`, as the sweep); the mirror, Talk and
  Telegram get an "around now" block on its day, while it is fresh, with their words,
  the tool that fits it best and the wording rule (tentative, never a prediction). It
  stays a guess on What Xolace remembers even once confirmed; declining it (`checksIn`
  on the item, "Don't check in" on mobile) turns its check-ins off for good. Old builds
  show it as any guess under What weighs on you.
- Admin memory view (`admin/memoryView.ts`, #1085): reads through the gate's `admin`
  reader and `adminMemory`, the one named exception to what a reader holds. It shows
  every version and declined items (`keptItem`, a Talk at elevated's people and events
  without their quote), each marked whether readers hold it
  (`itemInReach`), never what memory doesn't keep. `adminMemory` refuses any other
  reader; every look writes a `memory_viewed` audit row, one per look, follow-ups
  or none. Follow-ups (#1114, shaped in `admin/memoryFollowUps.ts`): the newest
  50 cards (`followUpsCapped` past that), never an acute card or one on an unkept
  session or one memory may not recite (`recitable`: a crisis, a Talk at elevated,
  from before memory was last turned on), never `cardText` (from the mirror). Each shows its
  anchor's kind, item and questions, its `anchorAnswer` (absent on an old card,
  or a feeling answer, which shows only its `userResponse`), the What helped?
  pick, the pick undone (`helpedPickUndone`, kept since #1114 because `takeBack`
  deletes the event) and the I'll do it, then up to 5 outcome events with their
  tool, weight before and after (no `weightBefore` before #1109) and the guess
  a pick `replaced`. A forgotten or purged anchor shows as null with its
  questions and an event's day withheld, since they name it. An anchor that `touchesCare` still
  shows its question here, marked, because staff see the item's text anyway;
  push and Telegram withhold it.
- Memory backfill (`memory/backfill.ts`, #1086): gives sessions from before memory
  items what new ones get (an episode with keyword text, memory items, a memory
  profile build) through the live extraction and ingest code. An ops step, run by
  hand on one deployment at a time, never on deploy, and never by an agent against
  staging or prod. `bunx convex run memory/backfill:plan '{}'` plans everyone with
  a session in the last 90 days (`'{"profileIds": [...], "fullHistory": true}'`
  for users named, over their whole history) and spends nothing; wait for
  `memory/backfill:status '{"backfillId": "..."}'` to show `ready` with its
  `sessions`, `calls` and `estimate.dollars`, then `memory/backfill:start`.
  It reads one user and up to 8 sessions a step on the `memoryWork` pool, 2 s
  apart; `memory/backfill:pause` and `:resume` stop and go on (a step that
  fails past its retries leaves it `stalled` with `lastError` until `resume`;
  `'{"backfillId": "...", "skipUser": true}'` leaves that user out). A long
  Talk's parts past the tenth go to the live extraction queue, still as its cost
  (`backfill` on the queue row). One run at a
  time. It reads only what the live path would and has not
  (`awaitsExtraction`), and every call records as the `backfill` cost feature.
  Admins do the same from `admin/memoryBackfill.ts`, audited, on the admin app's
  Memory backfill screen (`/memory/backfill`). Once a user's readers get
  their memory profile (`readsMemoryProfile` in `memory/gate.ts`), the Reflection
  Agent writes them no semantic profile version (no light pass, no consolidation
  write; calibration and Plus insights and emotional signatures go on), and a mirror
  records `memoryProfileVersion` in place of `profileVersion`. A memory profile
  starts from one item, so a user with sessions from before memory items
  (`historyUnread` in `memory/readMarks.ts`: the oldest session memory could read
  still waits for a backfill) keeps the semantic profile, read and written, until a
  backfill has finished with them (a `done` `memory_backfill_users` row); a run that
  named them and has not finished (waiting, paused, skipped) keeps it too. One who
  was not in the 90-day plan keeps it until a run names them. Forgetting anything ends it at
  once and for good (`semanticCut` on the row).
- Memory cost ledger (`memory/costLedger.ts`, #1076): every memory model or embedding
  call records through `recordMemoryCost` (or its `recordEmbedding` /
  `recordAnthropicCall` wrappers) from the action that made it, with a feature from
  `memory/costPrices.ts`; a new memory call adds its feature there. Prices live in
  that file, keyed by model id. It only measures, never blocks.
- Quote backgrounds (`convex/quoteBackgrounds/`, B18) are a catalogue per deployment:
  until `bun run quote-backgrounds:upload` has run there, `catalogue.list` is empty and
  the app shows only what it draws in code. The art goes through
  `quote-backgrounds:process` first; both scripts' headers say how.
- The daily quote push (`convex/dailyQuotes/push.ts`, B19) is swept every 15 minutes
  from `daily_quote_pushes`, one row per person who has it on, keyed by the next
  local slot. Change `notifications.dailyQuote` or the time zone only through
  `updateNotificationPrefs`, which keeps that row in step.
- Explore's "For the hour" (`browse/explore.getForHour`, B6) reads `audio_tracks.bestAt`
  (dawn/day/evening/late). Set it in the Kindling manifest or with
  `browse/explore:setBestAt`; there is no admin screen. Until three tracks carry a
  phase, the shelf fills from the New pool.
