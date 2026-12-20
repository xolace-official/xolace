import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { requireAuth } from "../lib/auth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { letterProfileOf, writeLimitOf } from "./profiles";
import { lateRiskValidator } from "./validators";

export const get = query({
	args: { now: queryNowArg },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const letterProfile = await letterProfileOf(ctx, profile._id);
		const optIn: "yes" | "no" | "unset" = letterProfile?.optIn ?? "unset";
		return {
			invite: (await ctx.db.query("letter_stats").first())?.invite ?? true,
			lastSentDay: letterProfile?.lastSentDay ?? null,
			lateRisk: letterProfile?.lateRisk ?? null,
			optIn,
			unopenedId:
				optIn === "yes" ? (letterProfile?.unopenedLetterId ?? null) : null,
			writeLimit: await writeLimitOf(
				ctx,
				profile,
				letterProfile,
				clientNow(args.now)
			),
		};
	},
	returns: v.object({
		invite: v.boolean(),
		lastSentDay: v.union(v.string(), v.null()),
		lateRisk: v.union(lateRiskValidator, v.null()),
		optIn: v.union(v.literal("unset"), v.literal("yes"), v.literal("no")),
		unopenedId: v.union(v.id("letters"), v.null()),
		writeLimit: v.union(v.literal("today"), v.literal("three"), v.null()),
	}),
});

/**
 * The care for a late risk was shown: it doesn't show again. `shown` is the
 * level the client showed; a crisis raised since then stays until it's shown
 * too. Without `shown` the client is taken to have shown elevated care, so a
 * stored crisis never clears on a call that didn't say it showed one.
 */
export const lateRiskShown = mutation({
	args: { shown: v.optional(lateRiskValidator) },
	handler: async (ctx, args) => {
		const { profile } = await requireAuth(ctx);
		const row = await letterProfileOf(ctx, profile._id);
		if (!row?.lateRisk) {
			return null;
		}
		const shown = args.shown ?? "elevated";
		if (shown === "elevated" && row.lateRisk === "crisis") {
			return null;
		}
		await ctx.db.patch("letter_profiles", row._id, { lateRisk: undefined });
		return null;
	},
	returns: v.null(),
});
