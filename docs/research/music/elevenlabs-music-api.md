# ElevenLabs Music API: facts for v1

Researched 2026-12-02 for #979 (map #978, "let users make their own music"). Prices, limits
and terms change often; re-check them before building. Tags: **[V]** read on a primary
source this session, **[S]** secondary source only, **[U]** not confirmed anywhere, **[calc]**
arithmetic from [V] facts. No Music API call was made: every number here comes from docs,
pricing pages or terms.

Sources used most:

- Repo skill: `.agents/skills/music/SKILL.md` and `references/api_reference.md` (added in
  `ac0e2143` on `feat/music-creation`; not yet on `dev`).
- API reference: [compose](https://elevenlabs.io/docs/api-reference/music/compose),
  [stream](https://elevenlabs.io/docs/api-reference/music/stream),
  [compose detailed](https://elevenlabs.io/docs/api-reference/music/compose-detailed.md),
  [detailed stream](https://elevenlabs.io/docs/api-reference/music/compose-detailed-stream.md),
  [composition plan](https://elevenlabs.io/docs/api-reference/music/create-composition-plan).
- Guides: [capabilities](https://elevenlabs.io/docs/overview/capabilities/music),
  [models + concurrency](https://elevenlabs.io/docs/overview/models.md),
  [quickstart / errors](https://elevenlabs.io/docs/eleven-api/guides/cookbooks/music.md),
  [composition plans](https://elevenlabs.io/docs/eleven-api/guides/how-to/music/composition-plans),
  [streaming](https://elevenlabs.io/docs/eleven-api/guides/how-to/music/streaming.md),
  [inpainting](https://elevenlabs.io/docs/eleven-api/guides/how-to/music/inpainting),
  [prompting best practices](https://elevenlabs.io/docs/overview/capabilities/music/best-practices/llms.txt).
- Pricing and terms: [API pricing](https://elevenlabs.io/pricing/api),
  [plans](https://elevenlabs.io/pricing), [Music API page](https://elevenlabs.io/eleven-music-api),
  [Music Terms](https://elevenlabs.io/music-terms) (last updated 09 Oct 2026),
  [ElevenAPI Terms](https://elevenlabs.io/elevenapi-terms).
- Convex: [limits](https://docs.convex.dev/production/state/limits),
  [actions](https://docs.convex.dev/functions/actions),
  [scheduled functions](https://docs.convex.dev/scheduling/scheduled-functions),
  [file storage](https://docs.convex.dev/file-storage/store-files),
  [HTTP actions](https://docs.convex.dev/functions/http-actions).

## TL;DR

- **Use `music_v2_5`, and always pass `model_id`.** The API still defaults to `music_v1`, which
  is deprecated and removed on 2027-01-31. v2 and v2.5 cost the same, and v2.5 is the best. No
  older model is worth using. [V]
- **Cost: $0.15 per generated minute** on the API ($0.0025/s), the same on every plan.
  `composition_plan.create` is **free** (rate-limited). At Xolace's unit (1 credit = 1 talk second
  ≈ $0.10/min) that is **1.5 credits per music second at cost**: 45 for 30 s, 90 for 1 min, 270
  for 3 min. [V] / [calc]
- **Latency is not published anywhere official.** Third parties report about 25 to 90 s per
  track. Measure it before promising a wait time. [U]/[S]
- **Streaming (`/v1/music/stream`, `/v1/music/detailed/stream`) is on every plan that has the
  API** (paid plans only). The docs say it streams "in real time rather than waiting for the
  full file". They give no time-to-first-audio figure, and the official example buffers the whole
  stream before it plays. [V] / [U] for early playback
- **The plan's terms cap volume more than its credits do.** The Music Terms give each self-serve
  plan a monthly *generation* limit (Pro 304 min, Scale 1,100, Business 4,800) and a **music
  concurrency of 2 (Starter–Pro) or 5 (Scale/Business)**. Free–Pro are "for individual use only".
  Scale is for companies under 10 employees and Business under 50. Real scale means Enterprise
  ("10+" concurrent). [V]
- **Restrictions:** no artist, songwriter, song, album or label names and no substantial existing
  lyrics. Breaking this returns `bad_prompt` (with `prompt_suggestion`) or `bad_composition_plan`
  (with `composition_plan_suggestion`). Harmful content returns **no** suggestion. [V]
- **Output:** `auto` means `mp3_48000_192` for v2 models, about **1.44 MB per minute** (about
  4.3 MB for 3 min). MP3, PCM, Opus, μ-law and A-law are available. [V] / [calc]
- **Skip `store_for_inpainting`.** Inpainting is "currently available to enterprise clients".
  Its storage cost and retention are undocumented. Xolace keeps the audio itself. [V] / [U]
- **A Convex action can hold the call.** Convex-runtime actions run up to 30 min (Node 10 min)
  with 64 MiB of memory (Node 512 MiB). Even a 10-minute MP3 at 192 kbps is about 14.4 MB. Use
  the documented shape: a mutation records the request, charges a hold and schedules an internal
  action. The action calls ElevenLabs and runs `ctx.storage.store(blob)`, then a mutation settles.
  Scheduled actions run **at most once**, so retries are ours to build. [V]

## 1. Models

| Model | Status | Notes |
|---|---|---|
| `music_v2_5` | Current, "most advanced" | Better audio quality and prompt adherence than v2, with the same workflows (composition plans, audio reference, inpainting). [V: [models](https://elevenlabs.io/docs/overview/models.md), [capabilities](https://elevenlabs.io/docs/overview/capabilities/music)] |
| `music_v2` | Current | Better than v1 at prompt adherence, multilingual output and vocals. It is the UI default. [V: capabilities] |
| `music_v1` | **Deprecated, removed 2027-01-31** | Still the **API default** during the transition, so pass `model_id` explicitly. Uses a different plan shape (`MusicPrompt` with `sections`). [V: models, [compose ref](https://elevenlabs.io/docs/api-reference/music/compose)] |

The API pricing page lists one music price with no per-model difference
([pricing/api](https://elevenlabs.io/pricing/api)) [V]. Nothing argues for an older model.

## 2. Cost

- **API price: "$0.15 per minute"** (plus $1.50 per finetune, which v1 doesn't need)
  ([pricing/api](https://elevenlabs.io/pricing/api)) [V].
- Self-serve plans "deduct credits at a plan-specific rate". The plans page FAQ says music uses
  "about 900 [credits] per minute" and that the exact cost "varies by plan and is shown before you
  generate" ([pricing](https://elevenlabs.io/pricing)) [V]. On Pro ($99, 600k credits), 900
  credits come to about $0.149, which matches $0.15/min [calc].
- Included music minutes by plan, from pricing/api (rows matched to plans by order): Free 3,
  Starter 40, Creator 147, Pro 660, Scale 1,993, Business 6,600 [V, mapping inferred].
  **Separately**, the Music Terms cap monthly generation lower; see §6.
- **`composition_plan.create` is free**: "Usage of this endpoint does not cost any credits but is
  subject to rate limiting depending on your tier"
  ([create-composition-plan](https://elevenlabs.io/docs/api-reference/music/create-composition-plan)) [V].
  The rate limit numbers are not published [U].

At Xolace's unit (ADR 0006: 1 credit = 1 talk second; ADR 0007: talk ≈ $0.10/min, so
1 credit ≈ $0.00167) [calc]:

| Piece length | ElevenLabs cost | Credits at cost |
|---|---|---|
| 30 s | $0.075 | 45 |
| 1 min | $0.15 | 90 |
| 3 min | $0.45 | 270 |
| 5 min | $0.75 | 450 |

ADR 0006's guess of "a three-minute song about 300" credits is close: 270 at cost.

Unconfirmed [U]:
- Whether billing follows the requested `music_length_ms` or the length actually generated (the
  model may pick the length when it is omitted).
- Whether a request rejected with `bad_prompt` or `bad_composition_plan`, or a failed or
  cancelled stream, is charged.
- Overage price beyond the included minutes on each plan.
- Whether `music_v2` and `music_v2_5` are billed identically in credits (the page shows one rate).

## 3. Latency and streaming

- **Latency to a finished file: no official figure** for any length. None of the API reference,
  guides, models page or Music API page states one [U]. Secondary sources: Apiframe lists an
  average of about 25 s for a track (the same page also says about 60 s), and Magnific's docs
  say "30-90 seconds for tracks from 10 seconds to 4 minutes" [S]. **Plan to measure 30 s, 1 min
  and 3 min on our key before fixing UI copy.** Three test pieces cost about $0.68.
- **Streaming endpoints:** `POST /v1/music/stream` returns audio bytes in the requested format.
  `POST /v1/music/detailed/stream` returns Server-Sent Events: "composition plan, song metadata,
  audio chunks with optional word timestamps and visual waveform, and completion"
  ([stream](https://elevenlabs.io/docs/api-reference/music/stream),
  [detailed stream](https://elevenlabs.io/docs/api-reference/music/compose-detailed-stream.md)) [V].
  The SSE event names and payload schemas are **not documented**: the reference shows only
  `["string"]` [U].
- **Plan:** streaming is listed for "paid plans" (`SKILL.md`), and the whole Music API "is only
  available to paid users" ([streaming guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/music/streaming.md)) [V].
  So any paid plan that has the API has streaming. Music Terms Exhibit A gives API access on
  Starter and above [V].
- **Does playback start before the rest renders?** The docs say "Stream generated music in real
  time rather than waiting for the full file" (quickstart). The Music API page says streaming
  "allows real-time playback for interactive tools, games, and dynamic scoring" [V]. No
  time-to-first-byte is published, and the official example buffers everything before `play()`
  [V]. **Whether the first audio arrives within seconds is unconfirmed** [U].
- For Xolace, the API key must stay server-side: ElevenAPI Terms §2.1 says "You shall not share
  credentials outside your organization". So streaming to the phone means proxying through our
  backend, for example a Convex HTTP action that returns a `ReadableStream` (supported, 64 MiB
  memory, 100 MiB response cap) while it also keeps the bytes for storage
  ([HTTP actions](https://docs.convex.dev/functions/http-actions)) [V]. Nobody has built this
  end to end; it is a design option, not a fact [U].

## 4. Length, composition plans, lyrics, instrumental

- **Length (prompt mode):** `music_length_ms` runs 3,000–600,000 ms (3 s to 10 min). If omitted,
  the model chooses ([compose](https://elevenlabs.io/docs/api-reference/music/compose)) [V]. The
  capabilities overview instead says "maximum is 5 minutes". The API reference and the Music API
  page both say 10 min [V, conflicting]. Keep v1 well under 5 min.
- **Composition plan (`music_v2`/`v2_5`)**, an ordered list of `chunks`
  ([composition plans guide](https://elevenlabs.io/docs/eleven-api/guides/how-to/music/composition-plans),
  compose ref, `references/api_reference.md`) [V]:
  - Up to **30 chunks**, total **3 s–10 min**, each chunk **3,000–120,000 ms**.
  - `text`: an optional `[Section]` name (1–100 chars), lyric lines (max **30 lines, 200 chars per
    line**; the skill also says up to 6,132 chars), `{inline directions}` and `(phonetic sounds)`.
  - `positive_styles` (required, up to 50) and `negative_styles` (optional, up to 50). Styles must
    be **English**; lyrics can be in any language. The first chunk's styles set the tone; 6–7 are
    recommended.
  - `context_adherence`: `low` | `medium` | `high` (default `high`). Optional `conditioning_ref`
    and `condition_strength` for inpainting or audio reference.
  - For v2 models chunk durations are always enforced (`respect_sections_durations` is ignored).
  - A plan and a `prompt` are mutually exclusive. `music_length_ms` with a plan is an error.
    `seed` works only with a plan, not a prompt.
- **Lyrics:** "Most music prompts include lyrics by default". Without lyrics, "the model generates
  structured lyrics" to fit the length. Your own lyrics steer vocal structure and placement
  ([best practices](https://elevenlabs.io/docs/overview/capabilities/music/best-practices/llms.txt)) [V].
  `compose_detailed` returns the plan (with lyrics) plus `song_metadata`: `title`, `description`,
  `genres`, `languages`, **`is_explicit`**
  ([compose detailed](https://elevenlabs.io/docs/api-reference/music/compose-detailed.md)) [V].
  `with_timestamps` adds word timestamps (detailed endpoints) [V]. Vocals support "59 languages,
  with native-like quality in 11" ([Music API page](https://elevenlabs.io/eleven-music-api)) [V].
  Lyrics can therefore be written by Xolace (or by the user) and passed in a plan, or left to the
  model.
- **Instrumental only:** `force_instrumental: true` "guarantees" no vocals, in **prompt mode
  only** [V]. In a plan, instrumental chunks hold just a section name plus instrumental styles
  [V]. The prompt text "instrumental only" also works [V].
- **Prompt length limit: not documented** [U].

## 5. Content restrictions and errors

- **Prohibited inputs** (Music Terms §2.1): any artist's real or stage name, living or dead;
  songwriter names, song titles, album titles, publisher or label names; "a substantial or
  distinctive portion of any song's lyrics" [V]. **Prohibited outputs** (§3.2–3.3): infringing,
  violent, hateful, obscene or unlawful content, or a misleading imitation of a recording
  artist's voice [V]. Users type the prompts, so Xolace needs its own input check.
- **Error shapes** ([quickstart](https://elevenlabs.io/docs/eleven-api/guides/cookbooks/music.md)) [V]:
  - `bad_prompt`: `error.body.detail.status === "bad_prompt"`, suggestion at
    `error.body.detail.data.prompt_suggestion`.
  - `bad_composition_plan`: returns `composition_plan_suggestion` (the guide gives no field path) [V/U].
  - Harmful material: an error with **no suggestion** [V].
  - 422 validation: `{ detail: [{ loc, msg, type }] }` [V]. The skill lists 401 (bad key) and
    429 (rate limit) [V: skill]. HTTP status codes for `bad_prompt` and `bad_composition_plan`
    are not documented [U].
- **Concurrency** ([models](https://elevenlabs.io/docs/overview/models.md), Music Terms
  Exhibit A) [V]: music has its **own** limit. Free 0, Starter 2, Creator 2, Pro 2, Scale 5,
  Business 5, Enterprise Music Lite 5, Enterprise Music "10+". Over the limit, the models page
  says (generally, not music-specific) that requests are "processed in a queue alongside
  lower-priority requests". Response headers `current-concurrent-requests` and
  `maximum-concurrent-requests` show usage [V]. Whether music queues or returns 429 is
  unconfirmed [U].
- **Requests-per-minute rate limits** for music: not published [U].
- **Privacy:** `enable_logging=false` (zero retention) is "only for enterprise customers". On any
  other plan ElevenLabs keeps the request logs, including user-written lyrics [V]. This matters
  for a mental-health app.

## 6. Plan, terms and licensing (decision-relevant)

From [Music Terms](https://elevenlabs.io/music-terms) Exhibit A (paraphrased) [V]:

| Plan | Eligibility | Monthly generation | Monthly download | Streaming distribution | Music concurrency | API |
|---|---|---|---|---|---|---|
| Free | Individual only | 11 min | Not permitted | Prohibited | 0 | No |
| Starter | Individual only | 17 min | 30 min | Prohibited | 2 | Yes |
| Creator | Individual only | 62 min | 250 min | Permitted | 2 | Yes |
| Pro | Individual only | 304 min | 500 min | Permitted | 2 | Yes |
| Scale | < 10 employees | 1,100 min | 1,500 min | Permitted | 5 | Yes |
| Business | < 50 employees | 4,800 min | 4,000 min | Permitted | 5 | Yes |
| Enterprise Music (Lite) | None | Custom | Custom | Permitted | 5 / 10+ | Yes |

- At 3 min a piece, **Business allows about 1,600 pieces a month across all users** [calc]. The
  terms don't say whether these limits are hard caps or how they reset [U].
- **Output ownership:** "you retain any and all rights in and to your Input and Output" (§2.2).
  Commercial use excludes film, TV, radio and studio games below Enterprise. No attribution is
  required on paid plans [V].
- **Model resale (§4.3, §4.8):** reselling or "making available" the Music Models is banned. An
  entity "is not a Reseller solely because it generates and distributes Output through its own
  product", as long as it does not expose the models or API access to third parties [V]. Xolace
  generating pieces for its own users inside its app *reads* as covered by that carve-out.
  **This is our reading, not legal advice: confirm with ElevenLabs** [U].
- **Music Library ban (§4.2, §4.8(f)):** no "collection of Output … made available to third
  parties for those third parties to use". A shared or public pool of pieces that other users can
  take could fall under this. Pieces private to their maker look safe [V text / U application].
- **Streaming distribution** (§4.8(g)) includes "authorizing or enabling any third party" to put
  Output on a streaming platform. It is prohibited on Starter, permitted from Creator up [V].
  If users can export a piece to Spotify and similar, their plan's platform AI-disclosure rules
  apply (§4.4) [V].
- **AI labelling:** no explicit duty in the Music Terms. ElevenLabs "may mark Output as
  AI-generated" without warranting it. `sign_with_c2pa` (MP3 only) is available per request [V].
- **Which plan Xolace is on:** **unconfirmed** [U]. The ElevenLabs MCP `account_get_usage` call
  failed with "requires additional permissions", so the account needs reconnecting. ADR 0007's
  ≈ $0.10/min talk cost doesn't identify a tier.

## 7. Output formats and file sizes

- `output_format` query param on compose, stream and detailed. `auto` means `mp3_44100_128` for
  v1 and **`mp3_48000_192` for v2 models**. Options: MP3 `mp3_22050_32` up to `mp3_48000_320`;
  PCM `pcm_8000` up to `pcm_48000`; `ulaw_8000`, `alaw_8000`; Opus `opus_48000_32` up to
  `opus_48000_192` ([compose](https://elevenlabs.io/docs/api-reference/music/compose)) [V].
- Plan gating of high-bitrate/PCM formats through the API is not stated on the music reference.
  Exhibit A grants "HQ downloads" from Pro up, and the Music API FAQ ties PCM 44.1 kHz to Pro
  [V]. Whether the API enforces this per format is unconfirmed [U].
- File sizes, constant bitrate × length [calc]:

| Format | 30 s | 1 min | 3 min | 10 min |
|---|---|---|---|---|
| `mp3_48000_192` (default) | 0.72 MB | 1.44 MB | 4.3 MB | 14.4 MB |
| `mp3_44100_128` | 0.48 MB | 0.96 MB | 2.9 MB | 9.6 MB |
| `opus_48000_96` | 0.36 MB | 0.72 MB | 2.2 MB | 7.2 MB |

- **`store_for_inpainting`** keeps the song at ElevenLabs under a `song_id` for later
  inpainting [V]. Inpainting is "currently available to enterprise clients"
  ([Music API page](https://elevenlabs.io/eleven-music-api)), and `music.upload` is enterprise
  too [V]. Its cost, retention period and the exact header name for `song_id` are undocumented
  [U]. It is not needed when Xolace stores the audio.

## 8. Can a Convex action hold a generation?

Yes, with the documented "mutation → scheduled action" shape.

- **Time:** "Convex runtime action execution time: 30 minutes; Node runtime: 10 minutes"
  ([limits](https://docs.convex.dev/production/state/limits)). The actions page still says
  "Actions time out after 10 minutes" ([actions](https://docs.convex.dev/functions/actions)), so
  **design for 10 min** [V, conflicting]. Even the slowest reported generations (about 90 s) fit
  [S].
- **Memory:** 64 MiB in the Convex runtime, 512 MiB in Node (2 GiB configurable) [V]. A 10-min
  192 kbps MP3 (14.4 MB) buffered as a Blob fits either one [calc].
- **Storage:** actions (and mutations) can call `ctx.storage.store(blob)`, which returns a storage
  ID. "To store larger files … store them in an action" ([file storage](https://docs.convex.dev/file-storage/store-files)) [V].
  Storage pricing: Professional includes 100 GB, then $0.03/GB-month [V]. A 3-min piece is about
  4.3 MB, so about 23k pieces fill 100 GB [calc].
- **Shape:** "calling an action directly from a client is an anti-pattern". Have the client call
  a mutation that records intent and schedules an action [V]. "Scheduling functions from
  mutations is atomic" [V].
- **Failure semantics:** scheduled actions "will be executed at most once, and permanently fail if
  there are transient errors", with no automatic retry. To retry, schedule a mutation that checks
  the outcome [V]. Status is readable from `_scheduled_functions` [V]. So: a generation hold on
  credits that a watchdog releases or settles, plus a "failed" state for the piece.
- **Concurrency:** ElevenLabs allows 2–5 music generations at once on self-serve plans. Convex
  allows 64+ concurrent actions [V]. The ElevenLabs limit is the real bottleneck, so a queue
  (e.g. a workpool with parallelism equal to the plan's music concurrency) belongs in front of the
  call. That is a design inference, not a doc fact.
- **Existing pattern:** the backend already calls ElevenLabs with plain `fetch` and an
  `xi-api-key` header from Convex (`packages/backend/convex/vent.ts`, TTS step), so music needs
  no SDK.

## Open questions to settle by measurement or with ElevenLabs

1. Real latency for 30 s / 1 min / 3 min on `music_v2_5`, and time to first audio when streaming.
2. Whether rejected or failed generations are billed, and whether billing follows requested or
   actual length.
3. Xolace's ElevenLabs plan, and whether a company-run consumer app may use Scale/Business, given
   their employee-count eligibility and the monthly generation caps, or needs Enterprise Music.
4. Written confirmation that end-user generation inside Xolace falls under the reseller carve-out,
   and whether any sharing or export feature would count as a Music Library or as streaming
   distribution.
5. Music behavior at the concurrency limit (queue or 429), and the SSE event schema of
   `/v1/music/detailed/stream`.
