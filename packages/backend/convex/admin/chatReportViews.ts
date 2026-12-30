import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { conversationById, membersOf } from "../chat/core/conversations";
import { messageById } from "../chat/core/delivery";
import {
	hasActed,
	openTo,
	outcomeOf,
	reporterIn,
} from "../chat/moderation/outcome";
import {
	isBanned,
	isOnlyBannedByReturn,
	sanctionOn,
} from "../chat/moderation/restrictions";
import { autoRestrictionBy } from "../chat/moderation/sanctions";
import { chatModerationTables } from "../chat/moderation/tables";
import { standingOf } from "../chat/policy";
import { memberRoleValidator } from "../chat/validators";
import { camperName, camperTagOf } from "../lib/camperTag";
import { serverNow } from "../lib/queryClock";
import { CHAT_REPORT_DUE_HOURS } from "../lib/shared";
import { accountDeleted } from "../outreach/router";
import {
	getXolacerProfileByProfileId,
	isPaused,
	loadPairRows,
} from "../xolacers/read";
import { isXolacerNow } from "../xolacers/standing";

/**
 * What staff see of a report without opening its evidence: never a word of what was said, of what
 * the reporter wrote, or of a page. Those come from `openReport` alone, which logs it.
 */

type Report = Doc<"moderation_reports">;
type ProfileId = Id<"emotional_profiles">;

const { fields } = chatModerationTables.moderation_reports.validator;

export const personValidator = v.object({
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

/** Someone as this chat names them, or as it would have, before there was one. */
export async function personIn(
	ctx: QueryCtx,
	{ conversationId, priority, reporterProfileId, subjectProfileId }: Report,
	profileId: ProfileId
): Promise<Person> {
	const gone = await accountDeleted(ctx, profileId);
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
		// Their tag went with their account, and one would be made up in its place.
		name:
			forward && forward.userDeletedAt === undefined
				? camperName(camperTagOf(forward))
				: undefined,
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

/**
 * The chat a report was made in, where staff can lock it or take the lock off. Null for a worry about
 * someone's safety, which is nothing they did, and for a chat that ended, where nobody can write.
 */
export async function lockableOf(
	ctx: QueryCtx,
	{ conversationId, reason }: Report
): Promise<Doc<"chat_conversations"> | null> {
	const conversation =
		conversationId && reason !== "safety_concern"
			? await conversationById(ctx, conversationId)
			: null;
	return conversation && (await standingOf(ctx, conversation)) !== "closed"
		? conversation
		: null;
}

const actsValidator = v.object({
	/** They are banned, but only by a ban from an account they deleted: it can get one of its own. */
	canBanAnew: v.boolean(),
	/** A ban takes them off the roster too. They can be a seeker in this chat all the same. */
	leavesRoster: v.boolean(),
	/** The chat's lock. Null where there is no chat to lock. */
	lock: v.union(v.null(), v.object({ lockedAt: v.optional(v.number()) })),
	/** Whether anything can be done about them, or why not. */
	person: v.union(
		v.literal("here"),
		v.literal("worry"),
		v.literal("banned"),
		v.literal("deleted")
	),
	/** They can't send until then. A new restriction has to end later. */
	restrictedUntil: v.optional(v.number()),
	/** Upholding it also restricts them, as the second upheld in 90 days. */
	restrictsToo: v.boolean(),
	/** What the reporter would be told if nothing more was done. Null when nobody is told. */
	tells: v.union(
		v.null(),
		v.literal("acted"),
		v.literal("reviewed"),
		v.literal("worry")
	),
	/** Whether a warning would reach them. */
	warning: v.union(
		v.literal("can"),
		v.literal("no_chat"),
		v.literal("not_theirs")
	),
});

async function whyNot(ctx: QueryCtx, { reason, subjectProfileId }: Report) {
	if (reason === "safety_concern") {
		return "worry";
	}
	if (await accountDeleted(ctx, subjectProfileId)) {
		return "deleted";
	}
	return (await isBanned(ctx, subjectProfileId)) ? "banned" : "here";
}

/** What staff can do from a report now, so that they know before they confirm. */
export async function actsOf(
	ctx: QueryCtx,
	report: Report
): Promise<Infer<typeof actsValidator>> {
	const now = serverNow();
	const { conversationId, subjectProfileId } = report;
	const person = await whyNot(ctx, report);
	const sanction = await sanctionOn(ctx, subjectProfileId, now);
	const lockable = await lockableOf(ctx, report);
	let warning: Infer<typeof actsValidator>["warning"] = "no_chat";
	if (conversationId) {
		warning = (await openTo(ctx, report, subjectProfileId))
			? "can"
			: "not_theirs";
	}
	const xolacer = await getXolacerProfileByProfileId(ctx, subjectProfileId);
	return {
		canBanAnew:
			person === "banned" &&
			(await isOnlyBannedByReturn(ctx, subjectProfileId)),
		leavesRoster:
			xolacer?.complete === true &&
			xolacer.active &&
			!isPaused(xolacer) &&
			(await isXolacerNow(ctx, subjectProfileId)),
		lock: lockable && { lockedAt: lockable.lock?.at },
		person,
		restrictedUntil: sanction?.kind === "restrict" ? sanction.until : undefined,
		restrictsToo:
			person === "here" && (await autoRestrictionBy(ctx, report, now)) !== null,
		tells: (await reporterIn(ctx, report))
			? outcomeOf(report, await hasActed(ctx, report))
			: null,
		warning,
	};
}

const restrictionFields =
	chatModerationTables.moderation_restrictions.validator.fields;

export const detailValidator = v.object({
	...rowValidator.fields,
	/** What can be done from it. Only its lock and those of the person matter once it is closed. */
	acts: actsValidator,
	/** Closing it took its message down too. */
	alsoHid: fields.alsoHid,
	/** The latest there is. */
	escalationId: v.optional(v.id("escalation_events")),
	/** Others about them, the newest first, up to 20. */
	history: v.array(summaryValidator),
	/** Of the restriction it was closed with. */
	length: fields.length,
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
	/** When its reporter was told that it was closed. */
	reporterToldAt: fields.reporterToldAt,
	resolvedBy: v.optional(v.string()),
	restrictions: v.array(
		v.object({
			_id: v.id("moderation_restrictions"),
			by: restrictionFields.by,
			createdAt: v.number(),
			kind: restrictionFields.kind,
			liftedAt: restrictionFields.liftedAt,
			reportId: restrictionFields.reportId,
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
		acts: await actsOf(ctx, report),
		alsoHid: report.alsoHid,
		escalationId: escalation?._id,
		history: others(aboutThem),
		length: report.length,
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
		reporterToldAt: report.reporterToldAt,
		resolvedBy: report.resolvedByClerkUserId,
		restrictions: restrictions.map(
			({ _id, by, createdAt, kind, liftedAt, reportId: from, until }) => ({
				_id,
				by,
				createdAt,
				kind,
				liftedAt,
				reportId: from,
				until,
			})
		),
		sameMessage: others(sameMessage),
	};
}
