import { v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc } from "../../_generated/dataModel";
import {
	internalAction,
	internalQuery,
	type MutationCtx,
} from "../../_generated/server";
import { rateLimiter } from "../../lib/rateLimits";
import {
	CHAT_CHECK_REASON_LABELS,
	CHAT_REPORT_DUE_HOURS,
	CHAT_REPORT_REASON_LABELS,
	type ChatReportReason,
} from "../../lib/shared";
import {
	formatTime,
	type StaffAlert,
	sendStaffAlert,
	staffInbox,
} from "../../outreach/email/staff";
import type { BlockReason } from "../validators";

/**
 * Emails staff about a report they look at within a day: a severe result of the check, or a report
 * of a Xolacer. Once a report, and no more than once an hour about the same person for each of the
 * two, so that nobody can flood the inbox: the rest wait in the queue. A worry about someone's
 * safety has an email of its own (`escalation/alert.ts`), so none from here.
 */

type Report = Doc<"moderation_reports">;

export async function scheduleReportAlert(
	ctx: MutationCtx,
	{
		_id: reportId,
		priority,
		reason,
		subjectProfileId,
	}: Pick<Report, "_id" | "priority" | "reason" | "subjectProfileId">
): Promise<void> {
	if (
		!process.env.ESCALATION_ALERT_TO ||
		priority === "normal" ||
		reason === "safety_concern"
	) {
		return;
	}
	const { ok } = await rateLimiter.limit(ctx, "chatReportAlert", {
		key: `${priority}:${subjectProfileId}`,
	});
	if (ok) {
		await ctx.db.patch("moderation_reports", reportId, {
			alertedAt: Date.now(),
		});
		await ctx.scheduler.runAfter(0, internal.chat.moderation.alert.send, {
			reportId,
		});
	}
}

/** What staff read for a reason, which a person and the check may share the name of. */
export const reasonLabel = ({
	reason,
	source,
}: Pick<Report, "reason" | "source">) =>
	source === "classifier"
		? CHAT_CHECK_REASON_LABELS[reason as BlockReason]
		: CHAT_REPORT_REASON_LABELS[reason as ChatReportReason];

const factsValidator = v.object({
	createdAt: v.number(),
	isSevere: v.boolean(),
	reason: v.string(),
	source: v.union(v.literal("member"), v.literal("classifier")),
});

/** Null once it is closed: there is nothing left to look at. */
export const facts = internalQuery({
	args: { reportId: v.id("moderation_reports") },
	handler: async (ctx, { reportId }) => {
		const report = await ctx.db.get("moderation_reports", reportId);
		return report?.status === "open"
			? {
					createdAt: report.createdAt,
					isSevere: report.priority === "severe",
					reason: reasonLabel(report),
					source: report.source,
				}
			: null;
	},
	returns: v.union(v.null(), factsValidator),
});

export const send = internalAction({
	args: { reportId: v.id("moderation_reports") },
	handler: async (ctx, { reportId }) => {
		const report =
			staffInbox() &&
			(await ctx.runQuery(internal.chat.moderation.alert.facts, { reportId }));
		if (report) {
			await sendStaffAlert(ctx, {
				...wordsOf(report),
				idempotencyKey: `chat_report:${reportId}`,
				path: `/chat-reports/${reportId}`,
				screen: "Chat reports",
			});
		}
		return null;
	},
	returns: v.null(),
});

/** Never who, or what was said. */
function wordsOf({
	createdAt,
	isSevere,
	reason,
	source,
}: typeof factsValidator.type): Pick<StaffAlert, "lead" | "rows" | "subject"> {
	const hours = CHAT_REPORT_DUE_HOURS[isSevere ? "severe" : "xolacer"];
	const last: StaffAlert["rows"] = [
		["Reported", formatTime(createdAt)],
		["Look within", `${hours} hours`],
	];
	return isSevere
		? {
				lead: [
					"The safety check removed a message and made a ",
					"severe report",
				],
				rows: [["Reason", reason], ...last],
				subject: `Chat report: severe, ${reason.toLowerCase()}`,
			}
		: {
				lead: ["There is a new ", "report about a Xolacer"],
				rows: [
					["Reason", reason],
					[
						"Reported by",
						source === "member" ? "Someone in the chat" : "The safety check",
					],
					...last,
				],
				subject: `Chat report: about a Xolacer, ${reason.toLowerCase()}`,
			};
}
