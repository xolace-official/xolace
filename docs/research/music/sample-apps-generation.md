# How the sample apps generate media and charge for it

Researched 2026-12-02 for #980 (map #978, "let users make their own music"). Primary
source is each repo's code. Repos are in `~/Developer/XolaceInc/sample apps/`, except
Inkigo, which is in `~/Developer/Code/React-Native/Code-with-beto/`. Paths are relative
to each repo's root. Line numbers are as of this date.

ElevenLabs Music API facts come from the repo's `music` skill
(`.agents/skills/music/SKILL.md`, `references/api_reference.md`), not from the sample
apps.

## Answer in short

| Mechanic | Best source | Borrow? |
|---|---|---|
| Price before generating | oyelo `GenerationReviewView.swift` + `GenerationPlan.swift` | **Yes, the principle:** one function computes both the price shown and what's sent. The sheet is a deliberate spending step with the confirm button off until a price exists. Xolace's price is exact, not an estimate |
| Start playback before the rest renders | oyelo `TextChunker.swift` (sections that grow: 400 → 900 → 1,800 → 3,000 bytes) | **Outcome yes, method no.** Separate calls don't make one continuous song. Use ElevenLabs `music.stream` / `compose_detailed_stream` instead |
| Layered prompt | Inkigo `lib/prompts/build-layered-prompt.ts` | **Yes, mapped onto the composition plan.** Fixed Xolace layers kept as constants, the maker's words in one layer only, built by one pure function |
| Prompt improver | Inkigo `src/app/api/prompt/improve+api.ts` | **Partly.** Keep "fall back to the original on any failure". Don't copy the silent server-side rewrite: Xolace's draft must be shown and editable before generate |
| Generation review / retry | oyelo request journal (`GenerationController.swift`) | **Yes, the honesty:** an interrupted request is "may have been charged", not a failure, and a retry needs consent. For Xolace that becomes a hold that a sweep releases |
| Lyrics highlighted during playback | oyelo `PlayerLyricsView.swift` | **Yes, the view's behaviour.** Swap its estimated timing for ElevenLabs word timestamps (`with_timestamps`) |
| Reserve, then complete or release | convex-credits (`reserve` / `complete` / `release`) | **Already in Xolace** (`@clipin/convex-credits`, wrapped by `credits/credits.ts`). A piece needs its own fixed-price hold, keyed on the generation, plus a sweep |
| Credit packs | Inkigo `plans/credit-pack-monetization/` | Xolace already has packs. Borrow only "out of credits → pack sheet with the right pack preselected" |
| Loops, ambient beds, "blend, don't list" | endlessly | Prompt rules for the description drafter: **yes**. Ambient bed under another track: **later** (pieces under Sit/Vent/Reflect). Sound-effects `loop: true`: **not for v1 pieces** |

---

## endlessly (AI story app; Expo client + Hono server)

**What it does.** Generates a kids' story (text, images, narration and an ambient
soundscape per chapter) from a form of options. Nothing is charged: there are no
credits, no paywall and no server-side state.

**How.**

- **Sound generation, two providers.** `hono/src/routes/text-to-sound-effects.ts:11-59`
  calls ElevenLabs' sound-effects endpoint (`/v1/sound-generation`), not the Music API,
  with `loop: true` and `prompt_influence: 0.3`. Lines 61-135 call Stable Audio 2.5 on
  Replicate and poll every 3 s, up to 90 times. Both return the audio as base64 inside
  JSON. The client always asks for Replicate (`utils/audio-generator.ts:96` and `:166`,
  `provider: 'replicate'`), so the ElevenLabs loop path is never used by the app.
- **"Blend, don't list."** `constants/storyPromptRules.ts:49-76` tells the text model to
  describe one integrated soundscape under 150 characters ("soft ocean waves with gentle
  wind…") and never a list of separate sounds joined by "and". These descriptions
  become the sound prompts.
- **Moderation after generation.** `hono/src/routes/text-generation.ts:100-113` runs
  `omni-moderation-latest` on the generated story and returns 400 if it's flagged.
- **The client drives the pipeline.** `hooks/useCreateStory.ts:63-130` runs text, then
  images, then audio one after another, with a stage store for the progress UI
  (`store/useGenerationProgressStore.ts:3-10`). In `utils/audio-generator.ts:205-232`
  each chapter's narration and ambient failure is caught and turned into `null`, so a
  story can end up partly silent without the user knowing.
- **Layered ambient audio.** `hooks/useAmbientAudio.ts:84-88` plays the chapter's
  ambient file with `loop = true` at volume 0.2 under the narration, and a slider
  changes the volume (`:114-118`, `components/view-story/AmbientVolumeSlider.tsx`).

**What fits a piece.**

- Borrow the **"blend, don't list"** rules for the step where Xolace drafts a
  description, and the **stage store** for the generation card's progress (writing
  lyrics → composing → ready).
- Borrow **moderating drafted lyrics** before the maker sees them (moderation of the
  maker's own lyrics is a safety-ticket question, not this one).
- Don't copy: orchestration from the client, swallowed failures, base64 over JSON. A
  charged generation must run in a Convex action, store the audio in our own storage
  (the community-library groundwork on #978 requires it) and fail loudly so the hold is
  released.
- Later: the ambient bed (loop plus a volume slider) is the pattern for playing a piece
  under Sit, Vent or Reflect, which #978 lists under "Not yet specified".
- `loop: true` belongs to sound effects, which are short soundscapes. A v1 piece is
  music from the Music API, so it isn't relevant to v1.

## oyelo (native iOS read-it-to-me app; bring your own key)

**What it does.** Turns saved articles into narration with the user's own Gemini,
OpenAI or ElevenLabs key. Requests go from the device to the provider. Oyelo sells no
credits (`docs/MONETIZATION.md:5`: "Do not sell hosted credits at launch"), so "pay"
here means "spend your own provider allowance".

**How.**

- **A deliberate spending step.** `Oyelo/Features/GenerationReviewView.swift:3` is
  documented as "An explicit spending decision. Connecting a provider never starts a
  paid request." The confirm button is disabled until a plan exists and something is
  missing (`canGenerate`, `:68-78`). The sheet shows:
  - provider and voice (`:371-396`);
  - a "Generate through N%" slider with "about N minutes of new audio" (`:398-442`);
  - an estimated cost row (`:141-145`, `NarrationEstimateRow` in
    `Features/ArticleDetailView.swift:311-338`).

  The estimate is labelled "Approximate usage, not a quote" (`Core/NarrationPricing.swift`).
- **One plan drives both.** `Core/GenerationPlan.swift:21`: "The same plan drives the
  confirmation estimate and the requests actually dispatched." The sheet re-plans on
  every option change (`GenerationReviewView.swift:503-519`).
- **Generating in sections.** `Core/TextChunker.swift:4-20`: the first section is at
  most 400 UTF-8 bytes, then 900, then 1,800, then at most 3,000 each, split on sentence
  boundaries. "A short opening request returns playable audio quickly; later requests
  grow because the listener is already hearing earlier sections." Playback starts when
  the first section is saved, and later sections join the same queue
  (`docs/IMPLEMENTATION.md:961`). Requests stay sequential so that only one is ever in
  doubt (`:959`).
- **A request journal for honest retries.** Before each provider call,
  `Core/GenerationController.swift:306-312` writes a journal (chunk, input hash, a usage
  record with a price snapshot). The outcome is recorded as `rejected`, `interrupted` or
  `ambiguous` (`:324-345`). A completed section is checkpointed and only then is the
  journal removed (`:347-387`). If a journal survives, the review sheet requires
  consent: "The provider may have charged for the last section even though Oyelo didn't
  receive its audio. Retrying may charge for that section again" (`:180-187`,
  `requiresRetryConfirmation` `:112-134`). Replacing existing audio has its own confirm
  (`GenerationReviewView.swift:188-195`).
- **Status and leaving.** "Sections ready: X of Y" (`Features/ArticleGenerationStatusView.swift:66`),
  "You can leave Oyelo while it works" (`GenerationReviewView.swift:165`), and a "Your
  audio is ready" local notification (`GenerationController.swift:683-705`).
- **Lyrics that highlight.** `Features/PlayerLyricsView.swift`:
  - splits each section into short phrases fitted to the width (`:194-233`);
  - shows the active phrase bold, with neighbours fading to 0.42 and then 0.2 opacity
    and a slight blur, and no blur under Reduce Motion (`:110-117`, `:140-142`);
  - keeps the active phrase centred, and stops following while the user scrolls,
    resuming 2 s after they stop (`:62-88`);
  - seeks when a phrase is tapped, with a selection haptic (`:104-108`);
  - shows only sections whose audio exists (`:195-198`).

  Timing is estimated: "positions are estimated from text weights rather than claimed
  word timestamps" (`Features/PlayerTranscript.swift:6`).

**What fits a piece.**

- **Pay-before-generate: borrow the principle, simplify the sheet.** Xolace prices are
  exact credits, so there's no "approximate" row. Compute the price on the server with
  one function of the request (duration, lyrics or instrumental, model). The composer
  shows that price. The generate mutation recomputes it and holds exactly that amount,
  so the price shown can't drift from the price charged. Keep the confirm button
  disabled until the price has loaded. Keep oyelo's separate confirm for "replace
  this version".
- **Start sooner: borrow the outcome, not the sections.** Splitting a song into separate
  calls would break its musical continuity. ElevenLabs offers `music.stream` (audio
  chunks as they're generated, on paid plans) and `compose_detailed_stream` (SSE with
  audio, composition plan, metadata and optional word timestamps). Stream to the player
  while the action also writes the full file to our storage. The detailed stream has
  to cross a Convex action, so the client can't read it directly. **How** to stream it
  is a design question for a later ticket.
- **Generation review: borrow the honesty.** A generation whose outcome is unknown
  (the action died mid-call) shouldn't be shown as "failed, try again" for free. Under
  the standing decision (charge on success, release on failure), Xolace takes the loss
  and a sweep releases the stale hold, which is what talk already does. The card should
  say that, and the user should never be charged twice for one tap.
- **Lyrics: borrow `PlayerLyricsView` as a whole**: phrase rows, focus fade, centring,
  paused follow while browsing, tap to seek, Reduce Motion. Replace its estimated timing
  with ElevenLabs' `words_timestamps` (`with_timestamps: true` on detailed compose or
  detailed stream). Store them with the piece so playback never re-derives them.
- Price snapshot on the usage record (`GenerationController.swift:286-305`): store the
  price on the hold or the piece, so changing prices later never rewrites history.

## Inkigo (AI tattoo try-on; Expo app with Expo Router API routes, Prisma, RevenueCat)

**What it does.** Generates tattoo images with Gemini ("Nano Banana 2") from text, or
from text plus a photo. It moved from subscriptions to consumable credit packs, keeping
subscriptions as a second option.

**How.**

- **Layered prompt.** `lib/prompts/build-layered-prompt.ts:18-28` sorts `{ id, content }`
  segments, drops empty ones, adds a `[LAYER N — TITLE]` header and joins them with
  blank lines. `lib/prompts/README.md` sets the order:
  - L0 persona;
  - L1 composition;
  - L2 subject, the only layer that holds the user's words;
  - L3 detail;
  - L4 lighting;
  - L5 style.

  Within each layer, FORBIDDEN comes before REQUIRED, and everything is prose, never
  tag lists. `lib/prompts/build-text-to-image.ts:30-58` puts the user's text and
  placement in L2 and keeps the fixed layers as constants.
- **Prompt improver.** `src/app/api/prompt/improve+api.ts` rewrites the user's prompt
  with `gpt-4o-mini` (temperature 0.7, 200 tokens, `:111-112`). Its system prompt has
  intent rules (remove, cover up, enhance, modify, substitute) and keeps literal text
  verbatim (`:99`). It returns the original prompt when there's no key (`:21-30`) or
  any error (`:116-124`, `:151-165`). The rewrite happens on the server inside the
  generate request (`src/app/api/nano/text-to-image+api.ts:38-44`), so the user never
  sees it. The only control is a global "Prompt Enhancement" toggle in Profile
  (`src/components/screens/Profile.ios.tsx:875-885`).
- **A bug worth learning from.** `text-to-image+api.ts:39-43` calls
  `improvePrompt(prompt, request.url, improvePrompt)`, but the signature is
  `(prompt, requestUrl, hasExistingImage = false, improvePrompt = true)`
  (`server-utils/generation-utils.ts:373-378`). The user's toggle is passed as
  `hasExistingImage`, so the improver always runs, and with the toggle on it gets the
  edit-an-existing-image instructions for a new design. Positional booleans hid it. Use
  an options object.
- **Charging.** `checkUserUsage` (`generation-utils.ts:165`) checks the subscription
  first, then the credit balance, and returns 429 "You're out of credits" when both are
  empty. The image is generated **before** anything is charged. `incrementUsage`
  (`:291-358`) then does an atomic `updateMany … balance > 0` decrement and writes a
  `CreditTransaction` row. If two generations race for the last credit, the loser
  throws *after* the provider has already been paid (`:324-339`), and the user gets a
  500 with no image. There's no hold.
- **Credit packs.** Packs are consumables granted by a RevenueCat webhook, idempotent on
  `(transactionId, type)` (`prisma/schema.prisma:44-62`). When the user is out of
  credits, the input controls route to the credits paywall with the smallest pack
  preselected (`src/components/screens/Playground/input-controls/InputControls.ios.tsx:56-67`).
  One generation costs 1 credit, so the button never shows a price.

**What fits a piece.**

- **The layered prompt maps onto the composition plan.** A `music_v2_5` plan is already
  a set of layers: per-chunk `positive_styles`, `negative_styles`, `text` (section
  label, lyrics, cues) and `duration_ms`, where the first chunk's styles set the overall
  tone (skill `SKILL.md:169-262`). Borrow Inkigo's discipline:
  - Xolace's fixed layers live in constants: house negative styles, no artist names
    (the API refuses them anyway, `SKILL.md:412-416`), and brand guardrails on mood;
  - the maker's description goes into one layer only;
  - options (instrumental, duration, mood) form their own layer;
  - one pure, tested function assembles the plan.

  The plan is also what #978 asks us to keep for the library groundwork.
- **Prompt improver: borrow the fallback, invert the UX.** Xolace may draft a
  description or lyrics, but the standing decision is that the maker sees it and can
  edit it, and nothing generates until they tap generate. So the improver is an explicit
  "Help me write it" that fills the composer. The draft must never be rewritten silently
  inside the generate call. Keep Inkigo's "on any failure, keep what the maker wrote".
  ElevenLabs' `bad_prompt` and `bad_composition_plan` errors return a suggestion
  (`SKILL.md:415-416`); offer it back to the maker after the hold is released.
- **Charging: the anti-pattern.** Inkigo charges after the provider has been paid, with
  no hold. Xolace's hold already avoids both of its failures.
- **Credit packs: already built** (`packages/backend/convex/credits/packs.ts`, ADR 0007).
  Borrow only the "out of credits → pack sheet" route with a pack preselected. For a
  piece, preselect the smallest pack that covers *this* price, not just the cheapest.

## convex-credits (a Convex component: credit ledger)

**What it does.** A ledger component with accounts per `(namespace, owner)`, `charges`
and an append-only `movements` history. Every write takes an operation key.

**How.** In `packages/convex-credits/src/component/credits.ts`:

- `reserve` (`:185-227`) checks the balance, inserts a `pending` charge and moves the
  amount out of the balance at once.
- `complete` (`:228-256`) flips the charge to `completed` with no movement. It fails if
  the charge was released.
- `release` (`:257-297`) gives a pending amount back and marks the charge `released`.
  It fails if the charge was completed.
- Every write is idempotent. A repeat with the same key and the same arguments returns
  the first result, and the same key with different arguments raises
  `OPERATION_KEY_CONFLICT` (`fingerprint`/`replay`, `:54-82`).
- Balances can't go negative (`checkedBalance`, `:48-53`).

The example app (`packages/example-backend/convex/jobs.ts:18-88`) reserves in the
mutation that starts the job, deduplicates on a client-supplied `requestId`, schedules
the work and completes or releases on the outcome. Nothing expires a pending charge:
the app has to sweep.

**Where Xolace already is.** The backend depends on it (`@clipin/convex-credits` 1.0.1,
`packages/backend/package.json:57`). `packages/backend/convex/credits/credits.ts` is
the only module that touches it:

- `hold` (`:356-403`) reserves allotted credits first, then purchased, and records a
  `talk_charges` row (`schema.ts:3559-3580`);
- `settleHold` charges what was used and gives the rest back;
- `releaseHold` gives the whole hold back;
- a cron releases holds whose webhook never came (`crons.ts:80-84`,
  `talk/time.sweep`).

**What fits a piece.** Use the same pattern, with three differences:

1. **Fixed price, no partial settle.** A piece is reserved at its quoted price, then
   completed whole on success or released whole on failure. Talk settles to the
   seconds actually used. The allotted-then-purchased split and the period rules in
   `credits.ts` still apply, so build the piece hold there, not around it.
2. **Keyed on the generation, not a talk session.** `hold` takes a `sessionId` and
   writes `talk_charges`. A piece needs a hold keyed `piece:<generationId>:reserve`,
   and its own row or a generalized charges table. The client sends a request id with
   the tap, so a double tap or a retried mutation holds once (as in `jobs.ts:28-38`).
3. **A piece sweep.** A generation action that dies mid-call leaves a pending charge
   forever unless something releases it. Add a sweep like `talk/time.sweep`. Per the
   standing decision, an unknown outcome is released, not charged.

## Open questions this leaves for other tickets

- Is `composition_plan.create` (drafting a plan before the maker taps generate)
  billed? If it is, drafting is a paid step, and that collides with "nothing generates
  without the user" (#979).
- How a stream that has to cross a Convex action reaches the mobile player: via an
  HTTP action, or by writing to storage first and playing progressively (#979, #986).
- The price function itself (credits per second of music, lyrics or not): #982.
- Moderating the maker's own descriptions and lyrics: #983.
- What the composer shows before and during generation (price row, help-me-write,
  progress card): #986.
