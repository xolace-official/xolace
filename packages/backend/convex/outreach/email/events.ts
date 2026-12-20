import { vOnEmailEventArgs } from "@convex-dev/resend";
import { v } from "convex/values";
import type { Doc } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import {
	type ClosedEmailStatus,
	closedEmailStatusValidator,
} from "../validators";
import { markEmailState } from "./state";

/** Resend's bounce type for an address that will never accept mail. */
const HARD_BOUNCE = "Permanent";

export interface ClosingEvent {
	resendEmailId: string;
	status: ClosedEmailStatus;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null;

export function closingEvent(payload: unknown): ClosingEvent | null {
	if (!(isRecord(payload) && isRecord(payload.data))) {
		return null;
	}
	const resendEmailId = payload.data.email_id;
	if (typeof resendEmailId !== "string" || resendEmailId === "") {
		return null;
	}
	if (payload.type === "email.complained") {
		return { resendEmailId, status: "complained" };
	}
	const { bounce } = payload.data;
	if (
		payload.type === "email.bounced" &&
		isRecord(bounce) &&
		bounce.type === HARD_BOUNCE
	) {
		return { resendEmailId, status: "unreachable" };
	}
	return null;
}

async function closeEmailFor(
	ctx: MutationCtx,
	delivery: Doc<"outreach_deliveries">,
	status: ClosedEmailStatus
): Promise<void> {
	const outreach = await ctx.db.get("outreach", delivery.outreachId);
	if (outreach) {
		await markEmailState(ctx, outreach.emotionalProfileId, status, Date.now());
	}
}

export const onEmailEvent = internalMutation({
	args: vOnEmailEventArgs,
	handler: async (ctx, { event, id }) => {
		const delivery = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_channel_provider_message", (q) =>
				q.eq("channel", "email").eq("providerMessageId", id)
			)
			.first();
		if (!delivery) {
			return null;
		}
		if (delivery.resendEmailId === undefined && event.data.email_id) {
			await ctx.db.patch("outreach_deliveries", delivery._id, {
				resendEmailId: event.data.email_id,
			});
		}
		const closing = closingEvent(event);
		if (closing) {
			await closeEmailFor(ctx, delivery, closing.status);
		}
		return null;
	},
	returns: v.null(),
});

export const closeByResendId = internalMutation({
	args: {
		resendEmailId: v.string(),
		status: closedEmailStatusValidator,
	},
	handler: async (ctx, { resendEmailId, status }) => {
		const delivery = await ctx.db
			.query("outreach_deliveries")
			.withIndex("by_channel_resend_email", (q) =>
				q.eq("channel", "email").eq("resendEmailId", resendEmailId)
			)
			.first();
		if (delivery) {
			await closeEmailFor(ctx, delivery, status);
		}
		return null;
	},
	returns: v.null(),
});
