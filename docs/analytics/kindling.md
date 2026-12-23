# Kindling: events

What PostHog knows of kindlings, and how to compare free and Plus use (spec #1331,
ADR 0021). Rules for every event: `.agents/rules/analytics.md`. Change an event and
this file in the same PR. In code a kindling is a `path` and a twig a `path_step`.

## `tier`

Every event below carries `tier`, except those of the Xolace+ line on Today: `free` or
`plus`, **the user's plan as the event is sent**. A kindling has no tier of its own, so
one made on Plus and tended after Plus ended has `path_generated` on `plus` and
`step_completed` on `free`.

- **Absent means unknown, never free.** The app sends `path_opened` and `step_started`
  when they happen, without `tier` while it's still loading the plan; the server leaves
  it off if it can't read the plan. Count those events, and leave them out of a
  free/Plus split.
- Events from before #1334, and `path_opened` and `step_started` from older apps, have
  none.
- Other features call the same thing `plan`.

## Events

Server (`packages/backend/convex/paths/analytics.ts`), keyed by profile id:

| Event | When | Properties besides `tier` |
|---|---|---|
| `path_generated` | a kindling was made | `pathId`, `sessionId`, `twigs` (how many), `actionTypes`, `modelVersion`, `historyKinds` and `withheld` (action types), `readSearch` (ran, failed, skipped), `readFallback`, `readTopScore`, `trackSearch` (per track twig: `actionType`, `search`, `fallback`, `topScore`) |
| `path_notified` | its "ready" notification was queued | `pathId` |
| `path_replaced` | a newer kindling took its place | `pathId`, `replacedBySessionId` |
| `path_completed` | its last waiting twig was tended or skipped | `pathId`, `twigs` |
| `path_dismissed` | put out | `pathId` |
| `path_no_ship` | a session that qualified got none: the daily limit, a free user's week already used, or too few twigs survived. One that errors sends nothing | `reason` (rate_limited: also Plus bought within a day of their last kindling, fewer_than_min_twigs, free_week_used: once per session, only with `KINDLING_FREE_WEEKLY` on and an app that can show a free kindling), `surviving` (twigs left), `sessionId` |
| `path_twig_dropped` | a twig the model picked was refused | `actionType` (null when it named none, or made up a type that isn't in the catalog), `reason` (`DropReason`, `convex/ai/paths/prompt.ts`), `sessionId` |
| `step_completed` | a twig was tended | `pathId`, `actionType`, `order`, `by` (piece, track: what tended a music twig; older apps send none) |
| `step_skipped` | "Not for me" | same as `step_completed` |

App (`apps/mobile/src/lib/kindling-analytics.ts`):

| Event | When | Properties besides `tier` |
|---|---|---|
| `path_opened` | the Kindling screen shows a kindling, once per kindling per visit | `pathId` |
| `step_started` | a twig opened to do, not again once it's done | `pathId`, `actionType` |

`sessionId`, `replacedBySessionId` and the lists predate the rules against them. They
stay so the counts compare with their own past; don't add another.

`path_selected` isn't one of these: it is the path someone took at the end of a session
(solo, peers, exit).

## The Xolace+ line on Today

A free user's kindling on Today can carry one quiet line that opens the paywall (#1337).
It rests when pitches do (`pitchesRest`, `features/purchases/plus-offer-policy.ts`: a
safeguard, the week after a dismissal, the full stop, the session of a gift offer and the
one after) and stays off a kindling after any crisis since (`mayCarryPlusLine`,
`convex/paths.ts`). It isn't a pitch: it can show two sessions running, sends no
`plus_offer_shown`, and closing its paywall is no dismissal.
Only a free user sees it, so its events carry no `tier`.

| Event | When | Properties |
|---|---|---|
| `plus_upsell_shown` | the line was on screen for half a second, clear of the tab bar; once per kindling on a device | `surface: kindling_line`, `pathId` |
| `plus_upsell_tapped` | each tap on it | `surface: kindling_line`, `pathId` |
| `paywall_opened` | the paywall it opens, as from anywhere else | `surface: kindling_line`, `session_count` |

`surface: kindling` on the same events is session end's pitch, and on `paywall_opened`
also Today's card with no kindling ("See how").
