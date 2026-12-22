# Pieces v1: events and dashboard

What the "Pieces v1" PostHog dashboard reads, and how each tile is built (#1011,
spec #995, thresholds from #993). Rules for every event: `.agents/rules/analytics.md`.
Change an event and this file in the same PR.

**Read the numbers only after v1 has run 4 weeks and seen 200 `piece_started`**,
whichever comes later. Before that they are noise. The dashboard is reviewed weekly
for the first month. No A/B tests in v1: the volume is too small.

## Events

Server (`packages/backend/convex/pieces/analytics.ts`), keyed by profile id:

| Event | When | Properties |
|---|---|---|
| `piece_started` | a generate held credits and queued a piece | `origin` (make_tab, kindling, kit: "Make a piece for this kit"), `length_s`, `price`, `plan`, `instrumental`, `lyrics` (none, own, drafted), `sections_edited`, `edited_description`, `edited_lyrics`, `edited_sections`, `words_reused`, `made_again`, `pieceId` |
| `piece_blocked` | a generate refused before holding | `reason` (making_one, daily_cap, paused, insufficient_credits; also checks_spent, the daily draft-check cap, which #993 didn't list), `length_s`, `plan` |
| `piece_refused` | Xolace or ElevenLabs turned the words away (never a crisis) | `kind` (content, names, harmful, unavailable), `length_s`, `plan` |
| `piece_ready` | a piece settled | `wait_bucket`, `duration_short`, `length_s`, `price`, `plan`, `pieceId` |
| `piece_failed` | a piece didn't come through | `kind` (elevenlabs, timeout, storage, sweep), `length_s`, `plan`, `pieceId` |
| `piece_renamed` | | `pieceId` |
| `piece_deleted` | | `age_bucket`, `played`, `pieceId` |
| `piece_notice_sent` | the ready or failed push, sent or not | `outcome` (ready, failed), `suppressed` (pieces_off, notifications_off, no_device; absent when it went) |

App (`apps/mobile/src/lib/piece-analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `piece_offer_shown` | once per twig on the device, the first time its card shows "Make one for this" | `pathId`, `order`, `topScore` |
| `piece_offer_tapped` | Make one for this | `pathId`, `order`, `topScore` |
| `piece_composer_opened` | a visit to the composer starts | `entry` (make_tab, kindling, kit, make_again, use_these_words), `plan` (free, plus; left off while Xolace+ status is still loading) |
| `piece_composer_left` | a visit ended with no piece started | `had_words` |
| `piece_draft_asked` | Draft for me, or the Sections sheet's draft | `what` (description, lyrics, sections; `lyrics` drafts lyrics, and the description too when it's empty; with Lyrics on, the chip's menu picks `lyrics` (drafted on an empty card, written new, or the card's lines finished) or `description`, a polish of the description written) |
| `piece_make_again_tapped` | ⋯ › Make again | `pieceId` |
| `piece_words_reused` | "Use these words", Use this, Edit mine | `pieceId` |
| `piece_short_shown` | the short-of-credits line, once a visit | `entry`, `length_s`, `price`, `plan`, `short_by` (up_to_100, up_to_300, more) |
| `piece_shorter_picked` | the line's shorter length | `from_length_s`, `to_length_s` |
| `piece_played` | a play starts (not a resume) | `pieceId`, `origin`, `surface` (thread, player, kindling; a play from a kit item sends none, only `tool_used`; also list, the Make tab's list, which #993 didn't list), `first_play` (the first play of a New piece only, never a replay) |
| `piece_finished` | a play reaches the end | same as `piece_played` |
| `piece_notice_shown` | the in-app banner | `outcome` |
| `piece_notice_opened` | the banner or the push, tapped | `via` (banner, push), `outcome` |

`pack_purchase_started` and `pack_purchase_{bought,pending,cancelled,failed}` carry
`surface: "piece_composer"` when the sheet a piece short of credits opened sold
the pack.

## Headline numbers

Sanity checks, not goals to optimise for.

| Number | Target | Query |
|---|---|---|
| Ready pieces played to the end at least once | **≥ 60%** | distinct `pieceId` on `piece_finished` ÷ distinct `pieceId` on `piece_ready`, same period |
| Makers who start a second piece within 30 days | **≥ 30%** | the second-piece view below, day 30 |

Guardrail: **`piece_failed` ÷ `piece_started` above 5%** means generation is
unhealthy; fix reliability before reading anything else.

```sql
-- Ready pieces played to the end (HogQL)
SELECT
  uniqIf(properties.pieceId, event = 'piece_finished')
    / nullIf(uniqIf(properties.pieceId, event = 'piece_ready'), 0) AS played_to_end
FROM events
WHERE event IN ('piece_ready', 'piece_finished')
  AND timestamp > now() - INTERVAL 28 DAY
```

## Funnels

Each is a PostHog funnel by person, 1-day conversion window unless noted.

1. **Make tab:** `piece_composer_opened` (entry = make_tab) → `piece_started` →
   `piece_ready` → `piece_finished`.
2. **Kindling offer:** `piece_offer_shown` → `piece_offer_tapped` → `piece_started`
   (origin = kindling) → `piece_ready` → `step_completed` (by = piece), broken down by
   a `topScore` bucket (0.28–0.30 is the top one).
3. **Short of credits:** `piece_short_shown` → `piece_shorter_picked` **or**
   `pack_purchase_bought` (surface = piece_composer) → `piece_started`, within 1 hour.
   Build the middle step as a step with two events (PostHog funnels allow "any of").
4. **Ready notice:** `piece_notice_sent` (no `suppressed`) **or** `piece_notice_shown`
   → `piece_notice_opened` → `piece_played`, broken down by `via` and `outcome`.

## The 30-day second-piece view

Retention insight: makers whose first `piece_ready` is followed by another
`piece_started` within 30 days. Start event `piece_ready` (first time), return
event `piece_started`, 30-day window, day 30 cumulative.

## What would reopen the price (#982)

Read after the minimum above. Reopen the price if any of these hold:

- **Free makers can't afford it:** over 40% of free makers' composer visits show
  `piece_short_shown` (÷ `piece_composer_opened`, plan = free), and fewer than 10% of
  those then make a piece (funnel 3).
- **Price pushes everyone short:** over 60% of `piece_started` have `length_s` = 30.
- **Packs don't sell from the composer:** fewer than 3% of `piece_short_shown` lead to
  `pack_purchase_bought` (surface = piece_composer) within 1 hour.
- **Plus makers hit their caps:** Plus makers often get `piece_blocked` (reason =
  daily_cap or insufficient_credits, plan = plus). A cap that bites free makers is
  expected.

Margin and ElevenLabs cost stay on the admin Piece usage screen, not in PostHog.

## What would reopen the Kindling offer (#984)

Loose matches are rare (6 in 30 days, Plus only). Wait for 50 `piece_offer_shown`;
until then read individual cases, not rates. Then reopen the offer if:

- **The tap rate is under 5%:** rework the placement or copy.
- **Fewer than 25% of taps reach `piece_started`:** look at the draft or the price.
- **The piece tends the twig less often than the track does** for comparable twigs
  (`step_completed` by = piece vs by = track): the offer isn't earning its place.
- **Tune the 0.3 floor by `topScore`:** if the top bucket (0.28–0.30) is rarely
  tapped, the floor can drop; if the lowest buckets convert best, it holds.
