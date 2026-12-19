# Where a support kit could plug into Xolace

Inventory for [#1184](https://github.com/xolace-official/xolace/issues/1184), on the map
[Support Kits v1](https://github.com/xolace-official/xolace/issues/1181). Read on
2026-12-19 against `dev` at `b7df092ac`. It feeds the grilling
[How support kits weave into the rest of Xolace](https://github.com/xolace-official/xolace/issues/1189).

**Question:** which Xolace systems could a **support kit** plug into, and what does each
make possible that a shareable list elsewhere could not?

For each system: what it does today, the touchpoint a kit would use, one or two ideas,
and the cost (contract, surface, safety rule). What the code does is read from the repo.
Ideas are proposals for the weave grilling, not decisions. Content keys (exercise titles,
track and read slugs, piece ids, specialties) are already listed on
[What a support kit can hold](https://github.com/xolace-official/xolace/issues/1183) and
not repeated here. Paths are under `packages/backend/convex/` unless they start with
`apps/`.

## What a list elsewhere can't do

A list in Notes or on TikTok can name the same exercise or song. Only Xolace can:

1. **Learn which item works for this person.** Outcome events already move a tool's
   weight from follow-up answers (lighter +0.1, still with it −0.05, heavier −0.15).
2. **Know when to offer it.** Upcoming events and anticipated moments already pair a
   hard time with "the tool that helped" (`momentsNow`'s `helpedWith`).
3. **Ask afterwards.** A tool-anchored follow-up and its next step already exist. A
   stress experiment is that card, offered on purpose.
4. **Bring in a person.** A Xolacer chosen by specialty when the item is opened.
5. **Stay quiet when it matters.** The safeguard, the escalation hold and the memory
   gate already outrank everything else.

Most of the work is wiring. The loop for tools (keep, weigh, offer in a check-in, credit)
was built for kits in #1079. What's missing is a writer for it, a way for a tool to point
at content, and "used" signals from the screens where items are actually done.

## Gaps the weave grilling must settle

These cut across systems and came out of the sweep. Each is a fact about today's code.

1. **A tool can't point at content.** `memoryItemToolValidator` is
   `{name?, whenToUse, steps[], howToTell?}`. Nothing names an exercise, track, read,
   piece or specialty. A Xolace kit item needs a new optional field (additive).
2. **Doing a Xolace item never marks a tool used.** `usedAt` is set only by session
   extraction (`memory/items.ts`) and a check-in's "I'll do it" (`followUps/nextStep.ts`
   `startTool`). Finishing a sit, read, listen, twig or bridge doesn't set it. Credit
   depends on `usedAt`, so an installed kit tool that's done in-app **never earns
   credit** unless those screens call `markToolUsed`.
3. **Kit tools would reach the memory profile.** `memory/profile.ts` builds from
   `rememberedItems` (`memory/gate.ts`), which reads every latest item with no type or
   source filter. A kit tool's line ("box breathing calms them") could be written back
   as if Xolace had learned it about the person. That breaks "a kit adds tools, never
   facts".
4. **"Safeguard engaged" has two meanings in code.** `lib/offerSafeguard.ts`
   `safeguardActiveOn` reads only the latest session (`escalationTriggered`, or
   `safeguardLevel` elevated or crisis). It gates Plus and gift offers. The outreach
   router's hold (`outreach/router.ts`, `ESCALATION_HOLD_MS`) is 72 hours, or until an
   escalation-derived card is answered. In-app and outbound kit offers need to pick one
   rule, or both.
5. **Nothing makes installed kits private on public surfaces.** ADR 0005 lets a widget,
   lock screen or push show anything the app shows, except acute or escalation-derived
   card text and compounding domains. Naming a kit or a kit item outside the app is
   allowed by default. The nearest guard is `touchesCare` (`memory/itemPolicy.ts`),
   used for event check-ins and tool-anchored check-ins. Kit names like "after a
   breakup" or "can't sleep" would need it or a new exception.
6. **Personal memory off removes kit tools.** Turning off personal memory purges all
   memory items, kit tools included. Decide whether an installed kit survives as a
   plain list when memory is off.
7. **No uninstall path.** Deletion, data wipe and memory off already drain kit-source
   items. Nothing yet purges by `installId`. Any new table (installs, kits, reviews)
   must be listed in `jobs/accountDeletion.coverage.test.ts`.
8. **Nothing backs the credit line.** There's no first name or campus stored. The
   display name is a generated nature word, and `preferredName` is private. The letter
   check treats a school as identifying, so "first name plus campus" runs against an
   existing rule. There's no partner table and no vetting record. Becoming a Xolacer is
   one boolean (`users.isXolacer`) set by deploy key, with no audit row.
9. **`recall(..., { tools: true })` has no production caller.** Tools reach Talk and
   the mirror only through the memory profile and the one tool `aroundNow` pairs with
   a moment.

## Systems

### 1. Memory tools and outcome events

- **Today:** a `tool` memory item is kept when a user says something helped, stamped
  `usedAt` for that session. Each answered follow-up writes one `memory_outcome_events`
  row, moving the tool's weight (0.1 to 1). Tools are offered only inside a check-in:
  the next step after a not-good answer (`followUps/nextStep.ts`) and "What helped?"
  after a good one (`followUps/whatHelped.ts`). `isTold` (`memory/itemPolicy.ts`) lets
  only told tools be offered or credited. Confirmed kit tools qualify.
- **Touchpoint:** insert `memory_items` with `type: "tool"`, `status: "confirmed"` and the
  `kit` source (`memory/itemValidators.ts`). Use `markToolUsed`, `toolsToOffer` and
  `fittingTools` in `memory/tools.ts` and `memory/gate.ts`. A test already inserts a kit
  tool by hand (`memory/tools.test.ts`).
- **Ideas:** kit items rank beside the user's own tools in the check-in's tool sheet, and
  the ones that help rise for that person. Later, the same outcome rows, counted across
  people, give creators their private "helped" number.
- **Cost:** a content-pointer field on the tool (gap 1), an install mutation, and an
  exclusion of kit tools from the memory profile (gap 3). Crisis sessions and acute cards
  already earn no credit.

### 2. Upcoming events and anticipated moments

- **Today:** an upcoming event is a stated, dated item. An anticipated moment is
  inferred (Sunday evenings, exam season) and held back until its third sighting.
  Both plan `event_check_ins` rows, which a 15-minute cron turns into event check-in
  outreach (`memory/checkIns.ts`). `momentsNow` pairs each moment with the tool that
  helped, and `aroundNow` renders it for the mirror, Talk and Telegram
  (`EVENT_READERS`).
- **Touchpoint:** `helpedWith`, the `aroundNow` block, and `event_check_ins` as a
  trigger.
- **Ideas:** the night before an exam the user told Xolace about, the event check-in
  offers one item from their exam kit. When a user installs a kit for a need that
  matches an anticipated moment, that moment's `helpedWith` can draw from the kit
  before any outcome exists.
- **Cost:** none for the contract if the kit item is a tool. Copy needs a rule:
  sensitive dates are never anticipated, the lock screen says when and never what, and
  Telegram never names the event. Moment check-ins are capped (once a fortnight per
  moment, once a week overall), and a kit offer must share that budget.

### 3. Follow-ups, check-ins and the stress experiment

- **Today:** a follow-up card has one anchor: an upcoming event, a tool, a told item,
  or the mirror (`followUps/anchors.ts`). It never anchors on a tool the user didn't
  use that session, because that would be advice. The answer credits the tool, and the
  next step can offer another.
- **Touchpoint:** the tool anchor and `resolveCardCore` (`followUps/resolve.ts`); the
  tool sheet in `apps/mobile/src/features/coming-back/`.
- **Ideas:** a **stress experiment** is a tool-anchored card created when Xolace offers a
  kit item on its own and the user takes it. "I'll do it" already sets `usedAt` and
  opens a 7-day credit window, so the anchor rule holds.
- **Cost:** a new card origin (additive), plus the decision on when Xolace may offer an
  item unasked. That decision belongs to
  [When Xolace offers a support kit item](https://github.com/xolace-official/xolace/issues/1195).

### 4. The free next step after the mirror, and session end

- **Today:** after Reflect's mirror, the free next step is the solo path, "Sit with
  this": one exercise chosen by `exercises/match.ts` `matchExercise`, with grounding
  forced for a flagged session (`ai/mirrorPlan.ts`). Session end
  (`apps/mobile/src/features/session-end/`, `nextKey`) then offers Kindling, a Xolacer,
  letters, a steadiness unlock, and the Plus or gift offer. All of these are hidden
  after a flagged session (`endSafeguard`).
- **Touchpoint:** the exercise slot on the solo path; a new card in `nextKey`.
- **Ideas:** if the user holds a kit tool that fits the session better than the matched
  exercise, the solo path offers it ("from your exam kit"). This is the free, everyday
  "right moment" that doesn't depend on Plus Kindling. Session end could offer to turn
  a tool the user confirmed in this session into a kit (kits that make themselves).
- **Cost:** the matcher reads tools through the memory gate (mirror is already a
  reader). A flagged session keeps grounding only.

### 5. Kindling

- **Today:** for Plus users after a qualifying session. One Haiku call picks 3 or 4
  action types from `ai/paths/catalog.ts` (`try_*` in `ai/paths/tryThis.ts`), and
  `ai/paths/bind.ts` `bindTwig` picks the concrete content by tags and embeddings, with
  no model call. `ai/paths/generateDb.ts` `getContext` reads Understanding, the memory
  profile, compounding and history. It never reads tool items. `skipStep` feeds the
  binder's skipped slugs. Any safeguard level drops try-this twigs; elevated or crisis
  also drops reads.
- **Touchpoint:** the binder's candidate pool and `reofferSlugs`, or a new catalog action
  type, "one of your tools".
- **Ideas:** Kindling prefers a twig from an installed kit that fits, labelled with its
  kit. The `try_*` catalog is already a curated set of plain items, which is a ready
  source of plain items for Xolace's own kits.
- **Cost:** a `getContext` read of tools through the gate, and a binder change. Plus
  only, because Kindling is.

### 6. Sit with this, exercises and Trusted Bridge

- **Today:** finishing a sit records `recordActivity("sit_with_this")` (streak and
  achievements only), plus `completeStep` when opened from a twig. There's no
  per-exercise record and no "this helped". `getStandalone` and `completeStandalone`
  accept only `title: "reset"`, on purpose, so the catalogue can't be listed. Trusted
  Bridge (`apps/mobile/src/features/care/bridge/`, `ai/bridge.ts`) calls `completeStep`
  and keeps nothing else. Opened-from sources are in `sit-model.ts` `OPENED_FROM`.
- **Touchpoint:** widen `getStandalone` to any kit-referenced title (additive), add a
  `from: "kit"` source, and call `markToolUsed` on finish.
- **Ideas:** opening an exercise from a kit and finishing it marks that tool used, so the
  next check-in can ask about it.
- **Cost:** a contract widening, and the "used" hook (gap 2).

### 7. Lantern and the player

- **Today:** `library/reads.ts` `record` keeps opened, position, finished, saved and a
  **helped** toggle (private). "N found this helpful" shows only at or above
  `HELPED_FLOOR`. Recommendations are deterministic (`library/home.ts`,
  `library/next.ts`). Listens give streak credit only (`audio/listens.ts`). A free user
  never gets a track URL; `paths.getBoundAudioTrack` is Plus only. The reader and the
  player both take an optional `stepId`.
- **Touchpoint:** a kit parameter beside `stepId` on both screens; the reader's
  `helped`.
- **Ideas:** a read's "helped" toggle, opened from a kit, also credits the kit tool. It
  is the only "this helped" signal on content today.
- **Cost:** track items are Plus-only to play, so a free user's kit with a track needs
  a locked state or a rule. Explore's "Don't use my sessions here" setting must also
  apply to kit suggestions.

### 8. Make and pieces

- **Today:** a piece is the maker's alone (`pieces/pieces.ts` `playable`/`listen`, via
  `readyOwn`). Deleting it hard-deletes the row and its audio. ADR 0008 keeps pieces out
  of `audio_tracks`, which is shared and survives account deletion. The library player
  is keyed by slug with no ownership check, so a piece can't use it.
  `pieces/kindling.ts` already lets a music twig offer "Make one for this".
  `pieceOriginValidator` is `make` or `kindling`. Prior research:
  `docs/research/music/xolace-integration-points.md` on `research/xolace-integration-points`.
- **Touchpoint:** a new `kit` piece origin (additive); a share grant to installers.
- **Ideas:** "Make one for this kit": a maker scores their own kit with a piece. In the
  maker's own copy this works today.
- **Cost:** playing a piece for anyone else needs a sharing model that doesn't exist,
  plus [#1185](https://github.com/xolace-official/xolace/issues/1185)'s ElevenLabs
  clearance for the shelf. A kit item must tolerate the piece being deleted.

### 9. Xolacers and their chat

- **Today:** peer volunteers with a public profile (name, bio, photo, up to 3 of
  `lib/specialties.ts` `SPECIALTIES`). Users request a chat, with caps, adults only
  (`xolacerChat.ts`). Xolacers publish nothing but their profile. Kindling already
  resolves "a Xolacer by specialty" when the twig is opened (`ai/paths/bind.ts` →
  `ai/xolacers/suggest.sessionSuggestion`).
- **Touchpoint:** the same specialty resolution for a kit item; `isXolacer` plus a
  complete, active profile as the credential for Xolacer-made kits.
- **Ideas:** a Xolacer-made kit's last item is "talk to me", which opens a request to
  that Xolacer. A Xolacer's profile lists the kits they made.
- **Cost:** a publishing right for Xolacers (admin), an audit row for granting it
  (gap 8), and adults only, because chat is.

### 10. Letters and peer reflections

- **Today:** letters go through `letters/decide.ts` `checkLetterText`, a pure check that
  looks for contact details, links, identifying details, selling, medical and graphic
  content. Held letters go to `letter_reviews`, with strikes and pauses
  (`letters/strikes.ts`) and audited admin reads (`admin/letters.ts`). Reviewed text is
  deleted 30 days after the decision. Peer reflections are flagged by three reports. Gifts
  already reuse the letter check for signatures (`gifts/sign.ts`).
- **Touchpoint:** `checkLetterText` for a kit's title, items and maker's note; the
  review, strike and pause pattern for the shelf queue and for kit reports.
- **Ideas:** run every submitted kit through the letter check before a person reviews
  it. Show a kit's installers one "you're not alone" line from someone it helped.
- **Cost:** a new review table modelled on `letter_reviews`. The letter review functions
  have no admin UI, and flagged reflections have no review path at all.

### 11. Outreach

- **Today:** every outreach goes through `outreach/enqueue.ts`. The router
  (`outreach/router.ts`) checks, in order: account deleted, the escalation hold and
  dormancy, the per-intent toggle, a rate bucket, then the channel walk. Event check-ins
  are capped at 1 a day. Push and Telegram have a quiet window. Email takes only the
  welcome, and Telegram only intents a person can answer in the chat
  (`outreach/channels.ts`). Gentle return and pattern nudges skip a day an event
  check-in speaks (`jobs/notificationTriggers.ts`).
- **Touchpoint:** a new intent with its own bucket, toggle, `CHANNEL_INTENTS` entry and
  stand-down, modelled on event check-ins.
- **Ideas:** a stress experiment's follow-up nudge on Telegram ("did the walk help?"),
  answerable in the chat, crediting the tool.
- **Cost:** a contract addition and copy under ADR 0005 and gap 5. The rule of one voice
  a day must include kit offers.

### 12. Widgets and quick actions

- **Today:** `widgets/snapshot.ts` `get` returns an ADR 0005-filtered snapshot. The app
  writes it to the widget only while open. The headline order is follow-up, letter,
  streak at risk, new badge, then a showing-up fact
  (`apps/mobile/src/features/widgets/widget-headline.ts`). Quick actions are a
  permanent, append-only list: vent, talk, sit, checkIn
  (`apps/mobile/src/lib/widgets/widget-configuration.ts`). The payload is "the same
  words for everyone".
- **Touchpoint:** a new snapshot key and headline kind; a new quick action.
- **Ideas:** a pinned widget whose quick action opens "my kit", showing no kit name.
- **Cost:** a widget is a public surface, so it may name no kit or item unless gap 5 is
  settled that way.

### 13. Day-shape and daily quotes

- **Today:** the day-shape is a fixed enum that names nothing (`building_today`,
  `tender_today`, `after_hard`…), derived in `memory/gate.ts` and used only in the daily
  quote prompt (`ai/quotesPrompt.ts`). Quotes are written nightly; the personal one is
  Plus only. Quote backgrounds carry a per-row `plus` flag.
- **Touchpoint:** the day-shape as a timing signal for in-app kit offers.
- **Ideas:** on a `building_today` day, Today offers one item from the matching kit.
- **Cost:** a read only, no new contract. Low value on its own: it's the same signal
  events already give.

### 14. Achievements, sparks and streaks

- **Today:** a code catalog (`achievements/catalog.ts`) with permanent ids. The
  "Exploring" firsts include `first-exercise`, `first-kindling` and `first-letter`.
  `awardAchievement` is the single idempotent write. Streaks count `activity_log` action
  types (`streaks/activityLog.ts`).
- **Touchpoint:** new catalog entries awarded in the install, use and make mutations;
  a new activity type (additive).
- **Ideas:** "first kit made", "a kit you made helped someone" (from the private count),
  and using a kit item keeping a streak.
- **Cost:** small. Achievements reward showing up, never struggle, and may show on
  public surfaces, so an achievement's name must not reveal the need ("first exam kit"
  would).

### 15. Gifts and share links

- **Today:** a gift link is `https://www.xolaceinc.com/gift/<code>`. The marketing site,
  outside this repo, reads it server-side through `http.ts` → `gifts/lookup.ts`, with a
  bearer secret, a hashed per-visitor rate limit and a returns validator as the
  allow-list. In the app, `+native-intent.tsx` rewrites the link, and the code waits on
  the device until sign-up and onboarding (`features/gifts/link/pending-gift.ts`).
  Android carries it through install with the Play install referrer. Lantern shares use
  the same route (`library/preview.ts`, `lib/lantern-share-links.ts`).
- **Touchpoint:** the same pattern for `/kit/<code>`, as
  [#1187](https://github.com/xolace-official/xolace/issues/1187) concluded.
- **Ideas:** a kit can travel with a gift ("a Plus month and my exam kit"). This is on the
  map's out-of-scope list.
- **Cost:** a public read in `http.ts`, a page on the marketing site, or a client-only
  page in `apps/web`. `apps/web` has no dynamic public page, and any page there must
  survive the static export.

### 16. Talk

- **Today:** a Talk loads memory once (`talk/remember.ts` `talkPreload`, reader `talk`),
  including the memory profile and the `aroundNow` block, and adds recall hits per
  turn. A check-in can be carried in (`checkInForTalk`). The companion's own tools are
  only `rename`, `set_person_name` and `slow_down`. It must never expose the machinery
  ("my notes say").
- **Touchpoint:** a block in the preload, like `aroundNow`, of the user's best-fitting
  tools, kit ones included; `recall` with `tools: true`.
- **Ideas:** when a user describes the moment a kit was made for, the companion suggests
  one item in its own voice, and a tool-anchored check-in follows if they take it.
- **Cost:** prompt work and gap 9. Elevated and crisis Talk words never enter memory,
  and no kit offer is made under the safeguard.

### 17. Today and Explore

- **Today:** Today modules are the hero, campfire, Kindling, the listen rail, moments,
  the word (daily quote), finding and rekindle
  (`apps/mobile/src/features/today/use-today-modules.ts`). Explore has continue, for
  you, for the hour, short, featured and new shelves (`browse/explore.ts`), browsable
  by all and gated at playback.
- **Touchpoint:** a Today slot (the `today-slot.tsx` pattern), and an Explore shelf for the
  kit shelf's entry point.
- **Ideas:** "Your kits" on Today, ordered by what fits now; the shelf "browsed by need"
  as an Explore section.
- **Cost:** mobile only. Settled by
  [The shelf and a support kit's page](https://github.com/xolace-official/xolace/issues/1192).

### 18. Plus and credits

- **Today:** one seam, `lib/premium.ts` (`hasPremium`, `requirePremium`). Plus gates
  Kindling, the personal quote, audio playback, emotional signatures, event pushes that
  name the event, compounding insights, larger rate buckets and some channels. Credits
  are Talk seconds only (ADR 0006); everything else sits behind Plus.
- **Touchpoint:** `hasPremium`, or a per-item `plus` flag like quote backgrounds.
- **Cost:** kits cost nothing per use, so the line is free versus Plus, not credits.
  A free user's kit holding a track hits the playback gate either way.

### 19. Safeguard and escalation

- **Today:** see gap 4. `safeguardActiveOn` is mirrored on mobile in `session-end-model.ts`,
  `plus-offer-policy.ts` and `gift-offer-policy.ts`. The outreach hold is
  `ESCALATION_HOLD_MS`. The memory gate keeps crisis words out of memory.
- **Touchpoint:** a kit offer policy beside the Plus and gift offer policies, on the
  same gate.
- **Cost:** none new, once gap 4 is decided.

### 20. Deletion, forget and personal memory

- **Today:** account deletion, data wipe and personal memory off drain every memory
  item, kit ones included (`memory/items.ts` `drainMemoryItems`; covered in
  `itemPurges.test.ts`). Forget hides an item at once, purges it after 7 days and adds
  it to the do-not-record list (ADR 0012, `memory/forget.ts`). Kit tools rest on no
  session, so deleting a session leaves them.
- **Touchpoint:** an uninstall that purges by `installId`; each new table registered in
  `jobs/accountDeletion.coverage.test.ts`.
- **Ideas:** forgetting a kit tool removes it from that install only, and the install
  shows it as removed.
- **Cost:** gap 6 and gap 7. Forgetting a kit tool should probably not add it to the
  do-not-record list as if it were something the user said.

### 21. Admin, moderation and takedown

- **Today:** one role, admin (Clerk `publicMetadata.role`, `lib/adminAuth.ts`). Queues
  exist for product feedback (which includes concerns and flags about a person) and
  escalations. The library editorial flow (`admin/library.ts`: `publish`, `retire`,
  `markSafetyReviewed`, `recordConsent`) is the closest publish and takedown model.
  `admin_audit_log` is append-only, with a fixed action union. The word "takedown"
  appears nowhere.
- **Touchpoint:** a kit review queue on the letter review and library editorial
  patterns; new audit actions (additive).
- **Cost:** admin UI for review, takedown that reaches installed copies
  ([#1186](https://github.com/xolace-official/xolace/issues/1186)), and partner and
  Xolacer publishing rights. That work is still under "Not yet specified" on the map.

### 22. Analytics

- **Today:** one typed PostHog module per feature with an `*_EVENT_KEYS` allow-list.
  The `distinctId` is the profile id. A crisis sends no event, and no user words are
  ever sent (`.agents/rules/analytics.md`).
- **Cost:** a `kitId` is curated content, so the rules allow it. Tied to a profile id,
  though, it is exactly "which kits someone installed". That needs a decision before
  the events are specified.

### 23. Profile identity

- See gap 8. The credit line needs new fields and a decision. Campus clashes with the
  letter check's rule that a school is identifying.

## Not found

- **Timers:** none exist. A plain item's timer would be new.
- **A deferred deep-link service:** none; see #1187.
- **Partners:** only in research (`docs/research/sample-apps-claude.md`,
  `docs/research/memory/support-kits.md`).
- **A Vault mode:** not in code, though research mentions it.
