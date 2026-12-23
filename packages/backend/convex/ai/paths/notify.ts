import { v } from "convex/values";
import { internal } from "../../_generated/api";
import { internalMutation } from "../../_generated/server";
import { captureKindling } from "../../paths/analytics";

const CONTENT = "Your kindling is ready: a few small things picked for you.";

export const notifyReady = internalMutation({
	args: {
		emotionalProfileId: v.id("emotional_profiles"),
		pathId: v.id("paths"),
	},
	handler: async (ctx, args) => {
		const { outcome } = await ctx.runMutation(
			internal.outreach.enqueue.enqueue,
			{
				content: { body: CONTENT },
				dedupeKey: `kindling_ready:${args.pathId}`,
				emotionalProfileId: args.emotionalProfileId,
				intent: "kindling_ready",
				provenance: { triggerReason: "kindling_generated" },
			}
		);
		if (outcome !== "queued") {
			return null;
		}

		await captureKindling(ctx, "path_notified", args.emotionalProfileId, {
			pathId: args.pathId,
		});
		return null;
	},
	returns: v.null(),
});
