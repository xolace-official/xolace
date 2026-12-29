import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { CHAT_REPORT_COPY_DAYS } from "../../lib/shared";
import { accountDeleted as isGone } from "../../outreach/router";
import { messageById } from "../core/delivery";
import { hideMessage } from "../core/removal";
import { hasActed, openTo, tellReporter, warn } from "./outcome";
import { autoRestrictionBy, ban, LENGTH_MS, restrict } from "./sanctions";
import type { ReportAction, restrictionLengthValidator } from "./validators";

/** What closing a report does (`docs/plan/chat-v1.md` §5.5). Nothing opens one again. */

export const KEPT_MS = CHAT_REPORT_COPY_DAYS * 24 * 60 * 60 * 1000;
/** Each may be most of a megabyte, and a transaction reads and writes 16. */
const BATCH = 6;

export interface Decision {
	action: ReportAction;
	/** With a warning, a restriction or a ban: takes the message down too. */
	alsoHide?: boolean;
	/** Of a restriction. */
	length?: Infer<typeof restrictionLengthValidator>;
}

/**
 * Closes an open report, and does all it was closed with, or none of it. Hiding takes its message
 * down for everyone, if anyone still has it: one that is gone already, or was with its chat, stays as
 * it is, and the report is upheld all the same. Only this report: another of the same message has its
 * own reason, and its own reporter to answer. Whether it may be closed like that is the caller's to
 * check (`admin/chatReports.ts`).
 */
export async function closeReport(
	ctx: MutationCtx,
	report: Doc<"moderation_reports">,
	{
		action,
		alsoHide,
		length,
		now,
		staffClerkUserId,
	}: Decision & { now: number; staffClerkUserId: string }
): Promise<{ restrictedUntil?: number }> {
	const { _id: reportId, itemId, subjectProfileId } = report;
	const item =
		(action === "hide" || alsoHide) && itemId
			? await messageById(ctx, itemId)
			: null;
	const hid = item ? await hideMessage(ctx, item, { now, reportId }) : false;
	const order = { now, reportId };
	let restrictedUntil: number | null = null;
	if (action === "ban") {
		await ban(ctx, subjectProfileId, { ...order, staffClerkUserId });
	} else if (action === "restrict" && length) {
		restrictedUntil = now + LENGTH_MS[length];
		await restrict(ctx, subjectProfileId, {
			...order,
			staffClerkUserId,
			until: restrictedUntil,
		});
	} else if (action !== "dismiss" && !(await isGone(ctx, subjectProfileId))) {
		restrictedUntil = await autoRestrictionBy(ctx, report, now);
		if (restrictedUntil !== null) {
			await restrict(ctx, subjectProfileId, {
				...order,
				until: restrictedUntil,
			});
		}
	}
	const warned =
		action === "warn" ? await openTo(ctx, report, subjectProfileId) : null;
	if (warned) {
		await warn(ctx, warned, now);
	}
	const told = await tellReporter(ctx, report, {
		acted:
			action === "ban" ||
			warned !== null ||
			restrictedUntil !== null ||
			(await hasActed(ctx, report)),
		endsChat: action === "ban",
		now,
	});
	await ctx.db.patch("moderation_reports", reportId, {
		action,
		...(hid && action !== "hide" && { alsoHid: true }),
		...(action === "restrict" && { length }),
		...(told && { reporterToldAt: now }),
		purgeAfter: now + KEPT_MS,
		resolvedAt: now,
		resolvedByClerkUserId: staffClerkUserId,
		status: action === "dismiss" ? "dismissed" : "actioned",
	});
	await letGo(ctx, reportId, now + KEPT_MS);
	return { restrictedUntil: restrictedUntil ?? undefined };
}

/** Says when a report's evidence goes. A few at a time: the check can add one for each edit. */
async function letGo(
	ctx: MutationCtx,
	reportId: Id<"moderation_reports">,
	purgeAfter: number
): Promise<void> {
	const snapshots = await ctx.db
		.query("moderation_snapshots")
		.withIndex("by_report_and_purgeAfter", (q) =>
			q.eq("reportId", reportId).eq("purgeAfter", undefined)
		)
		.take(BATCH);
	for (const { _id } of snapshots) {
		await ctx.db.patch("moderation_snapshots", _id, { purgeAfter });
	}
	if (snapshots.length === BATCH) {
		await ctx.scheduler.runAfter(
			0,
			internal.chat.moderation.closing.letGoOfRest,
			{ purgeAfter, reportId }
		);
	}
}

export const letGoOfRest = internalMutation({
	args: { purgeAfter: v.number(), reportId: v.id("moderation_reports") },
	handler: async (ctx, { purgeAfter, reportId }) => {
		await letGo(ctx, reportId, purgeAfter);
		return null;
	},
	returns: v.null(),
});
