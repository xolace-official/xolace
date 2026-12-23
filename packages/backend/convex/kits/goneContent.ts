import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { KIT_REVIEW } from "../lib/shared";
import { contentAvailable } from "./content";
import { decidedOn } from "./reviews";

/**
 * Kits on the shelf whose content went away (#1245, #1183): an exercise switched
 * off, a track or read retired, a piece deleted. Every page already draws such an
 * item as unavailable the moment it's gone; this sends the kit back to a
 * reviewer, once, who keeps it as it is or asks its maker for changes. The kit
 * stays on the shelf meanwhile, unless nothing in it opens any more.
 *
 * It looks at every listed kit instead of being told, because content goes in a
 * dozen places (imports, seeds, admin, a maker's own erasure) and a new one would
 * be forgotten.
 */

const KITS_PER_RUN = 20;

/** The admin who entered this version, on a team or partner kit. */
async function whoEntered(
	ctx: MutationCtx,
	version: Doc<"kit_versions">
): Promise<string | undefined> {
	for await (const review of decidedOn(ctx, version.kitId)) {
		if (review.versionId === version._id && review.enteredBy) {
			return review.enteredBy;
		}
	}
}

async function openContentReview(
	ctx: MutationCtx,
	kit: Doc<"kits">,
	version: Doc<"kit_versions">,
	gone: string[]
): Promise<void> {
	const now = Date.now();
	const contentReviewId = await ctx.db.insert("kit_reviews", {
		dueAt: now + KIT_REVIEW.dueMs,
		// Whoever entered a team or partner kit doesn't decide on it here either.
		enteredBy: await whoEntered(ctx, version),
		goneItems: gone,
		kind: "content_gone",
		kitId: kit._id,
		makerType: kit.makerType,
		makerUserId: kit.makerUserId,
		state: "waiting",
		submittedAt: now,
		versionId: version._id,
	});
	await ctx.db.patch("kits", kit._id, { contentReviewId });
}

/**
 * Calls off the review that waits: what it was about is back, or a newer version
 * is on the shelf. Nobody sent it or decided on it, so it leaves no row; one
 * that was decided stays as the record, and the kit only lets go of it.
 */
export async function dropContentReview(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<void> {
	const review =
		kit.contentReviewId &&
		(await ctx.db.get("kit_reviews", kit.contentReviewId));
	if (review?.state === "waiting") {
		await ctx.db.delete("kit_reviews", review._id);
	}
	await ctx.db.patch("kits", kit._id, { contentReviewId: undefined });
}

/** Brings one listed kit's content review in line with what's gone now. */
export async function checkContent(
	ctx: MutationCtx,
	kit: Doc<"kits">
): Promise<void> {
	const version =
		kit.liveVersionId && (await ctx.db.get("kit_versions", kit.liveVersionId));
	if (!version) {
		return;
	}
	const gone: string[] = [];
	for (const item of version.items) {
		if (!(await contentAvailable(ctx, item))) {
			gone.push(item.itemKey);
		}
	}
	const nothingLeft =
		gone.length === version.items.length ? (true as const) : undefined;
	if (kit.nothingLeft !== nothingLeft) {
		await ctx.db.patch("kits", kit._id, { nothingLeft });
	}
	const last =
		kit.contentReviewId &&
		(await ctx.db.get("kit_reviews", kit.contentReviewId));
	const seen = new Set(last ? last.goneItems : []);
	const news = gone.some((key) => !seen.has(key));
	if (gone.length === 0) {
		if (last) {
			await dropContentReview(ctx, kit);
		}
		return;
	}
	if (last?.state === "waiting") {
		if (news || seen.size !== gone.length) {
			await ctx.db.patch("kit_reviews", last._id, { goneItems: gone });
		}
		return;
	}
	if (news) {
		await openContentReview(ctx, kit, version, gone);
	}
}

export const sweep = internalMutation({
	args: { cursor: v.optional(v.string()) },
	handler: async (ctx, { cursor }) => {
		const { continueCursor, isDone, page } = await ctx.db
			.query("kits")
			.withIndex("by_shelf_and_listedAt", (q) => q.eq("shelf", "listed"))
			.paginate({ cursor: cursor ?? null, numItems: KITS_PER_RUN });
		for (const kit of page) {
			await checkContent(ctx, kit);
		}
		if (!isDone) {
			await ctx.scheduler.runAfter(0, internal.kits.goneContent.sweep, {
				cursor: continueCursor,
			});
		}
		return null;
	},
	returns: v.null(),
});
