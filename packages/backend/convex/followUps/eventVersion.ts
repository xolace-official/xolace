import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { calendarDay } from "../memory/eventPolicy";
import { timezoneOf } from "../memory/gate";
import type { AnchorVersion } from "./anchors";

const versionAt = (
	date: string | undefined,
	timezone: string | undefined,
	now: number
): AnchorVersion =>
	date !== undefined && calendarDay(now, timezone) > date ? "after" : "before";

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
