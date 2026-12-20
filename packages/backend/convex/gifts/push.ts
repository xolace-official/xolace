import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { featurePushGate } from "../lib/notificationPrefs";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import { quietWindowEndsAt } from "../outreach/quietWindow";

const GIFT_CLAIMED = "gift_claimed";

const TITLE = "Your gift was claimed 💛";

export async function tellGiver(ctx: MutationCtx, gift: Doc<"gifts">) {
	await ctx.scheduler.runAfter(0, internal.gifts.push.send, {
		giftId: gift._id,
	});
}

/** Scheduled with `runAfter(0)`: a push that fails never rolls back the claim. */
export const send = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, args) => {
		const gift = await ctx.db.get("gifts", args.giftId);
		const giver = gift?.status === "claimed" ? gift.giverProfileId : undefined;
		if (!giver) {
			return null;
		}
		const gate = await featurePushGate(ctx, giver, "gifts");
		if (!gate.open) {
			return null;
		}
		const quietUntil = quietWindowEndsAt(gate.notifications, Date.now());
		if (quietUntil !== null) {
			await ctx.scheduler.runAt(quietUntil, internal.gifts.push.send, args);
			return null;
		}
		await sendPushToProfile(ctx, {
			emotionalProfileId: giver,
			notification: {
				title: TITLE,
				...NUDGE_NOTIFICATION_SOUND,
				data: { type: GIFT_CLAIMED },
			},
		});
		return null;
	},
	returns: v.null(),
});
