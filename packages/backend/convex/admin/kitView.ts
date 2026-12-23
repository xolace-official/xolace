import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { contentAvailable } from "../kits/content";
import { clientItem, clientNeeds } from "../kits/read";
import { makerPaused } from "../kits/standing";
import {
	clientItemValidator,
	clientNeedValidator,
	creditValidator,
	makerTypeValidator,
	reviewReasonValidator,
	wordingFlagValidator,
} from "../kits/validators";

/**
 * A kit as staff read it (#1244, #1228): the version, item by item, as the app
 * draws it, plus who wrote each item's words, and its maker's standing. Never
 * who installed one, or anything from a maker's memory or sessions.
 */

const MAKER_KITS_READ = 200;
const MAKER_REVIEWS_READ = 200;

const staffItemValidator = v.object({
	...clientItemValidator.fields,
	draftedBy: v.union(v.literal("xolace"), v.literal("maker")),
	/** What Xolace flagged and the maker kept. */
	keptFlags: v.array(wordingFlagValidator),
});

export const staffVersionValidator = v.object({
	coverKey: v.string(),
	forWhen: v.string(),
	id: v.id("kit_versions"),
	items: v.array(staffItemValidator),
	name: v.string(),
	needs: v.array(clientNeedValidator),
	number: v.number(),
});

export async function staffVersion(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">
): Promise<Infer<typeof staffVersionValidator>> {
	const items: Infer<typeof staffItemValidator>[] = [];
	for (const item of version.items) {
		items.push({
			...clientItem(item),
			draftedBy: item.draftedBy,
			keptFlags: item.keptFlags ?? [],
			...((await contentAvailable(ctx, item))
				? {}
				: { unavailable: true as const }),
		});
	}
	return {
		coverKey: version.coverKey,
		forWhen: version.forWhen,
		id: version._id,
		items,
		name: version.name,
		needs: await clientNeeds(ctx, kit.needs),
		number: version.number,
	};
}

const reviewStateValidator = v.union(
	v.literal("waiting"),
	v.literal("approved"),
	v.literal("changes_asked"),
	v.literal("rejected")
);

export const staffReviewValidator = v.object({
	/** Absent once the maker's data is erased. */
	credit: v.optional(creditValidator),
	decidedAt: v.optional(v.number()),
	decidedBy: v.optional(v.string()),
	dueAt: v.number(),
	id: v.id("kit_reviews"),
	note: v.optional(v.string()),
	reason: v.optional(reviewReasonValidator),
	rulesVersion: v.optional(v.string()),
	state: reviewStateValidator,
	submittedAt: v.number(),
	versionId: v.id("kit_versions"),
});

export const staffReview = (
	review: Doc<"kit_reviews">
): Infer<typeof staffReviewValidator> => ({
	credit: review.credit,
	decidedAt: review.decidedAt,
	decidedBy: review.decidedBy,
	dueAt: review.dueAt,
	id: review._id,
	note: review.note,
	reason: review.reason,
	rulesVersion: review.rulesVersion,
	state: review.state,
	submittedAt: review.submittedAt,
	versionId: review.versionId,
});

export const staffMakerValidator = v.object({
	/** Kits of theirs off the shelf now, by a delisting or a takedown. */
	delisted: v.number(),
	/** Their past reviews, by what was decided. */
	past: v.object({
		approved: v.number(),
		changesAsked: v.number(),
		rejected: v.number(),
	}),
	paused: v.boolean(),
	/** For their credits page; staff only. Absent on a team or partner kit. */
	profileId: v.optional(v.id("emotional_profiles")),
	takenDown: v.number(),
	type: makerTypeValidator,
});

export async function staffMaker(
	ctx: QueryCtx,
	type: Doc<"kits">["makerType"],
	profileId: Id<"emotional_profiles"> | undefined
): Promise<Infer<typeof staffMakerValidator>> {
	const maker = {
		delisted: 0,
		past: { approved: 0, changesAsked: 0, rejected: 0 },
		paused: false,
		takenDown: 0,
		type,
	};
	if (!profileId) {
		return maker;
	}
	const reviews = await ctx.db
		.query("kit_reviews")
		.withIndex("by_makerUserId_and_state", (q) =>
			q.eq("makerUserId", profileId)
		)
		.take(MAKER_REVIEWS_READ);
	const kits = await ctx.db
		.query("kits")
		.withIndex("by_maker", (q) => q.eq("makerUserId", profileId))
		.take(MAKER_KITS_READ);
	const decided = (state: Doc<"kit_reviews">["state"]) =>
		reviews.filter((review) => review.state === state).length;
	const off = (shelf: Doc<"kits">["shelf"]) =>
		kits.filter((kit) => kit.shelf === shelf).length;
	return {
		...maker,
		delisted: off("delisted"),
		past: {
			approved: decided("approved"),
			changesAsked: decided("changes_asked"),
			rejected: decided("rejected"),
		},
		paused: await makerPaused(ctx, profileId),
		profileId,
		takenDown: off("taken_down"),
	};
}
