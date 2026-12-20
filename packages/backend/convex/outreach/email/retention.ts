import { v } from "convex/values";
import { components } from "../../_generated/api";
import { internalMutation } from "../../_generated/server";

const DAY_MS = 24 * 60 * 60 * 1000;
const FINISHED_EMAIL_MS = 7 * DAY_MS;
const ABANDONED_EMAIL_MS = 28 * DAY_MS;

export const cleanup = internalMutation({
	args: {},
	handler: async (ctx) => {
		await ctx.scheduler.runAfter(0, components.resend.lib.cleanupOldEmails, {
			olderThan: FINISHED_EMAIL_MS,
		});
		await ctx.scheduler.runAfter(
			0,
			components.resend.lib.cleanupAbandonedEmails,
			{ olderThan: ABANDONED_EMAIL_MS }
		);
		return null;
	},
	returns: v.null(),
});
