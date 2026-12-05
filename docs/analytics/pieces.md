# Pieces v1: events and dashboard

What the "Pieces v1" PostHog dashboard reads, and how each tile is built (#1011,
spec #995, thresholds from #993). Rules for every event: `.agents/rules/analytics.md`.
Change an event and this file in the same PR.

**Read the numbers only after 4 weeks or 200 started pieces**, whichever comes first.
Before that they are noise.

## Events

Server (`packages/backend/convex/pieces/analytics.ts`), keyed by profile id:

| Event | When | Properties |
|---|---|---|
| `piece_started` | a generate held credits and queued a piece | `origin` (make_tab, kindling), `length_s`, `price`, `plan`, `instrumental`, `lyrics` (none, own, drafted), `sections_edited`, `edited_description`, `edited_lyrics`, `edited_sections`, `words_reused`, `made_again`, `pieceId` |
| `piece_blocked` | a generate refused before holding | `reason` (making_one, checks_spent, daily_cap, paused, insufficient_credits), `length_s`, `plan` |
| `piece_refused` | Xolace or ElevenLabs turned the words away (never a crisis) | `kind` (content, names, harmful, unavailable), `length_s`, `plan` |
| `piece_ready` | a piece settled | `wait_bucket`, `duration_short`, `length_s`, `price`, `plan`, `pieceId` |
| `piece_failed` | a piece didn't come through | `kind` (elevenlabs, timeout, storage, sweep), `length_s`, `plan`, `pieceId` |
| `piece_renamed` | | `pieceId` |
| `piece_deleted` | | `age_bucket`, `played`, `pieceId` |
| `piece_notice_sent` | the ready or failed push, sent or not | `outcome` (ready, failed), `suppressed` (pieces_off, notifications_off, no_device; absent when it went) |

App (`apps/mobile/src/lib/piece-analytics.ts`):

| Event | When | Properties |
|---|---|---|
| `piece_offer_shown` | a Kindling twig with Make's offer, once per twig per app run | `pathId`, `order`, `topScore` |
| `piece_offer_tapped` | Make one for this | `pathId`, `order`, `topScore` |
| `piece_composer_opened` | a visit to the composer starts | `entry` (make_tab, kindling, make_again, use_these_words) |
| `piece_composer_left` | a visit ended with no piece started | `had_words` |
| `piece_draft_asked` | Draft for me, or the Sections sheet's draft | `what` (description, lyrics, sections) |
| `piece_make_again_tapped` | ⋯ › Make again | `pieceId` |
| `piece_words_reused` | "Use these words", Use this, Edit mine | `pieceId` |
| `piece_short_shown` | the short-of-credits line, once a visit | `entry`, `length_s`, `price`, `plan`, `short_by` (up_to_100, up_to_300, more) |
| `piece_shorter_picked` | the line's shorter length | `from_length_s`, `to_length_s` |
| `piece_played` | a play starts (not a resume) | `pieceId`, `origin`, `surface` (thread, list, player, kindling), `first_play` |
| `piece_finished` | a play reaches the end | same as `piece_played` |
| `piece_notice_shown` | the in-app banner | `outcome` |
| `piece_notice_opened` | the banner or the push, tapped | `via` (banner, push), `outcome` |

`pack_purchase_started` and `pack_purchase_{bought,cancelled,failed}` carry
`surface: "piece_composer"` when the sheet a piece short of credits opened sold
the pack.

## Headline numbers

| Number | Target | Query |
|---|---|---|
| Ready pieces played to the end | **≥ 60%** | distinct `pieceId` on `piece_finished` ÷ distinct `pieceId` on `piece_ready`, same period |
| Makers who start a second piece within 30 days | **≥ 30%** | retention: start `piece_started` (first time), return `piece_started`, 30-day window, day 30 cumulative |

Guardrail: **`piece_failed` ÷ `piece_started` above 5%** over a week means
generation is unhealthy; look before reading anything else.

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

1. **Make tab:** `piece_composer_opened` (entry = make_tab) → `piece_started`
   (origin = make_tab) → `piece_ready` → `piece_played` → `piece_finished`.
2. **Kindling offer:** `piece_offer_shown` → `piece_offer_tapped` →
   `piece_composer_opened` (entry = kindling) → `piece_started` (origin = kindling)
   → `piece_played` (surface = kindling). 7-day window: the piece may be heard
   later.
3. **Short of credits:** `piece_short_shown` → `pack_purchase_bought`
   (surface = piece_composer) → `piece_started`. A second tile breaks the first
   step down by `short_by` and `plan`, and shows `piece_shorter_picked` beside it.
4. **Ready notice:** `piece_notice_sent` (outcome = ready, suppressed is not set)
   → `piece_notice_opened` (via = push) → `piece_played`. Beside it: the share of
   `piece_notice_sent` by `suppressed`, and `piece_notice_shown` →
   `piece_notice_opened` (via = banner).

## The 30-day second-piece view

Retention insight, weekly cohorts: start `piece_started` (first time), return
`piece_started`, 30 days, broken down by the first piece's `origin`. It answers
whether Kindling-first makers come back as often as Make-tab ones.
