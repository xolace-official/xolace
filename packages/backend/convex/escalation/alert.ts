/**
 * The escalation alert (#992): one short email to the staff inbox each time
 * the safeguard writes a new escalation event, from any source, so a person
 * knows to look at admin's Escalations page. It holds where the event was
 * raised, the trigger type, the confidence, what the app did, the time, and
 * a link to the event in admin. Never the person's words, the evidence
 * line, their profile id, name or address.
 *
 * - Only a new event alerts: one `raiseEscalation` dedupes into an existing
 *   event (same session, same card, same source within a day) sends nothing.
 * - `ESCALATION_ALERT_TO` names the inbox; unset (dev, preview, e2e), nothing
 *   is scheduled. Nor is anything sent without `RESEND_API_KEY`.
 * - The link is built from `ADMIN_APP_URL`; unset, the email says where to
 *   look instead.
 * - `EMAIL_TEST_MODE` and `EMAIL_ALLOWLIST` apply as they do to the feedback
 *   alert (`productFeedback/alert.ts`), which this mirrors.
 * - Scheduled from the mutation that wrote the event, so it runs after the
 *   event is committed and a failed send never fails the crisis response.
 *
 * It tells staff; it doesn't reach the person. The crisis resources the app
 * showed them are the response. Who it was stays out of the email: the
 * event's page in admin shows it, behind the admin role.
 */
import { v } from "convex/values";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import {
	internalAction,
	internalQuery,
	type MutationCtx,
} from "../_generated/server";
import {
	ESCALATION_ACTION_LABELS,
	ESCALATION_SOURCE_LABELS,
	ESCALATION_TRIGGER_LABELS,
} from "../lib/shared";
import {
	actionTakenValidator,
	escalationSourceValidator,
	triggerTypeValidator,
} from "../lib/validators";
import {
	allowlisted,
	emailConfigured,
	emailSender,
	emailTestMode,
	TEST_MODE_RECIPIENT,
} from "../outreach/email/config";
import { resendClient } from "../outreach/email/resend";

const TRAILING_SLASHES = /\/+$/;

/** Call from the mutation that wrote a new event, after the insert. */
export async function scheduleEscalationAlert(
	ctx: MutationCtx,
	eventId: Id<"escalation_events">
): Promise<void> {
	// No inbox (dev, preview, e2e): don't schedule a job that would send nothing.
	if (!process.env.ESCALATION_ALERT_TO) {
		return;
	}
	await ctx.scheduler.runAfter(0, internal.escalation.alert.send, { eventId });
}

const factsValidator = v.object({
	actionTaken: actionTakenValidator,
	createdAt: v.number(),
	source: escalationSourceValidator,
	triggerConfidence: v.number(),
	triggerType: triggerTypeValidator,
});

type Facts = typeof factsValidator.type;

/**
 * What the alert may say about an event: no evidence, no profile, no
 * session. The returns validator is the allow-list.
 */
export const facts = internalQuery({
	args: { eventId: v.id("escalation_events") },
	handler: async (ctx, { eventId }) => {
		const row = await ctx.db.get("escalation_events", eventId);
		if (!row) {
			return null;
		}
		return {
			actionTaken: row.actionTaken,
			createdAt: row.createdAt,
			source: row.source ?? "session",
			triggerConfidence: row.triggerConfidence,
			triggerType: row.triggerType,
		};
	},
	returns: v.union(v.null(), factsValidator),
});

/** Emails the inbox about one event, when the deployment names an inbox. */
export const send = internalAction({
	args: { eventId: v.id("escalation_events") },
	handler: async (ctx, { eventId }) => {
		const inbox = process.env.ESCALATION_ALERT_TO?.trim();
		if (!(inbox && emailConfigured() && allowlisted(inbox))) {
			return null;
		}
		const event = await ctx.runQuery(internal.escalation.alert.facts, {
			eventId,
		});
		if (!event) {
			return null;
		}
		await resendClient().sendEmail(ctx, {
			...emailSender(),
			...renderAlert(eventId, event),
			idempotencyKey: `escalation_event:${eventId}`,
			to: emailTestMode() ? TEST_MODE_RECIPIENT : inbox,
		});
		return null;
	},
	returns: v.null(),
});

/** "2026-12-10 12:30 UTC": the inbox reads one zone. */
const formatTime = (ms: number) =>
	`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

/** The event's page in admin, or null when `ADMIN_APP_URL` is unset. */
function adminLink(eventId: Id<"escalation_events">): string | null {
	const base = process.env.ADMIN_APP_URL?.trim().replace(TRAILING_SLASHES, "");
	return base ? `${base}/escalations/${eventId}` : null;
}

const escapeHtml = (value: string) =>
	value
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;");

function renderAlert(
	eventId: Id<"escalation_events">,
	event: Facts
): { html: string; subject: string; text: string } {
	const source = ESCALATION_SOURCE_LABELS[event.source];
	const trigger = ESCALATION_TRIGGER_LABELS[event.triggerType];
	const rows: [string, string][] = [
		["From", source],
		["Trigger", trigger],
		["Confidence", event.triggerConfidence.toFixed(2)],
		["App did", ESCALATION_ACTION_LABELS[event.actionTaken]],
		["Raised", formatTime(event.createdAt)],
	];
	const link = adminLink(eventId);
	const open = link
		? `Review it in admin: ${link}`
		: "Review it in admin, under Escalations.";
	const text = [
		"The safeguard raised an escalation event.",
		"",
		...rows.map(([name, value]) => `${name}: ${value}`),
		"",
		open,
	].join("\n");
	const table = rows
		.map(
			([name, value]) =>
				`<tr><td style="padding:2px 12px 2px 0;color:#666">${name}</td><td>${escapeHtml(value)}</td></tr>`
		)
		.join("");
	const action = link
		? `<p><a href="${escapeHtml(link)}">Review it in admin</a><br>${escapeHtml(link)}</p>`
		: "<p>Review it in admin, under Escalations.</p>";
	const html = `<p>The safeguard raised an <strong>escalation event</strong>.</p><table>${table}</table>${action}`;
	return {
		html,
		subject: `Escalation: ${source}, ${trigger.toLowerCase()}`,
		text,
	};
}
