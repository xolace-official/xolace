import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { type MutationCtx, mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { beingErased } from "../memory/items";
import { noticeOf } from "./reviews";
import { kitsEnabled } from "./switch";
import { type ReviewOutcome, reviewReasonValidator } from "./validators";

/**
 * Quiet in-app notes about someone's kits (#1217): Your kits shows the unseen
 * ones. Only what a review decided is pushed too, saying nothing of it
 * (`./push.ts`).
 */

const NOTICES_SHOWN = 20;
const BATCH = 50;

/** Whether they have another kit made from this one, besides `madeId`. */
async function remixedBefore(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	originalId: Id<"kits">,
	madeId: Id<"kits">
): Promise<boolean> {
	for await (const made of ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))) {
		if (made.remixOfKitId === originalId && made._id !== madeId) {
			return true;
		}
	}
	return false;
}

/**
 * Someone made their own kit from `original`: a note to its maker, never saying
 * who. Each save makes a new kit, so it's the first from their copy that counts:
 * saving over and over can't add up, nor can removing `original` and adding it
 * again while they keep a remix of it. None for a team or partner kit, for a
 * maker remixing their own, or for one whose account is being erased.
 */
export async function noteRemix(
	ctx: MutationCtx,
	{ install, kit }: { install: Doc<"kit_installs">; kit: Doc<"kits"> },
	/** The kit they just made from it. */
	madeId: Id<"kits">
): Promise<void> {
	const maker = kit.makerUserId;
	if (
		!maker ||
		maker === install.emotionalProfileId ||
		install.remixNoted ||
		(await remixedBefore(ctx, install.emotionalProfileId, kit._id, madeId)) ||
		(await beingErased(ctx, maker))
	) {
		return;
	}
	await ctx.db.patch("kit_installs", install._id, { remixNoted: true });
	await ctx.db.insert("kit_notices", {
		createdAt: Date.now(),
		emotionalProfileId: maker,
		kind: "remixed",
		kitId: kit._id,
	});
}

/** What a review decided, for the kit's maker: here, and a push that says only that there's news. */
export async function noteReview(
	ctx: MutationCtx,
	review: Doc<"kit_reviews">,
	outcome: ReviewOutcome
): Promise<void> {
	const maker = review.makerUserId;
	const kind = noticeOf(review, outcome);
	if (!(maker && kind) || (await beingErased(ctx, maker))) {
		return;
	}
	const noticeId = await ctx.db.insert("kit_notices", {
		createdAt: Date.now(),
		emotionalProfileId: maker,
		kind,
		kitId: review.kitId,
		reviewId: review._id,
	});
	await ctx.scheduler.runAfter(0, internal.kits.push.send, { noticeId });
}

const noticeValidator = v.object({
	id: v.id("kit_notices"),
	kind: v.string(),
	kitId: v.id("kits"),
	kitName: v.string(),
	/** The reviewer's own words, and why, when a review didn't list the kit. */
	note: v.optional(v.string()),
	reason: v.optional(reviewReasonValidator),
});

/**
 * Their unseen notes, newest first, each with its kit's name. An app skips a
 * `kind` it doesn't know. None with kits switched off.
 */
export const list = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		if (!kitsEnabled()) {
			return [];
		}
		const unseen = await ctx.db
			.query("kit_notices")
			.withIndex("by_emotionalProfileId_and_seenAt", (q) =>
				q.eq("emotionalProfileId", profile._id).eq("seenAt", undefined)
			)
			.order("desc")
			.take(NOTICES_SHOWN);
		const shown: Infer<typeof noticeValidator>[] = [];
		for (const { _id, kind, kitId, reviewId } of unseen) {
			const kit = await ctx.db.get("kits", kitId);
			const version = kit?.liveVersionId
				? await ctx.db.get("kit_versions", kit.liveVersionId)
				: null;
			if (version) {
				const review = reviewId && (await ctx.db.get("kit_reviews", reviewId));
				shown.push({
					id: _id,
					kind,
					kitId,
					kitName: version.name,
					note: review?.note,
					reason: review?.reason,
				});
			}
		}
		return shown;
	},
	returns: v.array(noticeValidator),
});

/** They've seen these: they don't show again. Anyone else's are left alone. */
export const markSeen = mutation({
	args: { noticeIds: v.array(v.id("kit_notices")) },
	handler: async (ctx, { noticeIds }) => {
		const { profile } = await requireAuth(ctx);
		const now = Date.now();
		for (const id of noticeIds.slice(0, NOTICES_SHOWN)) {
			const notice = await ctx.db.get("kit_notices", id);
			if (notice?.emotionalProfileId === profile._id && !notice.seenAt) {
				await ctx.db.patch("kit_notices", id, { seenAt: now });
			}
		}
		return null;
	},
	returns: v.null(),
});

/** Account deletion and a data wipe. Returns true while more remain. */
export async function drainKitNotices(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<boolean> {
	const notices = await ctx.db
		.query("kit_notices")
		.withIndex("by_emotionalProfileId_and_seenAt", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.take(BATCH);
	for (const notice of notices) {
		await ctx.db.delete("kit_notices", notice._id);
	}
	return notices.length === BATCH;
}
