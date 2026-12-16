---
status: accepted
---

# One rule for what public surfaces may show

Widgets, the lock screen and notification previews are **public surfaces**: someone other than the user may see them. Until now each feature decided alone, and the answers drifted. Personal daily quotes stayed out of the push because "the lock screen isn't private" (`dailyQuotes/copy.ts`), achievement pushes kept sparks off the lock screen (`achievements/push.ts`), but standard and elevated follow-up nudges already sent the card's own words unless the card named a compounding domain. We chose personalization over blanket caution, with two hard exceptions. A public surface may show anything Xolace shows in the app, including the user's own words and personal quotes, **except**:

1. a follow-up's card text when the card is acute, derived from an escalation, or names a compounding domain. These get presence-only copy (on a widget, "A check-in is waiting");
2. the compounding domain itself, anywhere.

Telegram keeps its stricter bar, because its history outlives the lock screen: a message never carries a follow-up's card text or a personal quote's words. The one exception predates this ADR: a Telegram check-in shows its card text, compounding domain included, after the user taps to reveal it.

Decided in [Widget v1: Xolace speaks first on the home and lock screen](https://github.com/xolace-official/xolace/issues/950).

## Considered options

- **Only showing-up facts and presence-only copy.** Safest and simplest, but it gives up the personal feel Xolace is built on, and it would have meant taking card text out of nudges that already carry it.
- **A per-user "show details" setting.** Puts the risk decision on the user at a moment they aren't thinking about it, and doubles every surface's copy.

## Consequences

- The personal daily quote's words may go in its push, and sparks may appear on widgets and lock-screen pushes. The `dailyQuotes/copy.ts` and `achievements/push.ts` comments that say otherwise are retired by this ADR.
- Escalation-derived standard and elevated follow-ups lose their card text in push nudges. Today `sendFollowUpNudge` sends it; under exception 1 they get presence-only copy like acute cards.
- Other "the lock screen isn't private" comments (follow-up nudges, compounding beats) still hold: they guard the two exceptions.
- Any new public surface (Live Activity, SMS preview, watch complication) inherits this rule rather than deciding afresh.
- A shared or borrowed phone can show a user's own words. We accept that for everything outside the two exceptions.

## Amendment: an anchored check-in's question (#1112)

The Telegram reveal exception now also covers an anchored check-in's question: once the user taps to reveal, a check-in anchored on a tool, an event or something they told quotes the anchor's question, with its answers as buttons. Not when the anchor touches a loss, a breakup, their health or their care, in its item's words, the event's name or the question itself (the bar named event pushes already use, `touchesCare` in `memory/itemPolicy.ts`, without their Plus gate: the reveal is the user's own tap). Those keep the card text and the feeling answers, as acute and escalation-derived check-ins always do.

## Amendment: the app lock (#1135)

The **app lock** covers the app, not public surfaces: with it on, widgets and notification previews still follow this rule unchanged.
