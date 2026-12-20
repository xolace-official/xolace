import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { WELCOME_SUBJECT, welcomeText } from "./email/welcomeCopy";

const WELCOME_DELAY_MS = 30 * 60_000;

export async function scheduleWelcome(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<void> {
	await ctx.scheduler.runAfter(
		WELCOME_DELAY_MS,
		internal.outreach.welcome.sendWelcome,
		{ emotionalProfileId }
	);
}

export const resendMissedWelcomes = internalMutation({
	args: { dryRun: v.optional(v.boolean()), since: v.number() },
	handler: async (ctx, { dryRun = true, since }) => {
		const before = Date.now() - WELCOME_DELAY_MS;
		const users = await ctx.db
			.query("users")
			.withIndex("by_creation_time", (q) =>
				q.gte("_creationTime", since).lt("_creationTime", before)
			)
			.collect();
		const missed = new Set<Id<"emotional_profiles">>();
		let alreadyWelcomed = 0;
		for (const { emotionalProfileId } of users) {
			if (missed.has(emotionalProfileId)) {
				continue;
			}
			const welcome = await ctx.db
				.query("outreach")
				.withIndex("by_dedupe", (q) =>
					q.eq("dedupeKey", `welcome:${emotionalProfileId}`)
				)
				.first();
			if (welcome) {
				alreadyWelcomed += 1;
				continue;
			}
			missed.add(emotionalProfileId);
		}
		if (!dryRun) {
			for (const emotionalProfileId of missed) {
				await ctx.scheduler.runAfter(0, internal.outreach.welcome.sendWelcome, {
					emotionalProfileId,
				});
			}
		}
		return {
			alreadyWelcomed,
			dryRun,
			missed: [...missed],
			usersChecked: users.length,
		};
	},
	returns: v.object({
		alreadyWelcomed: v.number(),
		dryRun: v.boolean(),
		missed: v.array(v.id("emotional_profiles")),
		usersChecked: v.number(),
	}),
});

export const sendWelcome = internalMutation({
	args: { emotionalProfileId: v.id("emotional_profiles") },
	handler: async (ctx, { emotionalProfileId }) => {
		await ctx.runMutation(internal.outreach.enqueue.enqueue, {
			content: { body: welcomeText(), title: WELCOME_SUBJECT },
			dedupeKey: `welcome:${emotionalProfileId}`,
			emotionalProfileId,
			intent: "welcome",
			provenance: { triggerReason: "signed_up" },
		});
		return null;
	},
	returns: v.null(),
});
