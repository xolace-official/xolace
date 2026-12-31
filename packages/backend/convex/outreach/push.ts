import type { Doc } from "../_generated/dataModel";
import { hintStands, KIT_HINT } from "../kits/checkInHint";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import type { MutationAdapter } from "./adapters";
import { ChannelError } from "./channelError";

type NotificationType = Doc<"notification_log">["type"];

/**
 * The old `notification_log.type` literal for an outreach (ADR 0001). Shipped
 * builds read it off the push payload and the history list.
 */
export function legacyNotificationType(
	outreach: Pick<Doc<"outreach">, "intent" | "provenance">
): NotificationType {
	if (outreach.intent === "nudge") {
		return "follow_up";
	}
	if (outreach.intent === "welcome") {
		throw new ChannelError("permanent", { code: "intent_not_allowed" });
	}
	if (outreach.provenance.affirmation) {
		return "affirmation";
	}
	// New since shipped builds: they land a gentle return on home.
	if (
		outreach.intent === "event_check_in" ||
		outreach.intent === "kept_question"
	) {
		return "gentle_return";
	}
	return outreach.intent;
}

/**
 * The payload is the one `notifications.schedule` sent before the cutover, and
 * it writes the `notification_log` row shipped builds depend on: push's
 * compatibility record (ADR 0001), one per push delivery.
 */
export const pushAdapter: Omit<MutationAdapter, "pool"> = {
	channel: "push",
	configured: () => true,
	deliveryMode: "push",
	send: async (ctx, _delivery, outreach) => {
		const now = Date.now();
		const type = legacyNotificationType(outreach);
		const { provenance } = outreach;

		const notificationLogId = await ctx.db.insert("notification_log", {
			content: outreach.content.body,
			createdAt: now,
			delivered: true,
			emotionalProfileId: outreach.emotionalProfileId,
			outreachId: outreach._id,
			scheduledFor: outreach.sendAt ?? outreach.createdAt,
			sentAt: now,
			triggerReason: provenance.triggerReason,
			type,
			...(provenance.reachUsed && { reachUsed: provenance.reachUsed }),
			...(provenance.patternContextUsed !== undefined && {
				patternContextUsed: provenance.patternContextUsed,
			}),
			...(provenance.generatedBy && { generatedBy: provenance.generatedBy }),
		});

		// Shipped builds already route `screen: "quotes"`; `quoteId` is for the app to land on that quote.
		const quoteTap =
			outreach.moment?.kind === "daily_quote"
				? { quoteId: outreach.moment.quoteId, screen: "quotes" }
				: {};

		// New builds open the check-in on its card (#1249); shipped builds
		// read only the type and land on Today, where the card waits.
		const checkInTap =
			outreach.intent === "event_check_in" && outreach.followUpId
				? { cardId: outreach.followUpId }
				: {};

		// Opens Reflect with the question. A build from before it reads a gentle return, and opens Today.
		const keptTap =
			outreach.moment?.kind === "kept_question"
				? { keptId: outreach.moment.keptId }
				: {};

		const reached = await sendPushToProfile(ctx, {
			emotionalProfileId: outreach.emotionalProfileId,
			...((await hintStands(ctx, outreach, now)) && {
				kitItemBody: `${outreach.content.body}${KIT_HINT}`,
			}),
			notification: {
				body: outreach.content.body,
				channelId: NUDGE_NOTIFICATION_SOUND.channelId,
				data: {
					logId: notificationLogId,
					type,
					...quoteTap,
					...checkInTap,
					...keptTap,
				},
				// iOS reads the sound off the payload; Android ignores it and takes the
				// sound from the channel. Sending both covers the two platforms in one
				// call. Deliberately not the `default` channel — that one exists
				// without a sound on every device already running the app, and a
				// channel's sound can never be changed after creation.
				sound: NUDGE_NOTIFICATION_SOUND.sound,
				title: outreach.content.title ?? "Xolace",
			},
		});

		if (reached === 0) {
			await ctx.db.delete("notification_log", notificationLogId);
			throw new ChannelError("unreachable", { code: "no_device" });
		}

		return { notificationLogId };
	},
};
