import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation } from "../_generated/server";

const AUTH_PROVIDERS = [
	"google",
	"apple",
	"email",
] as const satisfies readonly Doc<"users">["authProvider"][];

export const promoteXolacer = internalMutation({
	args: { clerkUserId: v.string(), isXolacer: v.optional(v.boolean()) },
	handler: async (ctx, args) => {
		let user: Doc<"users"> | null = null;
		for (const authProvider of AUTH_PROVIDERS) {
			user = await ctx.db
				.query("users")
				.withIndex("by_auth_provider", (q) =>
					q
						.eq("authProvider", authProvider)
						.eq("authProviderAccountId", args.clerkUserId)
				)
				.unique();
			if (user) {
				break;
			}
		}

		if (!user) {
			throw new Error(
				`No user for Clerk id ${args.clerkUserId}. They have to sign in to the app at least once before they can be promoted.`
			);
		}
		if (user.accountStatus !== "active") {
			throw new Error(`Account is ${user.accountStatus}, not active`);
		}

		const isXolacer = args.isXolacer ?? true;
		await ctx.db.patch("users", user._id, { isXolacer, updatedAt: Date.now() });
		if (!isXolacer) {
			// Nobody can answer what waits for them. Their chats go on, as under a pause.
			await ctx.scheduler.runAfter(
				0,
				internal.xolacers.pause.declineWaitingFor,
				{ xolacerProfileId: user.emotionalProfileId }
			);
		}

		const profile = await ctx.db.get(
			"emotional_profiles",
			user.emotionalProfileId
		);
		const xolacerProfile = profile
			? await ctx.db
					.query("xolacer_profiles")
					.withIndex("by_profile", (q) =>
						q.eq("emotionalProfileId", profile._id)
					)
					.unique()
			: null;

		return {
			displayName: xolacerProfile?.displayName ?? "(profile not set up yet)",
			isXolacer,
		};
	},
	returns: v.object({ displayName: v.string(), isXolacer: v.boolean() }),
});
