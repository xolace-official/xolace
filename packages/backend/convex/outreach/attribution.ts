import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

const ATTRIBUTION_WINDOW_MS = 24 * 60 * 60 * 1000;
const ATTRIBUTION_LOOKBACK_MS = 2 * ATTRIBUTION_WINDOW_MS;
const ATTRIBUTION_SCAN = 20;
const MAX_DELIVERIES_PER_OUTREACH = 10;

export async function attributeSession(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">,
	now: number
): Promise<void> {
	const recent = await ctx.db
		.query("outreach")
		.withIndex("by_profile_created", (q) =>
			q
				.eq("emotionalProfileId", emotionalProfileId)
				.gte("createdAt", now - ATTRIBUTION_LOOKBACK_MS)
		)
		.order("desc")
		.take(ATTRIBUTION_SCAN);

	let latest: {
		deliveries: Doc<"outreach_deliveries">[];
		outreach: Doc<"outreach">;
		sentAt: number;
	} | null = null;
	for (const outreach of recent) {
		if (outreach.outcome !== "queued") {
			continue;
		}
		const deliveries = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_outreach", (q) => q.eq("outreachId", outreach._id))
			.take(MAX_DELIVERIES_PER_OUTREACH);
		for (const { sentAt, status } of deliveries) {
			if (
				status === "sent" &&
				sentAt !== undefined &&
				sentAt >= now - ATTRIBUTION_WINDOW_MS &&
				(latest === null || sentAt > latest.sentAt)
			) {
				latest = { deliveries, outreach, sentAt };
			}
		}
	}
	if (!latest || latest.outreach.resultedInSession !== undefined) {
		return;
	}
	await ctx.db.patch("outreach", latest.outreach._id, {
		resultedInSession: true,
	});
	for (const { notificationLogId } of latest.deliveries) {
		if (notificationLogId) {
			await ctx.db.patch("notification_log", notificationLogId, {
				resultedInSession: true,
			});
		}
	}
}
