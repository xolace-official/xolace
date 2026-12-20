import { type EmailId, Resend, type Status } from "@convex-dev/resend";
import { components, internal } from "../../_generated/api";
import type { MutationCtx } from "../../_generated/server";
import { emailTestMode } from "./config";

/**
 * The component batches the email to Resend and retries Resend's own 429s
 * and 5xx; open and click tracking are switched off on the sending domain,
 * as Resend has no per-email switch.
 */

export interface OutgoingEmail {
	from: string;
	html: string;
	idempotencyKey: string;
	replyTo: string[];
	subject: string;
	text: string;
	to: string;
}

/** Every client names the event callback: the component keeps the one from the latest send. */
export function resendClient(): Resend {
	return new Resend(components.resend, {
		onEmailEvent: internal.outreach.email.events.onEmailEvent,
		testMode: emailTestMode(),
	});
}

export async function queueEmail(
	ctx: MutationCtx,
	email: OutgoingEmail
): Promise<string> {
	return await resendClient().sendEmail(ctx, email);
}

const UNSENT: ReadonlySet<Status> = new Set<Status>(["waiting", "queued"]);

export async function cancelQueuedEmail(
	ctx: MutationCtx,
	emailId: string
): Promise<void> {
	const client = resendClient();
	const id = emailId as EmailId;
	const email = await client.status(ctx, id);
	if (email && UNSENT.has(email.status)) {
		await client.cancelEmail(ctx, id);
	}
}
