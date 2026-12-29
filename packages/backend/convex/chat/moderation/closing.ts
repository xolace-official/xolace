import { type Infer, v } from "convex/values";
import { internal } from "../../_generated/api";
import type { Doc, Id } from "../../_generated/dataModel";
import { internalMutation, type MutationCtx } from "../../_generated/server";
import { CHAT_REPORT_COPY_DAYS } from "../../lib/shared";
import { messageById } from "../core/delivery";
import { hideMessage } from "../core/removal";
import type { reportActionValidator } from "./validators";

/** What closing a report does (`docs/plan/chat-v1.md` §5.5). Nothing opens one again. */

const KEPT_MS = CHAT_REPORT_COPY_DAYS * 24 * 60 * 60 * 1000;
/** Each may be most of a megabyte, and a transaction reads and writes 16. */
const BATCH = 6;

/**
 * Closes an open report. Hiding takes its message down for everyone, if anyone still has it: one that
 * is gone already, or was with its chat, stays as it is, and the report is upheld all the same. Only
 * this report: another of the same message has its own reason, and its own reporter to answer.
 */
export async function closeReport(
	ctx: MutationCtx,
	{ _id: reportId, itemId }: Doc<"moderation_reports">,
	{
		action,
		now,
		staffClerkUserId,
	}: {
		action: Infer<typeof reportActionValidator>;
		now: number;
		staffClerkUserId: string;
	}
): Promise<void> {
	const item =
		action === "hide" && itemId ? await messageById(ctx, itemId) : null;
	if (item) {
		await hideMessage(ctx, item, { now, reportId });
	}
	await ctx.db.patch("moderation_reports", reportId, {
		action,
		resolvedAt: now,
		resolvedByClerkUserId: staffClerkUserId,
		status: action === "hide" ? "actioned" : "dismissed",
	});
	await letGo(ctx, reportId, now + KEPT_MS);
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
