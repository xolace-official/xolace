import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import {
	action,
	internalMutation,
	internalQuery,
	type QueryCtx,
} from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { rateLimiter } from "../lib/rateLimits";
import {
	fittingTools,
	memoryAccess,
	memoryAccessValidator,
	recitable,
	toolsToOffer,
} from "../memory/gate";
import {
	anyOfferable,
	type KitItemOffer,
	kitItemOffer,
	kitItemOfferValidator,
	mayOffer,
	openOfferHere,
} from "./stressExperiment";

/**
 * The solo path's kit item (#1251): the tile that replaces "Sit with this" on
 * the step after the mirror. Fitting reads the mirror's words, so it's an action; nothing
 * of it is kept, and what it offers counts only once shown
 * (`./experimentCard.ts`).
 */

/** Their session at its mirror, before a path is taken; null otherwise. */
async function mirroredSession(
	ctx: QueryCtx,
	profileId: Id<"emotional_profiles">,
	sessionId: Id<"sessions">
): Promise<(Doc<"sessions"> & { mirrorText: string }) | null> {
	const session = await ctx.db.get("sessions", sessionId);
	return session?.emotionalProfileId === profileId &&
		session.mirrorText &&
		session.confirmationState !== "gave_up" &&
		session.state !== "completed" &&
		session.state !== "abandoned"
		? { ...session, mirrorText: session.mirrorText }
		: null;
}

/** What to fit their tools to, or null when no item could be offered, before any search. */
export const begin = internalMutation({
	args: { sessionId: v.id("sessions") },
	handler: async (ctx, { sessionId }) => {
		const { profile } = await requireAuth(ctx);
		const session = await mirroredSession(ctx, profile._id, sessionId);
		const access = await memoryAccess(ctx, profile._id, "followUp");
		const now = Date.now();
		if (
			!(
				session &&
				recitable(access, session) &&
				((await openOfferHere(ctx, profile._id, "solo_path", { session })) ||
					(await mayOffer(ctx, profile._id, { session }, now))) &&
				(await anyOfferable(
					ctx,
					await toolsToOffer(ctx, access, [], now),
					"solo_path",
					now
				))
			)
		) {
			return null;
		}
		const { ok } = await rateLimiter.limit(ctx, "kitSoloFit", {
			key: profile._id,
		});
		return ok ? { access, text: session.mirrorText } : null;
	},
	returns: v.union(
		v.object({ access: memoryAccessValidator, text: v.string() }),
		v.null()
	),
});

/** The rules, asked over the tools that fit: `kitItemOffer`. */
export const pick = internalQuery({
	args: {
		fitting: v.array(v.id("memory_items")),
		now: v.number(),
		sessionId: v.id("sessions"),
	},
	handler: async (ctx, { fitting, now, sessionId }) => {
		const { profile } = await requireAuth(ctx);
		const session = await mirroredSession(ctx, profile._id, sessionId);
		if (!session) {
			return null;
		}
		const access = await memoryAccess(ctx, profile._id, "followUp");
		const fits = new Set(fitting);
		const ranked = await toolsToOffer(ctx, access, fitting, now);
		return await kitItemOffer(ctx, {
			moment: "solo_path",
			now,
			profileId: profile._id,
			ranked: ranked.filter((t) => fits.has(t._id)),
			source: { session },
		});
	},
	returns: v.union(kitItemOfferValidator, v.null()),
});

/**
 * One kit item to try on their own after this session's mirror, or none. An
 * item takes a tile's place, so only one that clearly fits is offered.
 */
export const get = action({
	args: {
		/** This build draws a `kitItem` and says when it's shown. */
		canShowKitItem: v.optional(v.literal(true)),
		sessionId: v.id("sessions"),
	},
	handler: async (
		ctx,
		{ canShowKitItem, sessionId }
	): Promise<{ kitItem?: KitItemOffer }> => {
		const input =
			canShowKitItem &&
			(await ctx.runMutation(internal.kits.soloOffer.begin, { sessionId }));
		if (!input) {
			return {};
		}
		const kitItem = await ctx.runQuery(internal.kits.soloOffer.pick, {
			fitting: await fittingTools(ctx, input.access, input.text, {
				clearly: true,
			}),
			now: Date.now(),
			sessionId,
		});
		return kitItem ? { kitItem } : {};
	},
	returns: v.object({ kitItem: v.optional(kitItemOfferValidator) }),
});
