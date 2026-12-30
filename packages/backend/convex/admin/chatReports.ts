import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { requireShortKey } from "../chat/limits";
import {
	closeReport,
	type Decision,
	KEPT_MS,
} from "../chat/moderation/closing";
import { LENGTH_MS } from "../chat/moderation/sanctions";
import { chatModerationTables } from "../chat/moderation/tables";
import {
	type ReportAction,
	reportActionValidator,
	restrictionLengthValidator,
} from "../chat/moderation/validators";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { queryNowArg } from "../lib/queryClock";
import {
	CHAT_REPORT_NOTE_MAX_CHARS,
	ERROR_CODES,
	hasVisibleText,
} from "../lib/shared";
import { specialtyLabel } from "../lib/specialties";
import { unpause } from "../xolacers/pause";
import { logAct, refuse, reportIn, requireReport } from "./chatReportAccess";
import {
	actsOf,
	detailOf,
	detailValidator,
	rowOf,
	rowValidator,
} from "./chatReportViews";

/** Staff's side of chat reports, whether or not the chat is on (`docs/plan/chat-v1.md` §5.5). */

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

/**
 * All there is to a report but its evidence. Null for an address that is none. By the server's
 * clock: `now` only runs it again, as what can be done changes with time alone.
 */
export const get = adminQuery({
	args: { now: queryNowArg, reportId: v.string() },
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
		const {
			_id: reportId,
			otherText,
			resolvedAt = Number.POSITIVE_INFINITY,
		} = await requireReport(ctx, text);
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
		// All of it at once, even if the sweep hasn't come by.
		const isDue = resolvedAt + KEPT_MS <= now;
		const newest = isDue
			? []
			: await ctx.db
					.query("moderation_snapshots")
					.withIndex("by_report_and_purgeAfter", (q) =>
						q.eq("reportId", reportId)
					)
					.order("desc")
					.take(MOST_COPIES + 1);
		return {
			copies: newest
				.slice(0, MOST_COPIES)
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
			otherText: isDue ? undefined : otherText,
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
		const report = await requireReport(ctx, id);
		const { _id: reportId, purgeAfter, resolvedAt } = report;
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
		if (resolvedAt !== undefined && purgeAfter === undefined) {
			// Its year is over, with the notes there were.
			await ctx.db.patch("moderation_reports", reportId, {
				purgeAfter: at + KEPT_MS,
			});
		}
		await logAct(ctx, { action: "chat_report_noted", at, reportId });
		return null;
	},
	returns: v.null(),
});

const LOGGED = {
	ban: "chat_report_ban",
	dismiss: "chat_report_dismiss",
	hide: "chat_report_hide",
	restrict: "chat_report_restrict",
	uphold: "chat_report_uphold",
	warn: "chat_report_warn",
} as const satisfies Record<ReportAction, Doc<"admin_audit_log">["action"]>;

/**
 * Refuses what the page doesn't offer (`actsOf`), which a second member of staff can have changed,
 * and what would restrict them as well, or no longer would, when the page said otherwise.
 */
async function requireOffered(
	ctx: QueryCtx,
	report: Doc<"moderation_reports">,
	{
		action,
		alsoHide,
		length,
		now,
		restrictsToo,
	}: Decision & { now: number; restrictsToo?: boolean }
) {
	if (action === "hide" && !report.itemId) {
		throw refuse("nothing_to_hide", "This report is of no message.");
	}
	if (
		restrictsToo !== undefined &&
		restrictsToo !== (await actsOf(ctx, report)).restrictsToo &&
		(action === "hide" || action === "uphold" || action === "warn")
	) {
		throw refuse(
			"changed",
			"This report changed while you had it open. Look again, then decide."
		);
	}
	if (!(action === "warn" || action === "restrict" || action === "ban")) {
		if (alsoHide) {
			throw refuse("not_offered", "The message can't be hidden with this.");
		}
		return;
	}
	const {
		canBanAnew,
		person,
		restrictedUntil = 0,
		warning,
	} = await actsOf(ctx, report);
	if (person !== "here" && !(action === "ban" && canBanAnew)) {
		throw refuse("not_offered", "Nothing can be done about this person here.");
	}
	if (action === "warn" && warning !== "can") {
		throw refuse("not_offered", "A warning wouldn't reach them.");
	}
	if (action === "restrict") {
		if (!length) {
			throw refuse("not_offered", "A restriction needs a length.");
		}
		if (now + LENGTH_MS[length] <= restrictedUntil) {
			throw refuse("too_short", "They are restricted for longer than that.");
		}
	}
}

/**
 * Closes a report, once, with one decision and all that goes with it. Whoever comes second changes
 * nothing, and is told how it was closed. The escalation of a safety worry is for its own page.
 */
export const decide = adminMutation({
	args: {
		action: reportActionValidator,
		/** With `warn`, `restrict` or `ban`: takes the message down for both too. */
		alsoHide: v.optional(v.boolean()),
		/** With `restrict`, which needs it. */
		length: v.optional(restrictionLengthValidator),
		reportId: v.string(),
		/** Whether the page said that this restricts them too (`acts.restrictsToo`). */
		restrictsToo: v.optional(v.boolean()),
	},
	handler: async (ctx, { reportId, restrictsToo, ...decision }) => {
		const report = await requireReport(ctx, reportId);
		if (report.action && report.resolvedAt !== undefined) {
			return { action: report.action, at: report.resolvedAt, changed: false };
		}
		const now = Date.now();
		await requireOffered(ctx, report, { ...decision, now, restrictsToo });
		const { action } = decision;
		const done = await closeReport(ctx, report, {
			...decision,
			now,
			staffClerkUserId: ctx.identity.subject,
		});
		await logAct(ctx, {
			action: LOGGED[action],
			at: now,
			reportId: report._id,
		});
		return { action, at: now, changed: true, ...done };
	},
	returns: v.object({
		action: reportActionValidator,
		at: v.number(),
		changed: v.boolean(),
		/** They can't send until then: by this decision, or as the second report upheld. */
		restrictedUntil: v.optional(v.number()),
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
