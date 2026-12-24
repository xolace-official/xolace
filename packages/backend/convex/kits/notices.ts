import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	type MutationCtx,
	mutation,
	type QueryCtx,
	query,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { beingErased } from "../memory/items";
import { remixesTold } from "./howItsGoing";
import { itemNamed } from "./installItems";
import { noticeOf } from "./reviews";
import { kitsEnabled } from "./switch";
import {
	type ReviewOutcome,
	type StandingNotice,
	whyReasonValidator,
} from "./validators";

/**
 * Quiet in-app notes about someone's kits (#1217): Your kits shows the unseen
 * ones. Only what a review decided, a delisting and a takedown are pushed too, to
 * the kit's maker, saying nothing of it (`./push.ts`).
 */

const NOTICES_SHOWN = 20;
const BATCH = 50;

/** One for the kit's maker: none for a team or partner kit, or while their account is erased. */
async function noteMaker(
	ctx: MutationCtx,
	{ _id: kitId, makerUserId }: Doc<"kits">,
	kind: "first_numbers" | "remixed"
): Promise<void> {
	if (makerUserId && !(await beingErased(ctx, makerUserId))) {
		await ctx.db.insert("kit_notices", {
			createdAt: Date.now(),
			emotionalProfileId: makerUserId,
			kind,
			kitId,
		});
	}
}

/**
 * A kit is on the shelf for the first time: when it was made from another, a note
 * to that one's maker, never saying who (#1196). One kept private or shared by link
 * sends none, or its maker could count people their numbers don't show yet.
 */
export async function noteRemixListed(
	ctx: MutationCtx,
	remixId: Id<"kits">
): Promise<void> {
	const remix = await ctx.db.get("kits", remixId);
	if (!remix?.remixOfKitId) {
		return;
	}
	const original = await ctx.db.get("kits", remix.remixOfKitId);
	if (!original?.makerUserId) {
		return;
	}
	const told = await remixesTold(ctx, original, original.makerUserId);
	if (await told?.(remix)) {
		await noteMaker(ctx, original, "remixed");
	}
}

/**
 * A kit's numbers show for the first time (#1254): to its maker, here alone. A
 * number is never pushed.
 */
export async function noteFirstNumbers(
	ctx: MutationCtx,
	kitId: Id<"kits">
): Promise<void> {
	const kit = await ctx.db.get("kits", kitId);
	if (kit) {
		await noteMaker(ctx, kit, "first_numbers");
	}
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

const PUSHED: ReadonlySet<StandingNotice> = new Set([
	"delisted",
	"delisted_by_report",
	"item_taken_down",
	"taken_down",
]);

/** What the team did about their kit, for its maker (#1247, #1248): a team or partner kit has none to tell. */
export async function noteStanding(
	ctx: MutationCtx,
	{ _id: kitId, makerUserId }: Pick<Doc<"kits">, "_id" | "makerUserId">,
	{
		delistingId,
		kind,
		takedownId,
	}: {
		delistingId?: Id<"kit_delistings">;
		kind: Exclude<
			StandingNotice,
			"copy_item_taken_down" | "copy_taken_down" | "report_looked_at"
		>;
		takedownId?: Id<"kit_takedowns">;
	}
): Promise<void> {
	if (!makerUserId || (await beingErased(ctx, makerUserId))) {
		return;
	}
	const noticeId = await ctx.db.insert("kit_notices", {
		createdAt: Date.now(),
		delistingId,
		emotionalProfileId: makerUserId,
		kind,
		kitId,
		takedownId,
	});
	if (PUSHED.has(kind)) {
		await ctx.scheduler.runAfter(0, internal.kits.push.send, { noticeId });
	}
}

/** The unseen ones that say something no longer so. */
async function dropUnseen(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">,
	stale: (notice: Doc<"kit_notices">) => boolean
): Promise<void> {
	for await (const notice of ctx.db
		.query("kit_notices")
		.withIndex("by_emotionalProfileId_and_seenAt", (q) =>
			q.eq("emotionalProfileId", profileId).eq("seenAt", undefined)
		)) {
		if (stale(notice)) {
			await ctx.db.delete("kit_notices", notice._id);
		}
	}
}

/** The pause they haven't heard of yet is over: nothing to say. */
export const dropPauseNotices = async (
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
) =>
	await dropUnseen(ctx, profileId, ({ kind }) => kind === "submissions_paused");

/** The kit was taken down, and its numbers with it: none to go and see. */
export async function dropNumbersNotice(
	ctx: MutationCtx,
	{ _id, makerUserId }: Doc<"kits">
): Promise<void> {
	if (makerUserId) {
		await dropUnseen(
			ctx,
			makerUserId,
			({ kind, kitId }) => kind === "first_numbers" && kitId === _id
		);
	}
}

/** "We've looked at this", for someone who reported a kit: never what came of it. */
export async function noteLookedAt(
	ctx: MutationCtx,
	{ reporterId, versionId }: Doc<"kit_reports">,
	kitId: Id<"kits">
): Promise<void> {
	if (reporterId && !(await beingErased(ctx, reporterId))) {
		await ctx.db.insert("kit_notices", {
			createdAt: Date.now(),
			emotionalProfileId: reporterId,
			kind: "report_looked_at",
			kitId,
			versionId,
		});
	}
}

/**
 * That a kit, or an item of one, is gone from someone's copy (#1248): not why, and
 * never which item, whose name may be what it was taken down for. Its maker hears
 * of the takedown itself.
 */
export async function noteCopyTakenDown(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	{ emotionalProfileId, versionId }: Doc<"kit_installs">,
	kind: "copy_item_taken_down" | "copy_taken_down"
): Promise<void> {
	if (
		emotionalProfileId !== kit.makerUserId &&
		!(await beingErased(ctx, emotionalProfileId))
	) {
		await ctx.db.insert("kit_notices", {
			createdAt: Date.now(),
			emotionalProfileId,
			kind,
			kitId: kit._id,
			versionId,
		});
	}
}

/** The words that go with a notice: a review's, a takedown's, or a delisting's once an admin gave some. */
async function whyOf(
	ctx: QueryCtx,
	{ delistingId, kind, reviewId, takedownId }: Doc<"kit_notices">
) {
	if (reviewId) {
		return await ctx.db.get("kit_reviews", reviewId);
	}
	if (takedownId) {
		return await ctx.db.get("kit_takedowns", takedownId);
	}
	return delistingId && kind === "delisted"
		? await ctx.db.get("kit_delistings", delistingId)
		: null;
}

const noticeValidator = v.object({
	id: v.id("kit_notices"),
	/** On `item_taken_down`, the item, as its maker named it. */
	item: v.optional(v.string()),
	kind: v.string(),
	kitId: v.id("kits"),
	kitName: v.string(),
	/** The team's own words, and why, when a review didn't list the kit or an admin delisted it or took it down. */
	note: v.optional(v.string()),
	reason: v.optional(whyReasonValidator),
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
		for (const notice of unseen) {
			const { _id, kind, kitId } = notice;
			const kit = await ctx.db.get("kits", kitId);
			const versionId = notice.versionId ?? kit?.liveVersionId;
			const version = versionId
				? await ctx.db.get("kit_versions", versionId)
				: null;
			if (version) {
				const why = await whyOf(ctx, notice);
				const itemKey = why && "itemKey" in why ? why.itemKey : undefined;
				shown.push({
					id: _id,
					item: itemKey && (await itemNamed(ctx, kitId, itemKey)),
					kind,
					kitId,
					kitName: version.name,
					note: why?.note,
					reason: why?.reason,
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
