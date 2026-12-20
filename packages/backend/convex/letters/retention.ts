import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { deleteLetter, drainReceived, drainSent } from "./erasure";
import { refreshPool } from "./pool";
import { letterProfileOf } from "./profiles";
import {
	DAY_MS,
	LETTER_VIEW_AUDIT_KEEP_DAYS,
	REVIEW_KEEP_DAYS,
	REVIEW_OPEN_MAX_DAYS,
	ERASE_BATCH as RUN_BATCH,
	STRIKE_KEEP_DAYS,
} from "./rules";

export async function purgeLettersPastCutoff(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	cutoff: number,
	now: number
): Promise<boolean> {
	const moreSent = await drainSent(ctx, profileId, "retention", cutoff);
	const moreReceived = await drainReceived(ctx, profileId, cutoff);
	const row = await letterProfileOf(ctx, profileId);
	if (row?.unopenedLetterId) {
		const unopened = await ctx.db.get("letters", row.unopenedLetterId);
		if (unopened?.recipientProfileId !== profileId) {
			await ctx.db.patch("letter_profiles", row._id, {
				unopenedLetterId: undefined,
			});
			await refreshPool(ctx, profileId, now);
		}
	}
	return moreSent || moreReceived;
}

async function expireReview(
	ctx: MutationCtx,
	review: Doc<"letter_reviews">
): Promise<void> {
	const others = await ctx.db
		.query("letter_reviews")
		.withIndex("by_letter", (q) => q.eq("letterId", review.letterId))
		.take(RUN_BATCH);
	if (others.some((o) => o._id !== review._id && o.state === "open")) {
		await ctx.db.delete("letter_reviews", review._id);
		return;
	}
	if (await ctx.db.get("letters", review.letterId)) {
		await deleteLetter(ctx, review.letterId);
		return;
	}
	await ctx.db.delete("letter_reviews", review._id);
}

export const run = internalMutation({
	args: {},
	handler: async (ctx) => {
		const now = Date.now();
		const decided = await ctx.db
			.query("letter_reviews")
			.withIndex("by_decided", (q) =>
				q.gte("decidedAt", 0).lt("decidedAt", now - REVIEW_KEEP_DAYS * DAY_MS)
			)
			.take(RUN_BATCH);
		const undecided = await ctx.db
			.query("letter_reviews")
			.withIndex("by_state_created", (q) =>
				q
					.eq("state", "open")
					.lt("createdAt", now - REVIEW_OPEN_MAX_DAYS * DAY_MS)
			)
			.take(RUN_BATCH);
		for (const review of [...decided, ...undecided]) {
			if (await ctx.db.get("letter_reviews", review._id)) {
				await expireReview(ctx, review);
			}
		}

		const strikes = await ctx.db
			.query("letter_strikes")
			.withIndex("by_at", (q) => q.lt("at", now - STRIKE_KEEP_DAYS * DAY_MS))
			.take(RUN_BATCH);
		for (const strike of strikes) {
			await ctx.db.delete("letter_strikes", strike._id);
		}

		const views = await ctx.db
			.query("admin_audit_log")
			.withIndex("by_action_at", (q) =>
				q
					.eq("action", "letter_viewed")
					.lt("at", now - LETTER_VIEW_AUDIT_KEEP_DAYS * DAY_MS)
			)
			.take(RUN_BATCH);
		for (const view of views) {
			await ctx.db.delete("admin_audit_log", view._id);
		}

		if (
			decided.length === RUN_BATCH ||
			undecided.length === RUN_BATCH ||
			strikes.length === RUN_BATCH ||
			views.length === RUN_BATCH
		) {
			await ctx.scheduler.runAfter(0, internal.letters.retention.run, {});
		}
		return null;
	},
	returns: v.null(),
});
