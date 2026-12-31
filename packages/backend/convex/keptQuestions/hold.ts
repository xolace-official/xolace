import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { safeguardActiveOn } from "../lib/offerSafeguard";
import {
	escalatedRecently,
	openEscalationCard,
} from "../outreach/escalationHold";

/**
 * Whether it's too soon after a hard session to offer a question or show the one they
 * kept, as with kit offers (`kits/stressExperiment.ts` `calmEnough`). A session nobody
 * has read yet doesn't end the hold: only a calmer one does.
 */
export async function heldBack(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	now: number
): Promise<boolean> {
	const sessions = ctx.db
		.query("sessions")
		.withIndex("by_profile_time", (q) => q.eq("emotionalProfileId", profileId))
		.order("desc");
	for await (const session of sessions) {
		if (safeguardActiveOn(session)) {
			return true;
		}
		if (session.safeguardLevel) {
			break;
		}
	}
	return (
		(await escalatedRecently(ctx, profileId, now)) ||
		(await openEscalationCard(ctx, profileId, now)) !== null
	);
}
