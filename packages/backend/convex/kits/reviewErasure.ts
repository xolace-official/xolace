import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

const BATCH = 50;

/**
 * A maker's reviews in a data wipe and account deletion (#1244). One that's
 * waiting is called off and deleted, and so is one they took back: nobody
 * decided on it. A decided one is the record of what the team did, so it stays,
 * with no trace of the person: which version, when, by whom, on which rules, the
 * outcome and its reason. Their name and campus and the reviewer's note go. Account deletion (`forget`) takes who sent it too; a
 * wipe keeps that, or it would clear what a maker's standing is read from.
 * Returns true while more remain.
 */
export async function drainReviews(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	{ forget = false }: { forget?: boolean } = {}
): Promise<boolean> {
	const theirs = ctx.db
		.query("kit_reviews")
		.withIndex("by_makerUserId_and_state", (q) =>
			q.eq("makerUserId", profileId)
		);
	// Counts what changed: a wipe leaves the rows it's done with in the index.
	let changed = 0;
	for await (const review of theirs) {
		if (await drained(ctx, review, forget)) {
			changed += 1;
		}
		if (changed === BATCH) {
			return true;
		}
	}
	return false;
}

async function drained(
	ctx: MutationCtx,
	review: Doc<"kit_reviews">,
	forget: boolean
): Promise<boolean> {
	if (review.state === "waiting") {
		const kit = await ctx.db.get("kits", review.kitId);
		if (kit?.pendingReviewId === review._id) {
			await ctx.db.patch("kits", kit._id, { pendingReviewId: undefined });
		}
	}
	if (review.state === "waiting" || review.state === "taken_back") {
		await ctx.db.delete("kit_reviews", review._id);
		return true;
	}
	if (!forget && review.credit === undefined && review.note === undefined) {
		return false;
	}
	await ctx.db.patch("kit_reviews", review._id, {
		credit: undefined,
		note: undefined,
		...(forget ? { makerUserId: undefined } : {}),
	});
	return true;
}
