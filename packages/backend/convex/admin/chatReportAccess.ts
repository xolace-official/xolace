import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

/** What staff's functions on chat reports share: finding one, refusing, and the log. */

export const refuse = (code: string, message: string) =>
	new ConvexError({ code, message });

/** By a report's id as the page's address has it, which anyone may mistype. */
export async function reportIn(
	ctx: QueryCtx,
	text: string
): Promise<Doc<"moderation_reports"> | null> {
	const reportId = ctx.db.normalizeId("moderation_reports", text);
	return reportId && (await ctx.db.get("moderation_reports", reportId));
}

export async function requireReport(ctx: QueryCtx, text: string) {
	const report = await reportIn(ctx, text);
	if (!report) {
		throw refuse("report_not_found", "There is no such report.");
	}
	return report;
}

/** Never a word of what was said or written. */
export const logAct = (
	ctx: MutationCtx & { identity: { subject: string } },
	act: Pick<Doc<"admin_audit_log">, "action" | "at" | "openId"> & {
		reportId?: Id<"moderation_reports">;
	}
) =>
	ctx.db.insert("admin_audit_log", {
		...act,
		adminClerkUserId: ctx.identity.subject,
	});
