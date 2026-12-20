import { ConvexError, v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { assertPublishable } from "./publishGates";
import { retiredAtAfter } from "./write";

async function bySlug(ctx: MutationCtx, slug: string) {
	const e = await ctx.db
		.query("library_entries")
		.withIndex("by_slug", (q) => q.eq("slug", slug))
		.unique();
	if (!e) {
		throw new ConvexError(`library entry "${slug}" not found`);
	}
	return e;
}

export const setActive = internalMutation({
	args: { active: v.boolean(), slug: v.string() },
	handler: async (ctx, { slug, active }) => {
		const e = await bySlug(ctx, slug);
		if (active) {
			assertPublishable({ ...e, active });
		}
		const now = Date.now();
		await ctx.db.patch("library_entries", e._id, {
			active,
			retiredAt: retiredAtAfter(e, active, now),
			updatedAt: now,
		});
		await ctx.scheduler.runAfter(0, internal.ai.library.embed.indexEntry, {
			entryId: e._id,
		});
		return null;
	},
	returns: v.null(),
});

export const markSafetyReviewed = internalMutation({
	args: { slug: v.string() },
	handler: async (ctx, { slug }) => {
		const e = await bySlug(ctx, slug);
		if (e.kind !== "explainer") {
			throw new ConvexError(
				`library entry "${slug}" is a ${e.kind}, not an explainer`
			);
		}
		await ctx.db.patch("library_entries", e._id, {
			safetyReviewedAt: Date.now(),
		});
		return null;
	},
	returns: v.null(),
});
