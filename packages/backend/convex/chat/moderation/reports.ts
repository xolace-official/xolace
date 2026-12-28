import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { raiseReported } from "../../escalation/events";
import { freeze } from "./snapshots";

type Report = Doc<"moderation_reports">;
type ProfileId = Id<"emotional_profiles">;
type NewReport = Omit<Report, "_creationTime" | "_id" | "createdAt" | "status">;

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;

/** The report this phone already sent, if this is the same one again. */
export const reportSentAs = (
	ctx: MutationCtx,
	reporterProfileId: ProfileId,
	clientId: string
): Promise<Report | null> =>
	ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_and_clientId", (q) =>
			q.eq("reporterProfileId", reporterProfileId).eq("clientId", clientId)
		)
		.first();

/** Whether they already say just this, of the same message or person, in a report still open. */
export async function isSaidAlready(
	ctx: MutationCtx,
	{
		conversationId,
		itemId,
		latestItemId,
		otherText,
		reason,
		reporterProfileId,
		subjectProfileId,
	}: Omit<NewReport, "priority" | "source">
): Promise<boolean> {
	for await (const report of ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_and_clientId", (q) =>
			q.eq("reporterProfileId", reporterProfileId)
		)) {
		if (
			report.status === "open" &&
			report.subjectProfileId === subjectProfileId &&
			report.conversationId === conversationId &&
			report.itemId === itemId &&
			report.latestItemId === latestItemId &&
			report.reason === reason &&
			report.otherText === otherText
		) {
			return true;
		}
	}
	return false;
}

/** Opens a report, with what staff may see of the chat around `anchor`. */
export async function openReport(
	ctx: MutationCtx,
	report: NewReport,
	{
		anchor,
		editId,
		now,
		page,
	}: {
		anchor?: Doc<"chat_items"> | null;
		editId?: Id<"chat_edits">;
		now: number;
		page?: Doc<"moderation_snapshots">["page"];
	}
): Promise<Report["_id"]> {
	const _id = await ctx.db.insert("moderation_reports", {
		...report,
		createdAt: now,
		status: "open",
	});
	await freeze(ctx, {
		anchor,
		editId,
		now,
		page,
		report: { ...report, _id },
	});
	return _id;
}

/**
 * Tells staff that someone in the chat is worried about the other: once a day for each person in
 * each chat, whoever says it. Before there is a chat, once a day for each who says it. Call it after the report is opened.
 */
export async function tellOfConcern(
	ctx: MutationCtx,
	reportId: Report["_id"],
	{
		conversationId,
		reporterProfileId,
		subjectProfileId,
	}: Pick<Report, "conversationId" | "reporterProfileId" | "subjectProfileId">,
	now: number
): Promise<void> {
	for await (const report of ctx.db
		.query("moderation_reports")
		.withIndex("by_subject_and_createdAt", (q) =>
			q.eq("subjectProfileId", subjectProfileId).gt("createdAt", now - DAY_MS)
		)) {
		if (
			report._id !== reportId &&
			report.conversationId === conversationId &&
			(conversationId || report.reporterProfileId === reporterProfileId) &&
			report.reason === "safety_concern"
		) {
			return;
		}
	}
	await raiseReported(ctx, { conversationId, now, reportId });
}

/**
 * Account deletion: what they reported stays for staff to decide on, without them. A report of
 * them stays as it is. True while more remain.
 */
export async function drainReportsMade(
	ctx: MutationCtx,
	profileId: ProfileId
): Promise<boolean> {
	const reports = await ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_and_clientId", (q) =>
			q.eq("reporterProfileId", profileId)
		)
		.take(BATCH);
	for (const { _id } of reports) {
		await ctx.db.patch("moderation_reports", _id, {
			clientId: undefined,
			reporterProfileId: undefined,
		});
	}
	return reports.length === BATCH;
}
