# Where making a piece plugs into Xolace today

Researched 2026-12-02 for #981 (map #978, "let users make their own music (v1)").
Facts only, read from the code at `a4e11604` and from PostHog. No recommendations.
Paths are relative to `packages/backend/convex/` unless they start with `apps/` or
`docs/`. Tags: **[V]** read in the code or queried this session, **[U]** not verified.

## 1. How a music twig binds a track

**The flow** [V]

1. `ai/paths/generate.ts:139-144`: only catalog types that `bindTwig` can bind are
   offered to the model. A music twig is unbindable only when its topic has no
   active music track (`ai/paths/bind.ts:162-164`), so the model never sees a topic
   with an empty shelf.
2. The model (Haiku, `ai/providers/anthropic.ts:55`) picks 3–4 action types and
   writes a `why` line each (`ai/paths/generate.ts:157-168`).
3. `scoreTracks` embeds the session text once and searches only the namespace of
   each picked topic, `track:<music_topic_*>` (`ai/paths/trackSearch.ts:177-239`).
   Music tracks are indexed on title, tags, `whatItsFor`, `sound.heard` and
   `sound.lyrics` (`ai/paths/trackSearch.ts:49-68`). Each track's best-chunk score
   lands on `BindTrack.similarity`.
4. `bindTrack` (`ai/paths/bind.ts:138-199`):
   - The topic is the gate: tracks of `family: "music"` whose `topic` or
     `secondaryTopic` is the twig type (`:153-161`).
   - "Not twice in a row": drops tracks offered by this twig type last time and
     every track on the previous kindling (`:166-173`). `narrow` never empties the
     pool (`:92-96`), so a topic's only track still binds ("an only track binds",
     `:32`).
   - Tracks at or above `SIMILARITY_FLOOR.track` (0.3, `:70-75`, marked
     provisional) win, ranked in 0.05 bands (`similarityBand`, `:78`)
     (`:176-186`).
   - **Below the floor** (no candidate reaches 0.3, or the search failed or never
     scored the topic): it falls back to tag overlap. It counts the track's curated
     `tags` that match the session's emotions (plus parent families), thematic
     tags, compounding life areas, and the catalog entry's own emotions and themes
     (`:188-198`).
   - Unlike the read twig (`:222`), the track fallback has **no `score > 0` filter**,
     so a track with zero tag overlap still binds. Below the floor a music twig
     always binds to *something* in its topic.
   - `pickSeeded` breaks ties by re-offer, then demotes skipped slugs, then uses a
     deterministic FNV hash of the Understanding (`:245-277`).
5. The bound `{ slug }` is written to `path_steps.params` with the model's `why`
   (`ai/paths/generateDb.ts:330-332`).

**Is a below-floor bind detectable after the fact?** [V]

- **Not in Convex.** `path_steps` stores `actionType`, `order`, `params: { slug }`,
  `state`, `why` and a reserved `why_` (`schema.ts:2415-2427`). `paths` stores
  tokens, model and timestamps (`schema.ts:2440-2458`). No score or fallback flag
  is persisted. The session text is embedded and never stored (ADR 0021, comment
  at `ai/paths/generate.ts:115-117`).
- **In PostHog only.** `scoreTracks` writes one log per picked track twig:
  `{ actionType, search: "ran" | "failed", topScore?, fallback }`
  (`ai/paths/trackSearch.ts:161-166`, `:200-231`). It is sent as
  `path_generated.trackSearch[]`, with `pathId` and `sessionId`
  (`ai/paths/generateDb.ts:346-363`). `fallback` is
  `topScore === undefined || topScore < SIMILARITY_FLOOR.track`.
- **Caveats on that flag:**
  - It is computed over every track in the topic *before* the "not twice in a
    row" narrowing. If the only above-floor track was sitting out, the bind falls
    back to tags while the log says `fallback: false`.
  - It is logged for every picked track twig, including one later dropped as
    unbindable. But `path_generated` only fires when a kindling ships, so logs from
    no-ship runs are lost.
  - The client gets no signal: `paths.getActive` returns `params` and the track's
    `title` only (`paths.ts:121-145`).

## 2. How often music twigs bind below the floor

**Where the numbers come from** [V]

- PostHog, the org's only project ("Default project", id 396459).
- HogQL over `path_generated`, `ARRAY JOIN` on `properties.trackSearch`, music
  rows only (`actionType LIKE 'music_topic_%'`).
- The project's test-account cohort (275474) matched none of these events.

| Window (to 2026-12-02) | Kindlings with a track log | Kindlings with a music twig | Music twigs | Below the floor (`fallback`) | People |
|---|---|---|---|---|---|
| Last 30 days | 14 | 13 | 14 | **6 (43%)**, in 5 kindlings | 4 |
| 31–60 days ago | 16 | 10 | 11 | 11 (100%) | 8 |
| 60 days total | 30 | 23 | 25 | 17 (68%) | ≤ 12 |

**Score distribution, last 30 days** (all 14 music twigs had a score):

- **Above the floor (8):** 0.305, 0.331, 0.341, 0.353, 0.364, 0.366, 0.368, 0.388.
- **Below the floor (6):** 0.234, 0.239, 0.249, 0.287, 0.294, 0.298.
- The highest music score in 60 days is 0.388.
- `search: "failed"` never occurred.

**Context and limits**

- **The 31–60-day figure is not comparable.** Nine of those 11 music twigs have
  `search: "ran"` and no `topScore`: the topic had no track in its meaning index.
  The last one is dated 2026-10-28, which fits the index being filled after the
  track search shipped. `trackSearch` first appears in the week of 2026-10-19.
- **Volume is tiny.** There are 1–6 kindlings a week (kindling is Plus-only,
  `ai/paths/generateDb.ts:148`) from 4 people in the last 30 days, so 43% is
  6 of 14.
- **Staging data may be mixed in.** Every deployment's backend sends to a token
  in `POSTHOG_PROJECT_TOKEN`, and `docs/setup/staging.md:117` allows the dev
  value. The event carries no deployment or environment property, so these
  counts can't be split into production and staging.
- **Coverage of picks.** `hope_positivity` is 9 of the 25 music twigs. Its scores
  range from 0.142 to 0.368.

## 3. How talk holds, charges and releases credits

**The ledger** [V]

- `@clipin/convex-credits` (component `credits`). Only `credits/credits.ts`
  imports it (`:1-34`, `:69-72`).
- There are two namespaces: allotted (the default) and `purchased`.
- Calls used:
  - `balance`.
  - `reserve` (returns a `chargeId`).
  - `complete`.
  - `refund` (partial give-back).
  - `release`.
  - `grant`.
- Every call takes an idempotency `key`, an `owner` (the emotional profile), a
  `reason` and a `reference`.
- Reasons are fixed strings that are never renamed (`REASON`, `:49-60`).
- 1 credit = 1 talk second (`credits/config.ts:1-21`, ADR 0006).
- Allotments are 300 (free) and 1800 (Plus) a month.
- There is no music price in config. ADR 0006 says "a three-minute song about
  300".

**The talk lifecycle** [V]

1. **Start.** `talk/openings.ts:29-47` `reserveTalk`:
   - Calls `refill`, then gates on `TALK_MIN_TO_START` (throws `talk_time_used`).
   - Sizes the hold to `min(ceiling, balance)`.
   - Calls `credits.hold` (`credits/credits.ts:356-398`). The hold reserves
     allotted credits first, then purchased, under the key
     `talk:<sessionId>:<talkKey>:reserve` with reason `talk`, and inserts a
     **`talk_charges`** row (`schema.ts:3556-3580`: `sessionId` is required, plus
     `talkKey`, `reserved`, `purchasedReserved`, the charge ids, `startedAt` and
     `endedAt`).
2. **Close.** `markEnded` stamps `endedAt` (`talk/openings.ts:50-60`). While any
   open row has `endedAt`, the balance reads `settling`
   (`credits/credits.ts:241-244`). An opening that never connected is released at
   once (`talk/openings.ts:67-87`).
3. **Charge.** The ElevenLabs post-call webhook triggers `talk/time.ts:87-132`
   `settle`, which calls `settleHold(row, { used })` (`credits/credits.ts:539-557`).
   `finish` (`:478-530`):
   - Completes each bucket's charge and refunds the unused part as
     `unused talk time`.
   - Forfeits an allotted part from an earlier month.
   - Clamps a now-free user to the free allotment.
   - Deletes the row.
   `settleHold` then always calls `recordTalkUsage` (`credits/usage.ts`), which
   writes `talk_usage_months`.
4. **Lost webhook.** The hourly sweep releases rows older than 2 h and counts
   connected ones as unreported (`talk/time.ts:139-161`).

**What a second priced feature would meet on this path** [V]

- **`Hold = Doc<"talk_charges">`** (`credits/credits.ts:82`):
  - The hold row is the talk table, and its `sessionId` is required.
  - `heldSince` (allotment math, `:140-148`) and `settling` (`:241-244`) read only
    `talk_charges`.
- **`hold()` hard-codes talk:**
  - The key stem is `talk:…`, the reason is `REASON.talk` and the reference is a
    session (`:369-374`).
  - `keyOf` builds `talk:<session>[:<talkKey>]:<step>` (`:405-408`).
- **`settleHold` always records talk usage** (`:551-555`).
- **The activity groups by kind.** `credits/activity.ts` maps reasons to kinds
  (`:41-63`) and groups a talk's movements by key stem (`:73-74`). The
  `movementKind` union has no music kind. Unknown reasons read as `other`, which
  clients show as an adjustment (`:36-40`).
- **The balance query** `credits.balance.mine` returns `talkMinutes` next to
  `total` (`credits/balance.ts:22-47`).
- **The sweep and the webhook are talk-specific** (`talk/time.ts`).
- **The surrounding entitlements differ.** Talk is open to free users with credits
  (#967), but the player and kindling are Plus-only:
  - `paths.getBoundAudioTrack` calls `requirePremium(…, "audio playback")`
    (`paths.ts:262-263`).
  - `apps/mobile/src/features/player/use-player.ts:41-53` sends a free user to
    `/upgrade`.

## 4. Can `/player`, `audio_tracks`, peaks and listens play a piece as-is?

**How playback works today** [V]

- **Routing.** A music twig routes to `/player` with `{ slug, stepId }`
  (`apps/mobile/src/features/kindling/twig-links.ts:31-38`).
- **Loading.** The player and now-playing store are keyed only by `slug`.
  `use-track-playback.ts` calls `api.paths.getBoundAudioTrack({ slug })`.
- **What `getBoundAudioTrack` does** (`paths.ts:259-314`):
  - Looks up `audio_tracks.by_slug`, requires `active`, and signs R2 URLs for
    `key` and `thumbKey` (1 h TTL).
  - Returns family, title, duration, peaks, licence attribution, crisis line and
    `trackId`.
  - **Checks no ownership.** Any Plus user with the slug can play any active row.
- **Writing a row to `audio_tracks`** (`schema.ts:171-262`):
  - Required fields: `key` and `thumbKey` (R2), `sha256`, `thumbSha256`, `slug`,
    `title`, `topic`, `family`, `durationSec`, `active`, `tags` and `sourceTags`.
  - Music needs a `licence` at write (`lib/validators.ts:255-266`: artist,
    source, URLs, `acquiredAt`).
  - The table is **cascade-exempt and shared by every user** (`schema.ts:176-179`):
    no profile or session id, and it survives wipe and account deletion.
- **Everything else that reads `audio_tracks`** queries the shared catalogue:
  - Browse, Explore, hubs and search: `browse/*`, `library/*`, the `search_searchText`
    index.
  - The meaning index (`ai/paths/trackSearch.ts`) and the binder's whole-table
    read (`ai/paths/generateDb.ts:195-205`).
  - The admin and imports.
  - An active row there would be offered to everyone.
- **Peaks.** Only support tracks are measured (`audio/trackPeaks.ts:22-29`). The
  player draws music as a plain line whatever `peaks` holds
  (`apps/mobile/src/features/player/player-model.ts:40-42`). Uploads accept only
  MP3 and WAV (`audio/formats.ts`).
- **Listens.** `audio/listens.ts:12-26` `recordListen({ trackId: Id<"audio_tracks"> })`
  logs a `listen` activity for streaks and First listen. It works for any
  existing `audio_tracks` row.
- **Progress.** `audio/progress.ts:43-54` writes nothing for music (it loops).
- **Completing the twig.** `use-track-playback.ts` calls `paths.completeStep` on
  finish when the player was opened with a `stepId`.

**What this means for a piece** [V]

- As-is, a piece can only play if it is an `audio_tracks` row with a slug and R2
  keys.
- Such a row is public to the catalogue and to every Plus user's binder.
- Its contract (`trackId: Id<"audio_tracks">`, a `licence` validator shaped for
  bought tracks, required thumbnail keys) is tied to the library catalogue.

## 5. What a Kindling path knows about its session, and Vault mode

**What the server has at generation time** [V]

`GenerateContext` (`ai/paths/generateDb.ts:32-45`, built at `:207-238`) holds:

- **The Understanding** (`emotional_metadata`, `schema.ts:813` onward):
  - `primaryEmotion`, `secondaryEmotion` and `granularLabel`.
  - `intensity` and `specificity`.
  - `thematicTags` and `userLanguageTags` (the person's own words).
  - `temporalContext`, `supportNeed`, `safeguardLevel` and `suggestedSpecialty`.
- **The rendered semantic profile** ("what Xolace knows over time").
- **Compounding domains** touched, with duration and state. There are none on
  elevated or crisis sessions, or when `kept === false` (`:116-132`).
- **History:** skips, last offers and re-offers.
- **`sessionText`:** the accumulated `rawInput` plus refinement turns, the text
  the classifier read (`:242-259`).

**What is persisted on the path afterward** [V]

- `paths.sessionId`, `path_steps.why` (model-written, about the person), the bound
  slug and `actionType`.
- A later job can re-read the session, its Understanding and its turns while the
  session exists. `paths` and `path_steps` are in `SESSION_CASCADE_TABLES`
  (`schema.ts:2433-2438`), so they go with the session's retention.
- The client's `getActive` returns `sessionId`, `why`, `title` and `params`
  (`paths.ts:148-153`).

**Where that context already goes** [V]

- **Anthropic:** the Understanding block (feeling, intensity, themes, the user's
  words in quotes, focus, compounding) and the semantic profile
  (`ai/paths/prompt.ts:143-174`).
- **OpenAI embeddings:** the session text, `text-embedding-3-small`
  (`ai/helpers/embedSessionText.ts`, `rag.ts:60`).
- **ElevenLabs:** nothing from Kindling. ElevenLabs is used today for talk (agents
  key), TTS, vent and dictation (`ELEVENLABS_VOICE_API_KEY`, `ELEVENLABS_AGENTS_API_KEY`).

**Existing privacy controls that shape it** [V]

- **`preferences.personalMemoryEnabled`** (`schema.ts:2592-2595`):
  - Off means metadata-only episodic memory.
  - In Kindling it only drops episodic match keys from history
    (`ai/paths/generateDb.ts:181-187`).
- **`sessions.kept === false`** ("burned"/vent-originated, `schema.ts:3224-3228`):
  - Excluded from episodic embedding (`episodicMemory.ts:92`), follow-ups and
    insights.
  - Kindling drops its compounding context.
- **`safeguardLevel`:**
  - Any level drops try-this twigs (`ai/paths/generate.ts:137-144`).
  - Elevated or crisis also drops reads and compounding
    (`ai/paths/generateDb.ts:104-106`).
- **`rawInput`** is stored as plaintext, encrypted at rest by Convex
  (`schema.ts:3084-3085`).

**Vault mode** [V for the decision, not implemented]

- **There is no Vault mode in the code.** No match for "vault" in
  `packages/backend` or `apps/mobile/src`.
- **It exists as a decision (2026-11-03)** in `docs/research/sample-apps/README.md:48`:
  "Vault mode: yes, as an informed opt-in". Processing stays on the device, and
  users are told that server-side escalation doesn't see Vault content.
- **The rule it sets** (`docs/research/sample-apps-claude.md:1456-1458`): ideas
  that read personal data should respect it, and "what can't leave the phone is
  either computed on the phone or not computed at all".
- **The sketched shape** (`docs/research/sample-apps/features.md:55-56`):
  - A local model, with only a consented aggregate (mood, intensity) synced
    through a new optional field.
  - The open blocker is that crisis escalation is server-side
    (`ai/safeguard.ts`).
- **What this would mean for a piece.** By that decision, a Vault session's text,
  and anything derived from it server-side, would not exist on the server to
  draft a description from. Only a consented aggregate would. This is inferred
  from the decision text, since no field or code exists yet [U].
