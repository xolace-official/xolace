import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { requireShortKey } from "../chat/limits";
import { closeReport } from "../chat/moderation/closing";
import { chatModerationTables } from "../chat/moderation/tables";
import { reportActionValidator } from "../chat/moderation/validators";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import {
	CHAT_REPORT_NOTE_MAX_CHARS,
	ERROR_CODES,
	hasVisibleText,
} from "../lib/shared";
import { specialtyLabel } from "../lib/specialties";
import { unpause } from "../xolacers/pause";
import {
	detailOf,
	detailValidator,
	rowOf,
	rowValidator,
} from "./chatReportViews";

/** Staff's side of chat reports, whether or not the chat is on (`docs/plan/chat-v1.md` §5.5). */

const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

/** By a report's id as the page's address has it, which anyone may mistype. */
async function reportIn(
	ctx: QueryCtx,
	text: string
): Promise<Doc<"moderation_reports"> | null> {
	const reportId = ctx.db.normalizeId("moderation_reports", text);
	return reportId && (await ctx.db.get("moderation_reports", reportId));
}

async function requireReport(ctx: QueryCtx, text: string) {
	const report = await reportIn(ctx, text);
	if (!report) {
		throw refuse("report_not_found", "There is no such report.");
	}
	return report;
}

/** Never a word of what was said or written. */
const logAct = (
	ctx: MutationCtx & { identity: { subject: string } },
	act: Pick<Doc<"admin_audit_log">, "action" | "at" | "openId"> & {
		reportId: Id<"moderation_reports">;
	}
) =>
	ctx.db.insert("admin_audit_log", {
		...act,
		adminClerkUserId: ctx.identity.subject,
	});

/**
 * The open ones of one priority, the longest waiting first: the page shows the three in turn, so
 * that paging through one never mixes them. Or the closed ones, the last closed first.
 */
export const listQueue = adminQuery({
	args: {
		paginationOpts: paginationOptsValidator,
		show: v.union(
			v.literal("severe"),
			v.literal("xolacer"),
			v.literal("normal"),
			v.literal("closed")
		),
	},
	handler: async (ctx, { paginationOpts, show }) => {
		const reports = ctx.db.query("moderation_reports");
		const result = await (show === "closed"
			? reports
					.withIndex("by_resolvedAt", (q) => q.gt("resolvedAt", undefined))
					.order("desc")
			: reports.withIndex("by_status_priority_and_createdAt", (q) =>
					q.eq("status", "open").eq("priority", show)
				)
		).paginate(paginationOpts);
		return {
			...result,
			page: await Promise.all(result.page.map((report) => rowOf(ctx, report))),
		};
	},
	returns: paginationResultValidator(rowValidator),
});

/** All there is to a report but its evidence. Null for an address that is none. */
export const get = adminQuery({
	args: { reportId: v.string() },
	handler: async (ctx, { reportId }) => {
		const report = await reportIn(ctx, reportId);
		return report && (await detailOf(ctx, report));
	},
	returns: v.union(v.null(), detailValidator),
});

/** The newest of a report's snapshots. Each may be most of a megabyte. */
const MOST_COPIES = 8;
/** As long as an answer that was lost may take to be asked for again. */
const SAME_OPEN_MS = 10 * 60 * 1000;

const { frozenAt, items } =
	chatModerationTables.moderation_snapshots.validator.fields;
/** A Xolacer's page as it was, its specialties in the words that the page has for them. */
const page = v.optional(
	v.object({
		bio: v.string(),
		name: v.string(),
		photoUrl: v.optional(v.string()),
		specialties: v.array(v.string()),
	})
);

/**
 * A report's evidence, and what the reporter wrote: the only way to either. A mutation, so that
 * whoever gets the words has left a row that says so. `openId` is the page's own for one visit:
 * asked again under it, as by an effect that runs twice, it is the same one row.
 */
export const openReport = adminMutation({
	args: { openId: v.string(), reportId: v.string() },
	handler: async (ctx, { openId, reportId: text }) => {
		requireShortKey(openId);
		const { _id: reportId, otherText } = await requireReport(ctx, text);
		const now = Date.now();
		const opened = await ctx.db
			.query("admin_audit_log")
			.withIndex("by_report_and_openId", (q) =>
				q.eq("reportId", reportId).eq("openId", openId)
			)
			.order("desc")
			.first();
		const isSame =
			opened?.adminClerkUserId === ctx.identity.subject &&
			now - opened.at < SAME_OPEN_MS;
		if (!isSame) {
			await logAct(ctx, {
				action: "chat_evidence_viewed",
				at: now,
				openId,
				reportId,
			});
		}
		const newest = await ctx.db
			.query("moderation_snapshots")
			.withIndex("by_report_and_purgeAfter", (q) => q.eq("reportId", reportId))
			.order("desc")
			.take(MOST_COPIES + 1);
		return {
			copies: newest
				.slice(0, MOST_COPIES)
				// It may be due to go before the sweep comes by.
				.filter(({ purgeAfter = Number.POSITIVE_INFINITY }) => purgeAfter > now)
				.reverse()
				.map((copy) => ({
					frozenAt: copy.frozenAt,
					items: copy.items,
					page: copy.page && {
						...copy.page,
						specialties: copy.page.specialties.map(specialtyLabel),
					},
				})),
			hasOlder: newest.length > MOST_COPIES,
			otherText,
		};
	},
	returns: v.object({
		/** The oldest first. None when none was kept, or once they are deleted. */
		copies: v.array(v.object({ frozenAt, items, page })),
		hasOlder: v.boolean(),
		otherText: v.optional(v.string()),
	}),
});

/** On an open report or a closed one. Nobody can change one after. */
export const addNote = adminMutation({
	args: { reportId: v.string(), text: v.string() },
	handler: async (ctx, { reportId: id, text }) => {
		const { _id: reportId } = await requireReport(ctx, id);
		if (!hasVisibleText(text)) {
			throw refuse(ERROR_CODES.chatEmpty, "There's nothing in this note.");
		}
		if (text.length > CHAT_REPORT_NOTE_MAX_CHARS) {
			throw refuse(ERROR_CODES.chatTooLong, "This note is too long.");
		}
		const at = Date.now();
		await ctx.db.insert("moderation_notes", {
			at,
			reportId,
			staffClerkUserId: ctx.identity.subject,
			text: text.trim(),
		});
		await logAct(ctx, { action: "chat_report_noted", at, reportId });
		return null;
	},
	returns: v.null(),
});

/**
 * Closes a report, once. Whoever comes second changes nothing, and is told how it was closed. The
 * reporter hears nothing yet, and the escalation of a safety worry is for its own page.
 */
export const decide = adminMutation({
	args: { action: reportActionValidator, reportId: v.string() },
	handler: async (ctx, { action, reportId }) => {
		const report = await requireReport(ctx, reportId);
		if (report.action && report.resolvedAt !== undefined) {
			return { action: report.action, at: report.resolvedAt, changed: false };
		}
		if (action === "hide" && !report.itemId) {
			throw refuse("nothing_to_hide", "This report is of no message.");
		}
		const at = Date.now();
		await closeReport(ctx, report, {
			action,
			now: at,
			staffClerkUserId: ctx.identity.subject,
		});
		await logAct(ctx, {
			action: action === "hide" ? "chat_report_hide" : "chat_report_dismiss",
			at,
			reportId: report._id,
		});
		return { action, at, changed: true };
	},
	returns: v.object({
		action: reportActionValidator,
		at: v.number(),
		changed: v.boolean(),
	}),
});

/** Puts the Xolacer a report is about back where people find them. No report is closed by it. */
export const liftPause = adminMutation({
	args: { reportId: v.string() },
	handler: async (ctx, { reportId }) => {
		const { _id, subjectProfileId } = await requireReport(ctx, reportId);
		const at = Date.now();
		if (await unpause(ctx, subjectProfileId, at)) {
			await logAct(ctx, { action: "chat_pause_lifted", at, reportId: _id });
		}
		return null;
	},
	returns: v.null(),
});
