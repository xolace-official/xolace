/**
 * Which version of an event-anchored follow-up is asked (#1107, spec #1102):
 * `before` the event through its day, `after` once that day is over where
 * they are. The app (`getWaitingCard`, `getAnchor`), the nudge and the
 * widget all pick by this one rule. Every other anchor asks `before`.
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
