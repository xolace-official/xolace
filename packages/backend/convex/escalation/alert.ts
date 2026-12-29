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
	escalationTriggerValidator,
} from "../lib/validators";
import {
	formatTime,
	type StaffAlert,
	sendStaffAlert,
	staffInbox,
} from "../outreach/email/staff";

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
	triggerType: escalationTriggerValidator,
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
		if (!staffInbox()) {
			return null;
		}
		const event = await ctx.runQuery(internal.escalation.alert.facts, {
			eventId,
		});
		if (!event) {
			return null;
		}
		await sendStaffAlert(ctx, {
			...renderAlert(eventId, event),
			idempotencyKey: `escalation_event:${eventId}`,
		});
		return null;
	},
	returns: v.null(),
});

type Row = StaffAlert["rows"][number];

const NOT_SHOWN: Row = [
	"To do",
	"This person was not shown the help card. Please follow up with them.",
];

function renderAlert(
	eventId: Id<"escalation_events">,
	event: Facts
): Omit<StaffAlert, "idempotencyKey"> {
	const source = ESCALATION_SOURCE_LABELS[event.source];
	const trigger = ESCALATION_TRIGGER_LABELS[event.triggerType];
	return {
		lead: ["The safeguard raised an ", "escalation event"],
		path: `/escalations/${eventId}`,
		rows: [
			...(event.actionTaken === "help_card_not_shown" ? [NOT_SHOWN] : []),
			["From", source],
			["Trigger", trigger],
			// Nothing measured a person's word.
			...(event.triggerType === "reported_concern"
				? []
				: [["Confidence", event.triggerConfidence.toFixed(2)] satisfies Row]),
			["App did", ESCALATION_ACTION_LABELS[event.actionTaken]],
			["Raised", formatTime(event.createdAt)],
		],
		screen: "Escalations",
		subject: `Escalation: ${source}, ${trigger.toLowerCase()}`,
	};
}
