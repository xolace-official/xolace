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
import { noticeOf } from "./reviews";
import { kitsEnabled } from "./switch";
import {
	type ReviewOutcome,
	reviewReasonValidator,
	type StandingNotice,
} from "./validators";

/**
 * Quiet in-app notes about someone's kits (#1217): Your kits shows the unseen
 * ones. Only what a review decided and a delisting are pushed too, saying
 * nothing of it (`./push.ts`).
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

const PUSHED: ReadonlySet<StandingNotice> = new Set([
	"delisted",
	"delisted_by_report",
]);

/** What came of a report of their kit, for its maker (#1247): a team or partner kit has none to tell. */
export async function noteStanding(
	ctx: MutationCtx,
	{ _id: kitId, makerUserId }: Pick<Doc<"kits">, "_id" | "makerUserId">,
	{
		delistingId,
		kind,
	}: {
		delistingId?: Id<"kit_delistings">;
		kind: Exclude<StandingNotice, "report_looked_at">;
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
	});
	if (PUSHED.has(kind)) {
		await ctx.scheduler.runAfter(0, internal.kits.push.send, { noticeId });
	}
}

/** The pause they haven't heard of yet is over: nothing to say. */
export async function dropPauseNotices(
	ctx: MutationCtx,
	profileId: Id<"emotional_profiles">
): Promise<void> {
	for await (const { _id, kind } of ctx.db
		.query("kit_notices")
		.withIndex("by_emotionalProfileId_and_seenAt", (q) =>
			q.eq("emotionalProfileId", profileId).eq("seenAt", undefined)
		)) {
		if (kind === "submissions_paused") {
			await ctx.db.delete("kit_notices", _id);
		}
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

/** The words that go with a notice: a review's, or a delisting's once an admin gave some. */
async function whyOf(
	ctx: QueryCtx,
	{ delistingId, kind, reviewId }: Doc<"kit_notices">
) {
	if (reviewId) {
		return await ctx.db.get("kit_reviews", reviewId);
	}
	return delistingId && kind === "delisted"
		? await ctx.db.get("kit_delistings", delistingId)
		: null;
}

const noticeValidator = v.object({
	id: v.id("kit_notices"),
	kind: v.string(),
	kitId: v.id("kits"),
	kitName: v.string(),
	/** The team's own words, and why, when a review didn't list the kit or an admin delisted it. */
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
		for (const notice of unseen) {
			const { _id, kind, kitId } = notice;
			const kit = await ctx.db.get("kits", kitId);
			const versionId = notice.versionId ?? kit?.liveVersionId;
			const version = versionId
				? await ctx.db.get("kit_versions", versionId)
				: null;
			if (version) {
				const why = await whyOf(ctx, notice);
				shown.push({
					id: _id,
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
