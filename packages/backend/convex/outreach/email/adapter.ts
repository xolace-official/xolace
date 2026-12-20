import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { primaryEmailOf } from "../../integrations/clerk";
import { clerkUserIdOf } from "../../jobs/clerkUserDeletion";
import type { ActionAdapter } from "../adapters";
import { ChannelError } from "../channelError";
import type { EmailTemplate, OutreachIntent } from "../validators";
import {
	allowlisted,
	emailConfigured,
	emailSender,
	emailTestMode,
	TEST_MODE_RECIPIENT,
} from "./config";
import { cancelQueuedEmail } from "./resend";

const TOO_MANY_REQUESTS = 429;
const SERVER_ERROR = 500;

const DEFAULT_SUBJECT = "Xolace";

const TEMPLATES: Partial<Record<OutreachIntent, EmailTemplate>> = {
	welcome: "welcome",
};

// biome-ignore lint/style/useConsistentTypeDefinitions: stored as a Convex Value, which needs an index signature an interface lacks.
type EmailSend = {
	clerkUserId: string;
	deliveryId: Id<"outreach_deliveries">;
	subject: string;
	template: EmailTemplate;
	text: string;
};

async function prepare(
	ctx: MutationCtx,
	delivery: Doc<"outreach_deliveries">,
	outreach: Doc<"outreach">
): Promise<EmailSend> {
	const template = TEMPLATES[outreach.intent];
	if (!template) {
		throw new ChannelError("permanent", { code: "no_template" });
	}
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", outreach.emotionalProfileId)
		)
		.first();
	const clerkUserId = user && clerkUserIdOf(user.tokenIdentifier);
	if (!clerkUserId) {
		throw new ChannelError("unreachable", { code: "no_clerk_user" });
	}
	return {
		clerkUserId,
		deliveryId: delivery._id,
		subject: outreach.content.title ?? DEFAULT_SUBJECT,
		template,
		text: outreach.content.body,
	};
}

function clerkError(status: number | undefined): ChannelError {
	if (
		status === undefined ||
		status === TOO_MANY_REQUESTS ||
		status >= SERVER_ERROR
	) {
		return new ChannelError("retry", {
			...(status !== undefined && { code: `clerk_${status}` }),
		});
	}
	return new ChannelError("permanent", { code: `clerk_${status}` });
}

export const emailAdapter: Omit<ActionAdapter<EmailSend>, "pool"> = {
	afterLost: async (ctx, receipt) => {
		if (receipt.providerMessageId) {
			await cancelQueuedEmail(ctx, receipt.providerMessageId);
		}
	},
	channel: "email",
	configured: emailConfigured,
	deliveryMode: "push",
	prepare,
	runtime: "action",
	send: async (ctx, prepared) => {
		const lookup = await primaryEmailOf(prepared.clerkUserId);
		if (lookup.kind === "missing") {
			throw new ChannelError("unreachable", { code: "no_address" });
		}
		if (lookup.kind === "failed") {
			throw clerkError(lookup.status);
		}
		if (!allowlisted(lookup.address)) {
			throw new ChannelError("permanent", { code: "not_allowlisted" });
		}
		const html = await ctx.runAction(
			internal.outreach.email.render.renderEmail,
			{ template: prepared.template }
		);
		let emailId: string | null;
		try {
			emailId = await ctx.runMutation(
				internal.outreach.email.handover.handOver,
				{
					deliveryId: prepared.deliveryId,
					email: {
						...emailSender(),
						html,
						subject: prepared.subject,
						text: prepared.text,
						to: emailTestMode() ? TEST_MODE_RECIPIENT : lookup.address,
					},
				}
			);
		} catch (error) {
			console.error(
				"[email] handover to Resend failed",
				error instanceof Error ? error.name : typeof error
			);
			// biome-ignore lint/style/useErrorCause: the cause may carry the email's fields, so only its name is logged.
			throw new ChannelError("retry", { code: "resend_handover" });
		}
		if (emailId === null) {
			throw new ChannelError("permanent", { code: "delivery_gone" });
		}
		return { providerMessageId: emailId };
	},
};
