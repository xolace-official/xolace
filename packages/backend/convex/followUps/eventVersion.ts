/**
 * Which version of an event-anchored follow-up is asked (#1107, spec #1102):
 * `before` the event through its day, `after` once that day is over where
 * they are (the day itself is still `before`). The app (`getWaitingCard`,
 * `getAnchor`), the nudge, the widget and Telegram's reveal and reply all
 * pick by this one rule. Every other anchor asks `before`. The version is
 * read, never stored.
 *
 * A told `upcoming_event` anchors a card when its next occurrence's day
 * starts before the card's second nudge (`createdAt` plus the tier's
 * `secondNudgeAfterMs`) in their time zone (`eventDayOf` in the gate). The
 * writer gives two questions; `anchorOnItem` stores them as `anchorQuestion`
 * and `anchorQuestionAfter`, with the day as `anchorDate`, and refuses the
 * anchor without both. Readers pass the version to `heldAnchor`: once the
 * event is forgotten or out of reach the card asks its mirror, `cardText` as
 * written. Memory off clears `anchorDate` and `anchorQuestionAfter` with the
 * rest.
 *
 * Each version has its own answers (`EVENT_BEFORE_ANSWERS`,
 * `EVENT_AFTER_ANSWERS`), reading as lighter, still with it and heavier in
 * each; `resolveCard` takes either set whichever version showed
 * (`answersTaken`). In the after version `cardTextOf` gives
 * `EVENT_AFTER_CARD_TEXT`, a feeling question that never names the event,
 * for the nudge, the widget and a careful card's Telegram reveal (any other
 * reveals the anchor's question, #1112). An after answer (`saysHowItWent`)
 * schedules `memory/eventAsked.markAsked`, which sets `askedAfter` (answer,
 * card, occurrence date) on the item's newest version; a before answer marks
 * nothing. A new answer goes in `EVENT_AFTER_ANSWERS` or
 * `EVENT_BEFORE_ANSWERS`, a new switch time here.
 */
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { calendarDay } from "../memory/eventPolicy";
import { timezoneOf } from "../memory/gate";
import type { AnchorVersion } from "./anchors";

/**
 * The version asked at `now`: `after` once the event's day, `date`, is over
 * in their time zone (UTC without one), else `before`.
 */
const versionAt = (
	date: string | undefined,
	timezone: string | undefined,
	now: number
): AnchorVersion =>
	date !== undefined && calendarDay(now, timezone) > date ? "after" : "before";

/** The version a follow-up asks at `now`, reading their time zone. */
export async function anchorVersion(
	ctx: QueryCtx,
	card: Pick<
		Doc<"follow_up_cards">,
		"anchorDate" | "anchorKind" | "emotionalProfileId"
	>,
	now: number
): Promise<AnchorVersion> {
	if (card.anchorKind !== "event" || card.anchorDate === undefined) {
		return "before";
	}
	return versionAt(
		card.anchorDate,
		await timezoneOf(ctx, card.emotionalProfileId),
		now
	);
}
