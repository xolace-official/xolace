import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { contentAvailable } from "../kits/content";
import { curatedNeeds } from "../kits/curation";
import { itemTakenDown } from "../kits/links";
import { clientItem } from "../kits/read";
import { sentByMaker } from "../kits/reviews";
import { delistedTimes, standingOf } from "../kits/standing";
import {
	clientItemValidator,
	clientNeedValidator,
	creditValidator,
	makerTypeValidator,
	partnerApprovalValidator,
	reviewKindValidator,
	reviewReasonValidator,
	reviewStateValidator,
	wordingFlagValidator,
} from "../kits/validators";
import { needsOf } from "./enteredKit";

/**
 * A kit as staff read it (#1244, #1228): the version, item by item, as the app
 * draws it, plus who wrote each item's words, and its maker's standing. Never
 * who installed one, or anything from a maker's memory or sessions.
 */

const MAKER_COUNT_MAX = 200;
const DELISTINGS_SHOWN = 20;

export const staffNeedValidator = v.object({
	...clientNeedValidator.fields,
	/** Not on the shelf any more: nobody but staff sees the kit under it. */
	hidden: v.optional(v.literal(true)),
});

/** Needs as staff read them: hidden ones too, which a kit may still be under. */
export async function staffNeeds(
	ctx: QueryCtx,
	slugs: readonly string[]
): Promise<Infer<typeof staffNeedValidator>[]> {
	const curated = new Map(
		(await curatedNeeds(ctx)).map((need) => [need.slug, need])
	);
	return slugs.flatMap((slug) => {
		const need = curated.get(slug);
		return need
			? [
					{
						...(need.active ? {} : { hidden: true as const }),
						label: need.label,
						slug,
					},
				]
			: [];
	});
}

/**
 * Whether staff may read this version of a kit: sent by link or to review
 * (`reviewed`; one taken back too, since staff may have read it), or on the
 * shelf. One saved and never sent is still its maker's alone.
 */
export const staffMayRead = (
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	reviewed: ReadonlySet<Id<"kit_versions">>
): boolean =>
	version.sentAt !== undefined ||
	reviewed.has(version._id) ||
	version.reviewedAt !== undefined ||
	(kit.shelf !== "none" && version._id === kit.liveVersionId);

/**
 * What an item was last called where staff may read it, by key: its maker may
 * have dropped or renamed it since, in a version they never sent.
 */
export async function staffItemNamed(
	ctx: QueryCtx,
	kit: Doc<"kits">,
	itemKey: string
): Promise<string | undefined> {
	const reviewed = new Set<Id<"kit_versions">>();
	for await (const { versionId } of ctx.db
		.query("kit_reviews")
		.withIndex("by_kitId_and_submittedAt", (q) => q.eq("kitId", kit._id))) {
		reviewed.add(versionId);
	}
	for await (const version of ctx.db
		.query("kit_versions")
		.withIndex("by_kit_and_number", (q) => q.eq("kitId", kit._id))
		.order("desc")) {
		const item = version.items.find((i) => i.itemKey === itemKey);
		if (item && staffMayRead(kit, version, reviewed)) {
			return item.name;
		}
	}
}

const staffItemValidator = v.object({
	...clientItemValidator.fields,
	draftedBy: v.union(v.literal("xolace"), v.literal("maker")),
	/** What Xolace flagged and the maker kept. */
	keptFlags: v.array(wordingFlagValidator),
	/** It was taken down (#1248): no copy has it any more. */
	takenDown: v.optional(v.literal(true)),
});

export const staffVersionValidator = v.object({
	coverKey: v.string(),
	forWhen: v.string(),
	id: v.id("kit_versions"),
	items: v.array(staffItemValidator),
	name: v.string(),
	needs: v.array(staffNeedValidator),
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
			...(itemTakenDown(kit, item.itemKey) ? { takenDown: true as const } : {}),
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
		needs: await staffNeeds(ctx, needsOf(kit, version)),
		number: version.number,
	};
}

export const staffReviewValidator = v.object({
	/** It asks to look at a rejection again, with what its maker wrote (#1245). */
	appeal: v.optional(v.object({ note: v.optional(v.string()) })),
	/** Absent once the maker's data is erased. */
	credit: v.optional(creditValidator),
	decidedAt: v.optional(v.number()),
	decidedBy: v.optional(v.string()),
	dueAt: v.number(),
	id: v.id("kit_reviews"),
	/** Unset on a kit's first way onto the shelf. */
	kind: v.optional(reviewKindValidator),
	note: v.optional(v.string()),
	/** On a partner's kit: when they approved this wording, and where that's kept. */
	partnerApproval: v.optional(partnerApprovalValidator),
	reason: v.optional(reviewReasonValidator),
	rulesVersion: v.optional(v.string()),
	state: reviewStateValidator,
	submittedAt: v.number(),
	versionId: v.id("kit_versions"),
});

export const staffReview = (
	review: Doc<"kit_reviews">
): Infer<typeof staffReviewValidator> => ({
	...(review.appealOf ? { appeal: { note: review.appealNote } } : {}),
	credit: review.credit,
	decidedAt: review.decidedAt,
	decidedBy: review.decidedBy,
	dueAt: review.dueAt,
	id: review._id,
	kind: review.kind,
	note: review.note,
	partnerApproval: review.partnerApproval,
	reason: review.reason,
	rulesVersion: review.rulesVersion,
	state: review.state,
	submittedAt: review.submittedAt,
	versionId: review.versionId,
});

export const staffMakerValidator = v.object({
	/**
	 * When kits of theirs were delisted, newest first, as the pause rule counts
	 * them: the browser counts the last 90 days, since a query can't read the clock.
	 */
	delistedAt: v.array(v.number()),
	/** When a pause was last lifted: the rule counts none before (#1248). */
	liftedAt: v.optional(v.number()),
	/** Their past reviews, by what was decided. */
	past: v.object({
		approved: v.number(),
		changesAsked: v.number(),
		rejected: v.number(),
	}),
	paused: v.boolean(),
	/** The rule that paused them, so a dismissed report can lift it; unset once an admin did (#1248). */
	pausedFor: v.optional(v.literal("delistings")),
	/** For their credits page; staff only. Absent on a team or partner kit. */
	profileId: v.optional(v.id("emotional_profiles")),
	/** Times a kit of theirs, or an item of one, was taken down. */
	takenDown: v.number(),
	type: makerTypeValidator,
});

export async function staffMaker(
	ctx: QueryCtx,
	type: Doc<"kits">["makerType"],
	profileId: Id<"emotional_profiles"> | undefined
): Promise<Infer<typeof staffMakerValidator>> {
	const maker: Infer<typeof staffMakerValidator> = {
		delistedAt: [],
		past: { approved: 0, changesAsked: 0, rejected: 0 },
		paused: false,
		takenDown: 0,
		type,
	};
	if (!profileId) {
		return maker;
	}
	// Content that went away says nothing of its maker.
	const decided = async (state: Doc<"kit_reviews">["state"]) => {
		let count = 0;
		for await (const review of ctx.db
			.query("kit_reviews")
			.withIndex("by_makerUserId_and_state", (q) =>
				q.eq("makerUserId", profileId).eq("state", state)
			)) {
			count += sentByMaker(review) ? 1 : 0;
			if (count === MAKER_COUNT_MAX) {
				break;
			}
		}
		return count;
	};
	const standing = await standingOf(ctx, profileId);
	// One that only followed a kit theirs was made from isn't theirs to answer for.
	let takenDown = 0;
	for await (const takedown of ctx.db
		.query("kit_takedowns")
		.withIndex("by_makerUserId_and_at", (q) =>
			q.eq("makerUserId", profileId)
		)) {
		takenDown += takedown.ofTakedownId === undefined ? 1 : 0;
		if (takenDown === MAKER_COUNT_MAX) {
			break;
		}
	}
	return {
		...maker,
		delistedAt: await delistedTimes(ctx, profileId, {
			limit: DELISTINGS_SHOWN,
		}),
		liftedAt: standing?.liftedAt,
		past: {
			approved: await decided("approved"),
			changesAsked: await decided("changes_asked"),
			rejected: await decided("rejected"),
		},
		paused: standing?.pausedAt !== undefined,
		pausedFor: standing?.pausedFor,
		profileId,
		takenDown,
	};
}
