import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation } from "../_generated/server";
import { featurePushGate } from "../lib/notificationPrefs";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import { quietWindowEndsAt } from "../outreach/quietWindow";
import { kitsEnabled } from "./switch";

/**
 * The one push kits send (#1196): there's news about a kit of theirs. A lock
 * screen is anyone's to read, so never the kit's name or what was decided; the
 * notice in Your kits says that. None once they've seen it there.
 */
export const send = internalMutation({
	args: { noticeId: v.id("kit_notices") },
	handler: async (ctx, args) => {
		const notice = await ctx.db.get("kit_notices", args.noticeId);
		if (!(notice && notice.seenAt === undefined && kitsEnabled())) {
			return null;
		}
		const { emotionalProfileId } = notice;
		const gate = await featurePushGate(ctx, emotionalProfileId, null);
		if (!gate.open) {
			return null;
		}
		const quietUntil = quietWindowEndsAt(gate.notifications, Date.now());
		if (quietUntil !== null) {
			await ctx.scheduler.runAt(quietUntil, internal.kits.push.send, args);
			return null;
		}
		await sendPushToProfile(ctx, {
			emotionalProfileId,
			notification: {
				...NUDGE_NOTIFICATION_SOUND,
				data: { type: "kit_news" },
				title: "There's news about your kit",
			},
		});
		return null;
	},
	returns: v.null(),
});
