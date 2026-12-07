/**
 * The giver's push when their gift is claimed (#1032, spec #1022). A
 * notification, not outreach: it relays what another person did.
 * Sent once per gift, because it's scheduled only where a gift turns
 * claimed, and that happens once: a credit gift in `claim`, a Plus month in
 * `granted`, or in `waitPlusMonth` when it waits for the claimer's Plus to
 * end (`granted` then stays quiet when it starts).
 *
 * The lock screen is a public surface, and the giver learns only whether
 * their gift was claimed (ADR 0009): the push names no one and carries no
 * gift id, only its type. Tapping it opens "Gifts you've given".
 *
 * Like letters' pushes, it waits out the giver's quiet window: nothing about
 * a gift claimed is urgent. The main switch and the Gifts switch
 * (`settings.ts`) stop it.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../_generated/server";
import { NUDGE_NOTIFICATION_SOUND } from "../lib/notificationSounds";
import { sendPushToProfile } from "../lib/pushNotifications";
import { quietWindowEndsAt } from "../outreach/quietWindow";

/** The push's `data.type`, which the app's tap handling routes on. */
const GIFT_CLAIMED = "gift_claimed";

const TITLE = "Your gift was claimed 💛";

/** Tells the giver, once the claim's own write has landed. */
export async function tellGiver(ctx: MutationCtx, gift: Doc<"gifts">) {
	await ctx.scheduler.runAfter(0, internal.gifts.push.send, {
		giftId: gift._id,
	});
}

async function activeAccount(
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
): Promise<boolean> {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();
	return user?.accountStatus === "active";
}

const preferencesOf = (
	ctx: MutationCtx,
	emotionalProfileId: Id<"emotional_profiles">
) =>
	ctx.db
		.query("preferences")
		.withIndex("by_profile", (q) =>
			q.eq("emotionalProfileId", emotionalProfileId)
		)
		.unique();

/**
 * Scheduled with `runAfter(0)`: a push that fails never rolls back the
 * claim. Re-reads the gift for its giver when it runs, so a giver whose
 * account was deleted since (detached from their gifts) is told nothing.
 */
export const send = internalMutation({
	args: { giftId: v.id("gifts") },
	handler: async (ctx, args) => {
		const gift = await ctx.db.get("gifts", args.giftId);
		const giver = gift?.status === "claimed" ? gift.giverProfileId : undefined;
		if (!(giver && (await activeAccount(ctx, giver)))) {
			return null;
		}
		const notifications = (await preferencesOf(ctx, giver))?.notifications;
		if (!notifications?.enabled || notifications.gifts === false) {
			return null;
		}
		const quietUntil = quietWindowEndsAt(notifications, Date.now());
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
