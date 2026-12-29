import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { membersOf } from "../chat/core/conversations";
import { messageById } from "../chat/core/delivery";
import { chatModerationTables } from "../chat/moderation/tables";
import { memberRoleValidator } from "../chat/validators";
import { camperName, camperTagOf } from "../lib/camperTag";
import { CHAT_REPORT_DUE_HOURS } from "../lib/shared";
import { getXolacerProfileByProfileId, loadPairRows } from "../xolacers/read";

/**
 * What staff see of a report without opening its evidence: never a word of what was said, of what
 * the reporter wrote, or of a page. Those come from `openReport` alone, which logs it.
 */

type Report = Doc<"moderation_reports">;
type ProfileId = Id<"emotional_profiles">;

const { fields } = chatModerationTables.moderation_reports.validator;

const personValidator = v.object({
	isDeleted: v.boolean(),
	/** As the chat names them. None once nothing does. */
	name: v.optional(v.string()),
	role: v.optional(memberRoleValidator),
});
type Person = Infer<typeof personValidator>;

const outcomeFields = {
	action: v.optional(fields.action),
	resolvedAt: v.optional(v.number()),
	status: fields.status,
};
const summaryFields = {
	...outcomeFields,
	_id: v.id("moderation_reports"),
	createdAt: v.number(),
	reason: fields.reason,
	source: fields.source,
};

const summaryOf = (report: Report) => ({
	_id: report._id,
	action: report.action,
	createdAt: report.createdAt,
	reason: report.reason,
	resolvedAt: report.resolvedAt,
	source: report.source,
	status: report.status,
});

export const summaryValidator = v.object(summaryFields);
export const rowValidator = v.object({
	...summaryFields,
	about: personValidator,
	dueAt: v.number(),
});

const HOUR_MS = 60 * 60 * 1000;
const HISTORY = 20;
const NOTES = 100;

async function isDeleted(ctx: QueryCtx, profileId: ProfileId) {
	const user = await ctx.db
		.query("users")
		.withIndex("by_emotional_profile", (q) =>
			q.eq("emotionalProfileId", profileId)
		)
		.first();
	return (
		!user ||
		user.accountStatus === "deleted" ||
		user.accountStatus === "purging"
	);
}

/** Someone as this chat names them, or as it would have, before there was one. */
async function personIn(
	ctx: QueryCtx,
	{ conversationId, priority, reporterProfileId, subjectProfileId }: Report,
	profileId: ProfileId
): Promise<Person> {
	const gone = await isDeleted(ctx, profileId);
	if (conversationId) {
		const member = (await membersOf(ctx, conversationId)).find(
			(one) => one.profileId === profileId
		);
		return { isDeleted: gone, name: member?.nameShown, role: member?.role };
	}
	// From a Xolacer's page the report is of a Xolacer, and from a request it is by one.
	const isXolacer =
		(priority === "xolacer") === (profileId === subjectProfileId);
	if (isXolacer) {
		const xolacer = await getXolacerProfileByProfileId(ctx, profileId);
		return { isDeleted: gone, name: xolacer?.displayName, role: "xolacer" };
	}
	const other =
		profileId === subjectProfileId ? reporterProfileId : subjectProfileId;
	const { forward } = other
		? await loadPairRows(ctx, profileId, other)
		: { forward: null };
	return {
		isDeleted: gone,
		name: forward ? camperName(camperTagOf(forward)) : undefined,
		role: "seeker",
	};
}

export const rowOf = async (
	ctx: QueryCtx,
	report: Report
): Promise<Infer<typeof rowValidator>> => ({
	...summaryOf(report),
	about: await personIn(ctx, report, report.subjectProfileId),
	dueAt: report.createdAt + CHAT_REPORT_DUE_HOURS[report.priority] * HOUR_MS,
});

/** Whether anyone still has the message, which is all that hiding can change. */
async function messageState(ctx: QueryCtx, { itemId }: Report) {
	if (!itemId) {
		return;
	}
	const item = await messageById(ctx, itemId);
	if (!item) {
		return "gone";
	}
	if (item.hidden) {
		return "hidden";
	}
	return item.deletedAt === undefined ? "shown" : "deleted";
}

const restrictionFields =
	chatModerationTables.moderation_restrictions.validator.fields;

export const detailValidator = v.object({
	...rowValidator.fields,
	/** The latest there is. */
	escalationId: v.optional(v.id("escalation_events")),
	/** Others about them, the newest first, up to 20. */
	history: v.array(summaryValidator),
	/** Absent on a report of a person. */
	message: v.optional(
		v.union(
			v.literal("shown"),
			v.literal("hidden"),
			v.literal("deleted"),
			v.literal("gone")
		)
	),
	/** The oldest first. */
	notes: v.array(
		v.object({
			_id: v.id("moderation_notes"),
			at: v.number(),
			by: v.string(),
			text: v.string(),
		})
	),
	/** They are a Xolacer nobody can find now. */
	pausedAt: v.optional(v.number()),
	priority: fields.priority,
	profileId: v.id("emotional_profiles"),
	/** Absent on the check's. */
	reporter: v.optional(personValidator),
	resolvedBy: v.optional(v.string()),
	restrictions: v.array(
		v.object({
			createdAt: v.number(),
			kind: restrictionFields.kind,
			liftedAt: restrictionFields.liftedAt,
			until: restrictionFields.until,
		})
	),
	/** Others about the same message that are still open. */
	sameMessage: v.array(summaryValidator),
});

export async function detailOf(
	ctx: QueryCtx,
	report: Report
): Promise<Infer<typeof detailValidator>> {
	const {
		_id: reportId,
		itemId,
		reporterProfileId,
		source,
		subjectProfileId,
	} = report;
	const escalation = await ctx.db
		.query("escalation_events")
		.withIndex("by_report", (q) => q.eq("reportId", reportId))
		.order("desc")
		.first();
	const aboutThem = await ctx.db
		.query("moderation_reports")
		.withIndex("by_subject_and_createdAt", (q) =>
			q.eq("subjectProfileId", subjectProfileId)
		)
		.order("desc")
		.take(HISTORY + 1);
	const sameMessage = itemId
		? await ctx.db
				.query("moderation_reports")
				.withIndex("by_item_and_status", (q) =>
					q.eq("itemId", itemId).eq("status", "open")
				)
				.take(HISTORY + 1)
		: [];
	const notes = await ctx.db
		.query("moderation_notes")
		.withIndex("by_report_and_at", (q) => q.eq("reportId", reportId))
		.order("desc")
		.take(NOTES);
	const restrictions = await ctx.db
		.query("moderation_restrictions")
		.withIndex("by_profile_and_createdAt", (q) =>
			q.eq("profileId", subjectProfileId)
		)
		.order("desc")
		.take(HISTORY);
	const others = (reports: Report[]) =>
		reports
			.filter(({ _id }) => _id !== reportId)
			.slice(0, HISTORY)
			.map(summaryOf);
	let reporter: Person | undefined;
	if (source === "member") {
		reporter = reporterProfileId
			? await personIn(ctx, report, reporterProfileId)
			: { isDeleted: true };
	}
	return {
		...(await rowOf(ctx, report)),
		escalationId: escalation?._id,
		history: others(aboutThem),
		message: await messageState(ctx, report),
		notes: notes.reverse().map(({ _id, at, staffClerkUserId, text }) => ({
			_id,
			at,
			by: staffClerkUserId,
			text,
		})),
		pausedAt: (await getXolacerProfileByProfileId(ctx, subjectProfileId))
			?.moderationPausedAt,
		priority: report.priority,
		profileId: subjectProfileId,
		reporter,
		resolvedBy: report.resolvedByClerkUserId,
		restrictions: restrictions.map(({ createdAt, kind, liftedAt, until }) => ({
			createdAt,
			kind,
			liftedAt,
			until,
		})),
		sameMessage: others(sameMessage),
	};
}
