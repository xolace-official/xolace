import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import type { Checked } from "../core/checked";
import { membersOf } from "../core/conversations";
import { hideMessage } from "../core/removal";
import type { BlockReason } from "../validators";
import { scheduleReportAlert } from "./alert";
import { openReport } from "./reports";
import { freeze } from "./snapshots";

/** What the check hears of words that everyone has by then (`docs/plan/chat-v1.md` §3.4). */

type Report = Doc<"moderation_reports">;

/** The check's own reports of this message for this cause. A handful: one is open at a time. */
const heardOf = (
	ctx: MutationCtx,
	itemId: Id<"chat_items">,
	cause: BlockReason
): Promise<Report[]> =>
	ctx.db
		.query("moderation_reports")
		.withIndex("by_item_source_and_reason", (q) =>
			q.eq("itemId", itemId).eq("source", "classifier").eq("reason", cause)
		)
		.collect();

/** Whether a report shows these words, or did: the message's own, or an edit's. */
const shows = async (
	ctx: MutationCtx,
	{ _id, heardIn = [] }: Report,
	{ editId }: Checked["key"]
): Promise<boolean> =>
	heardIn.includes(editId ?? null) ||
	(await ctx.db
		.query("moderation_snapshots")
		.withIndex("by_report_and_edit", (q) =>
			q.eq("reportId", _id).eq("editId", editId)
		)
		.first()) !== null;

/** The report that says this, with these words in it. Null when staff have already closed one. */
async function reportOf(
	ctx: MutationCtx,
	checked: Checked,
	{
		cause,
		now,
		priority,
	}: { cause: BlockReason; now: number; priority: Report["priority"] }
): Promise<Report["_id"] | null> {
	const { item, key } = checked;
	const subjectProfileId = item.authorProfileId;
	if (!subjectProfileId) {
		return null;
	}
	const { editId } = key;
	const heard = await heardOf(ctx, item._id, cause);
	const open = heard.find(({ status }) => status === "open");
	if (open) {
		if (priority === "severe" && open.priority !== "severe") {
			await ctx.db.patch("moderation_reports", open._id, { priority });
			// One of a Xolacer may have had its email as it was made.
			if (open.alertedAt === undefined) {
				await scheduleReportAlert(ctx, { ...open, priority });
			}
		}
		if (!(await shows(ctx, open, key))) {
			await freeze(ctx, { anchor: item, editId, now, report: open });
		}
		return open._id;
	}
	for (const closed of heard) {
		if (await shows(ctx, closed, key)) {
			return null;
		}
	}
	return await openReport(
		ctx,
		{
			conversationId: item.conversationId,
			itemId: item._id,
			priority,
			reason: cause,
			source: "classifier",
			subjectProfileId,
		},
		{ anchor: item, editId, now },
		now
	);
}

/**
 * Harm to others takes the message down, whichever of its words it was in: going back to what an
 * edit replaced would leave its author a place to threaten from. Contact details, and what the check
 * only suspects, are for staff to look at. The evidence is kept before anything goes.
 */
export async function actOnLate(
	ctx: MutationCtx,
	checked: Checked,
	{ doubt, reason }: { doubt?: BlockReason; reason?: BlockReason }
): Promise<void> {
	const harm = reason === "contact_details" ? undefined : reason;
	const cause = harm ?? doubt ?? reason;
	const { item } = checked;
	if (!cause) {
		return;
	}
	const now = Date.now();
	const author = (await membersOf(ctx, item.conversationId)).find(
		({ profileId }) => profileId === item.authorProfileId
	);
	const usual = author?.role === "xolacer" ? "xolacer" : "normal";
	const reportId = await reportOf(ctx, checked, {
		cause,
		now,
		priority: harm ? "severe" : usual,
	});
	if (harm && reportId) {
		await hideMessage(ctx, item, { now, reportId });
	}
}
