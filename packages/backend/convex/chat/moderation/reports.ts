import type { Doc, Id } from "../../_generated/dataModel";
import type { MutationCtx } from "../../_generated/server";
import { raiseReported } from "../../escalation/events";
import { scheduleReportAlert } from "./alert";
import { type Evidence, freeze, isFrozen } from "./snapshots";

type Report = Doc<"moderation_reports">;
type ProfileId = Id<"emotional_profiles">;
type NewReport = Omit<Report, "_creationTime" | "_id" | "createdAt" | "status">;

const DAY_MS = 24 * 60 * 60 * 1000;
const BATCH = 100;
/** Reports of one thing in other words. Older ones than these aren't looked at. */
const MOST_COMPARED = 20;

/** The report this phone already sent, if this one says the same. */
export async function reportSentAs(
	ctx: MutationCtx,
	{
		clientId,
		otherText,
		reason,
		reporterProfileId,
	}: Pick<NewReport, "clientId" | "otherText" | "reason" | "reporterProfileId">
): Promise<Report | null> {
	const sent = await ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_and_clientId", (q) =>
			q.eq("reporterProfileId", reporterProfileId).eq("clientId", clientId)
		)
		.first();
	return sent?.reason === reason && sent.otherText === otherText ? sent : null;
}

/** Their report that says just this, of the same message or person, if it is still open and was made after `after`. */
export async function openReportOf(
	ctx: MutationCtx,
	{
		conversationId,
		itemId,
		latestItemId,
		otherText,
		reason,
		reporterProfileId,
		subjectProfileId,
	}: NewReport,
	after = 0
): Promise<Report | null> {
	const like = await ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_status_and_said", (q) =>
			q
				.eq("reporterProfileId", reporterProfileId)
				.eq("status", "open")
				.eq("subjectProfileId", subjectProfileId)
				.eq("conversationId", conversationId)
				.eq("itemId", itemId)
				.eq("latestItemId", latestItemId)
				.eq("reason", reason)
		)
		.order("desc")
		.take(MOST_COMPARED);
	return (
		like.find(
			(report) => report.otherText === otherText && report.createdAt > after
		) ?? null
	);
}

/** Opens a report, with what staff may see of the chat, or with nothing, and emails them if it can't wait. */
export async function openReport(
	ctx: MutationCtx,
	report: NewReport,
	evidence: Evidence | null,
	now: number
): Promise<Report["_id"]> {
	const _id = await ctx.db.insert("moderation_reports", {
		...report,
		createdAt: now,
		status: "open",
	});
	if (evidence) {
		await freeze(ctx, { ...evidence, report: { ...report, _id } });
	}
	await scheduleReportAlert(ctx, { ...report, _id });
	return _id;
}

/**
 * Whether staff are to be told of this worry: once a day for each who says it, of each person in
 * each chat. Counted from when they were last told, so that worries closer together than that
 * never keep it from them.
 */
export async function isWorryDue(
	ctx: MutationCtx,
	{ conversationId, reporterProfileId, subjectProfileId }: NewReport,
	now: number
): Promise<boolean> {
	const told = await ctx.db
		.query("moderation_reports")
		.withIndex("by_reporter_subject_conversation_and_raisedAt", (q) =>
			q
				.eq("reporterProfileId", reporterProfileId)
				.eq("subjectProfileId", subjectProfileId)
				.eq("conversationId", conversationId)
				.gt("raisedAt", now - DAY_MS)
		)
		.first();
	return told === null;
}

/**
 * Tells staff that someone may not be safe, by the report that says so. One that was kept with no
 * evidence gets it first, as the chat is now.
 */
export async function tellOfWorry(
	ctx: MutationCtx,
	report: Pick<
		Report,
		"_id" | "conversationId" | "itemId" | "subjectProfileId"
	>,
	evidence: Evidence
): Promise<void> {
	const { _id: reportId, conversationId } = report;
	const { now } = evidence;
	if (!(await isFrozen(ctx, reportId))) {
		await freeze(ctx, { ...evidence, report });
	}
	await ctx.db.patch("moderation_reports", reportId, { raisedAt: now });
	await raiseReported(ctx, { conversationId, now, reportId });
}

const forgetReporter = (
	ctx: MutationCtx,
	{ _id }: Report,
	incident?: string
): Promise<void> =>
	ctx.db.patch("moderation_reports", _id, {
		clientId: undefined,
		countedFrom: undefined,
		incident,
		reporterProfileId: undefined,
	});

/**
 * Account deletion: what they reported stays for staff to decide on, without them. A report of
 * them stays as it is. All they made of one person with no chat to go by get a key in common, or
 * upheld they would each count as another thing that happened. True while more remain.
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
	const done = new Set<string>();
	for (const report of reports) {
		const { _id, conversationId, itemId, latestItemId, subjectProfileId } =
			report;
		if (done.has(_id)) {
			continue;
		}
		if (conversationId ?? itemId ?? latestItemId) {
			await forgetReporter(ctx, report);
			continue;
		}
		const incident = crypto.randomUUID();
		// Far more than one person can make of another.
		const alike = await ctx.db
			.query("moderation_reports")
			.withIndex("by_reporter_subject_conversation_and_raisedAt", (q) =>
				q
					.eq("reporterProfileId", profileId)
					.eq("subjectProfileId", subjectProfileId)
					.eq("conversationId", undefined)
			)
			.take(BATCH);
		for (const one of alike) {
			await forgetReporter(ctx, one, incident);
			done.add(one._id);
		}
	}
	return reports.length === BATCH;
}
