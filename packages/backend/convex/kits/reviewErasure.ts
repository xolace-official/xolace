import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { sentByMaker } from "./reviews";

const BATCH = 50;

/**
 * A maker's reviews in a data wipe and account deletion (#1244). One that's
 * waiting is called off and deleted, and so is one they took back: nobody
 * decided on it. So go their appeals, with what they wrote (#1245). A decided one
 * is the record of what the team did, so it stays, with no trace of the person:
 * which version, when, by whom, on which rules, the outcome and its reason. Their
 * name and campus, the reviewer's note and their own note on an appeal go.
 * Account deletion (`forget`) takes who sent it too; a wipe keeps that, or it
 * would clear what a maker's standing is read from. One the server opened about
 * content that's gone is the kit's, which stays on the shelf, so it goes on
 * waiting; it holds nothing of theirs but whose kit it was.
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
	const theirs = sentByMaker(review);
	if (theirs && review.state === "waiting") {
		const kit = await ctx.db.get("kits", review.kitId);
		if (kit?.pendingReviewId === review._id) {
			await ctx.db.patch("kits", kit._id, { pendingReviewId: undefined });
		}
	}
	if (theirs && (review.state === "waiting" || review.state === "taken_back")) {
		await ctx.db.delete("kit_reviews", review._id);
		return true;
	}
	const holdsWords =
		review.credit !== undefined ||
		review.note !== undefined ||
		review.appealNote !== undefined;
	if (!(forget || holdsWords)) {
		return false;
	}
	await ctx.db.patch("kit_reviews", review._id, {
		appealNote: undefined,
		credit: undefined,
		note: undefined,
		...(forget ? { makerUserId: undefined } : {}),
	});
	return true;
}

/**
 * The team's words to a maker about a kit it delisted (#1247) or took down (#1248):
 * they may say what the maker wrote, so they go as a review's note does. The reason
 * stays, and so does whose kit it was until the account goes (`drainMakerStanding`).
 * Returns true while more remain.
 */
export async function drainStandingNotes(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	let changed = 0;
	for await (const { _id, note } of ctx.db
		.query("kit_delistings")
		.withIndex("by_makerUserId_and_at", (q) =>
			q.eq("makerUserId", profileId)
		)) {
		if (note === undefined) {
			continue;
		}
		await ctx.db.patch("kit_delistings", _id, { note: undefined });
		changed += 1;
		if (changed === BATCH) {
			return true;
		}
	}
	for await (const { _id, note } of ctx.db
		.query("kit_takedowns")
		.withIndex("by_makerUserId_and_at", (q) =>
			q.eq("makerUserId", profileId)
		)) {
		if (note === undefined) {
			continue;
		}
		await ctx.db.patch("kit_takedowns", _id, { note: undefined });
		changed += 1;
		if (changed === BATCH) {
			return true;
		}
	}
	return false;
}
