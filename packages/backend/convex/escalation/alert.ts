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

export async function scheduleEscalationAlert(
	ctx: MutationCtx,
	eventId: Id<"escalation_events">
): Promise<void> {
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

const formatTime = (ms: number) =>
	`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC`;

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
