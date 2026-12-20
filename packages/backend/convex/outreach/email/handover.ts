import { v } from "convex/values";
import { internalMutation } from "../../_generated/server";
import { queueEmail } from "./resend";

export const handOver = internalMutation({
	args: {
		deliveryId: v.id("outreach_deliveries"),
		email: v.object({
			from: v.string(),
			html: v.string(),
			replyTo: v.array(v.string()),
			subject: v.string(),
			text: v.string(),
			to: v.string(),
		}),
	},
	handler: async (ctx, { deliveryId, email }) => {
		const delivery = await ctx.db.get("outreach_deliveries", deliveryId);
		if (delivery?.status !== "sending") {
			return null;
		}
		const emailId = await queueEmail(ctx, {
			...email,
			idempotencyKey: deliveryId,
		});
		await ctx.db.patch("outreach_deliveries", deliveryId, {
			providerMessageId: emailId,
		});
		return emailId;
	},
	returns: v.union(v.null(), v.string()),
});
