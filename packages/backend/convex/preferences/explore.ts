import type { Infer } from "convex/values";
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import {
	exploreContinueItemValidator,
	exploreHiddenContinueValidator,
} from "../lib/validators";
import { preferencesRow, requirePreferencesRow } from "./row";

type ContinueItem = Infer<typeof exploreContinueItemValidator>;

export const MAX_HIDDEN_CONTINUE = 50;

const sameItem = (a: ContinueItem, b: ContinueItem) =>
	a.kind === b.kind && a.id === b.id;

export const get = query({
	args: {},
	handler: async (ctx) => {
		const { profile } = await requireAuth(ctx);
		const prefs = await preferencesRow(ctx, profile._id);
		return {
			hiddenContinue: prefs?.exploreHiddenContinue ?? [],
			usesSessions: prefs?.exploreUsesSessions ?? true,
		};
	},
	returns: v.object({
		hiddenContinue: v.array(exploreHiddenContinueValidator),
		usesSessions: v.boolean(),
	}),
});

/**
 * "Remove from here". Hiding a card that's already hidden moves it to the
 * newest end with a fresh `hiddenAt`.
 */
export const hideContinueItem = mutation({
	args: { item: exploreContinueItemValidator },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const prefs = await requirePreferencesRow(ctx, profile._id);
		const others = (prefs.exploreHiddenContinue ?? []).filter(
			(h) => !sameItem(h.item, args.item)
		);
		await ctx.db.patch("preferences", prefs._id, {
			exploreHiddenContinue: [
				...others,
				{ hiddenAt: Date.now(), item: args.item },
			].slice(-MAX_HIDDEN_CONTINUE),
		});
		return null;
	},
	returns: v.null(),
});

/** "Don't use my sessions here" (false), or turning it back on (true). */
export const setUsesSessions = mutation({
	args: { usesSessions: v.boolean() },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const prefs = await requirePreferencesRow(ctx, profile._id);
		if ((prefs.exploreUsesSessions ?? true) !== args.usesSessions) {
			await ctx.db.patch("preferences", prefs._id, {
				exploreUsesSessions: args.usesSessions,
			});
		}
		return null;
	},
	returns: v.null(),
});
