import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { lock, unlock } from "../chat/core/lock";
import { bansOn, liftBan } from "../chat/moderation/banRecord";
import { isBanned } from "../chat/moderation/restrictions";
import { isInForce } from "../chat/moderation/sanctions";
import { chatModerationTables } from "../chat/moderation/tables";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { clientNow, queryNowArg } from "../lib/queryClock";
import { logAct, refuse, requireReport } from "./chatReportAccess";
import { lockableOf, personIn, personValidator } from "./chatReportViews";

/**
 * What staff stop a chat or a person with, apart from closing a report (`chatReports.decide`), and
 * how they take it back (`docs/plan/chat-v1.md` §5.5).
 */

/**
 * Stops messages in the chat a report was made in, or lets them go on. It closes no report, and a
 * closed one still does it: closing leaves a lock as it is.
 */
export const setLock = adminMutation({
	args: { locked: v.boolean(), reportId: v.string() },
	handler: async (ctx, { locked, reportId: text }) => {
		const report = await requireReport(ctx, text);
		const conversation = await lockableOf(ctx, report);
		if (!conversation) {
			throw refuse("nothing_to_lock", "There is no chat here to lock.");
		}
		const { _id: reportId } = report;
		const at = Date.now();
		const changed = locked
			? await lock(ctx, conversation._id, { at, reportId })
			: await unlock(ctx, conversation._id);
		if (changed) {
			await logAct(ctx, {
				action: locked ? "chat_locked" : "chat_unlocked",
				at,
				reportId,
			});
		}
		return null;
	},
	returns: v.null(),
});

const { fields } = chatModerationTables.moderation_restrictions.validator;
const restrictionValidator = v.object({
	_id: v.id("moderation_restrictions"),
	about: personValidator,
	by: fields.by,
	byClerkUserId: fields.byClerkUserId,
	createdAt: v.number(),
	/** On a restriction: lifting it won't let them send. */
	isBannedToo: v.boolean(),
	/** A ban whose record goes with it when it is lifted, and that is lifted on every account. */
	isOnRecord: v.boolean(),
	/** A ban that came with someone to a new account: lifting it lifts the one it came from. */
	isReturn: v.boolean(),
	kind: fields.kind,
	/** Absent for one from before restrictions said so. */
	reportId: fields.reportId,
	until: fields.until,
});

async function viewOf(
	ctx: QueryCtx,
	{
		_id,
		by,
		byClerkUserId,
		createdAt,
		kind,
		profileId,
		reportId,
		returnOf,
		until,
	}: Doc<"moderation_restrictions">
): Promise<Infer<typeof restrictionValidator>> {
	const report = reportId && (await ctx.db.get("moderation_reports", reportId));
	return {
		_id,
		about: report
			? await personIn(ctx, report, profileId)
			: { isDeleted: false },
		by,
		byClerkUserId,
		createdAt,
		isBannedToo: kind === "restrict" && (await isBanned(ctx, profileId)),
		isOnRecord:
			kind === "ban" &&
			(until !== undefined || (await bansOn(ctx, profileId)).length > 1),
		isReturn: returnOf !== undefined,
		kind,
		reportId,
		until,
	};
}

/**
 * Everyone Xolace stops now: the banned, then the restricted, the longest first. `now` is the
 * page's, the same for all it loads: a page is found again only by the range that it was read in.
 */
export const listRestrictions = adminQuery({
	args: { now: queryNowArg, paginationOpts: paginationOptsValidator },
	handler: async (ctx, { now, paginationOpts }) => {
		const result = await ctx.db
			.query("moderation_restrictions")
			.withIndex("by_liftedAt_and_endsAt", (q) =>
				q.eq("liftedAt", undefined).gt("endsAt", clientNow(now))
			)
			.order("desc")
			.paginate(paginationOpts);
		return {
			...result,
			page: await Promise.all(result.page.map((row) => viewOf(ctx, row))),
		};
	},
	returns: paginationResultValidator(restrictionValidator),
});

/**
 * Takes a restriction or a ban off someone. Neither is told, and one lifted is no strike. After a ban
 * they have chat back, on whichever account, and every chat that it ended stays ended. False for one
 * that was over already.
 */
export const lift = adminMutation({
	args: { restrictionId: v.id("moderation_restrictions") },
	handler: async (ctx, { restrictionId }) => {
		const restriction = await ctx.db.get(
			"moderation_restrictions",
			restrictionId
		);
		const at = Date.now();
		if (!(restriction && isInForce(restriction, at))) {
			return { changed: false };
		}
		if (restriction.kind === "ban") {
			for (const { reportId } of await liftBan(ctx, restriction, at)) {
				await logAct(ctx, { action: "chat_ban_lifted", at, reportId });
			}
			return { changed: true };
		}
		await ctx.db.patch("moderation_restrictions", restrictionId, {
			liftedAt: at,
		});
		await logAct(ctx, {
			action: "chat_restriction_lifted",
			at,
			reportId: restriction.reportId,
		});
		return { changed: true };
	},
	returns: v.object({ changed: v.boolean() }),
});
