import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { fallbackFollowUpCard } from "../ai/prompts/followUpCardWriter";
import { followUpCadence } from "../lib/followUpCadence";
import { startFollowUpCadence } from "./cadence";
import { supersedeCard } from "./supersede";
import { getActiveCardForProfile } from "./turn";

/**
 * The acute follow-up after a crisis in chat, as after a session's, but with no session
 * and nothing written from the words: no model reads chat but the safety check (ADR 0016).
 */
export const start = internalMutation({
	args: { eventId: v.id("escalation_events") },
	handler: async (ctx, { eventId }) => {
		const event = await ctx.db.get("escalation_events", eventId);
		// Deleting an account or wiping its data takes the person off the event.
		if (!event?.emotionalProfileId) {
			return null;
		}
		// Acute goes before every tier, so whatever is open makes way.
		const active = await getActiveCardForProfile(ctx, event.emotionalProfileId);
		if (active) {
			await supersedeCard(ctx, active);
		}
		const cadence = followUpCadence({ safeguardLevel: "crisis" });
		await ctx.db.insert("follow_up_cards", {
			cardText: fallbackFollowUpCard(cadence.tier),
			createdAt: Date.now(),
			emotionalProfileId: event.emotionalProfileId,
			escalationDerived: true,
			status: "pending",
			tier: cadence.tier,
			workflowId: await startFollowUpCadence(
				ctx,
				event.emotionalProfileId,
				cadence
			),
		});
		return null;
	},
	returns: v.null(),
});
