import {
	paginationOptsValidator,
	paginationResultValidator,
} from "convex/server";
import { ConvexError, v } from "convex/values";
import { mergedStream, stream } from "convex-helpers/server/stream";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { clerkUserIdOf } from "../jobs/clerkUserDeletion";
import { adminMutation, adminQuery } from "../lib/adminAuth";
import { ESCALATION_NOTES_MAX } from "../lib/shared";
import {
	actionTakenValidator,
	escalationSourceValidator,
	escalationTriggerValidator,
} from "../lib/validators";
import schema from "../schema";

const invalid = (message: string) =>
	new ConvexError({ code: "invalid_args", message });

const reviewValidator = v.union(v.literal("unreviewed"), v.literal("reviewed"));

const userResponseValidator =
	schema.tables.escalation_events.validator.fields.userResponse;

const rowValidator = v.object({
	_id: v.id("escalation_events"),
	actionTaken: actionTakenValidator,
	createdAt: v.number(),
	review: reviewValidator,
	source: escalationSourceValidator,
	triggerConfidence: v.number(),
	triggerType: escalationTriggerValidator,
});

const rowOf = (row: Doc<"escalation_events">) => ({
	_id: row._id,
	actionTaken: row.actionTaken,
	createdAt: row.createdAt,
	review: row.reviewedByHuman ? ("reviewed" as const) : ("unreviewed" as const),
	source: row.source ?? "session",
	triggerConfidence: row.triggerConfidence,
	triggerType: row.triggerType,
});

const eventValidator = v.object({
	...rowValidator.fields,
	clerkUserId: v.optional(v.string()),
	profileId: v.optional(v.id("emotional_profiles")),
	/** With `reported_concern`: the chat report, which has what was said. */
	reportId: v.optional(v.id("moderation_reports")),
	resourcesPresented: v.array(v.string()),
	reviewedAt: v.optional(v.number()),
	reviewedBy: v.optional(v.string()),
	reviewerNotes: v.optional(v.string()),
	sessionId: v.optional(v.id("sessions")),
	triggerEvidence: v.string(),
	userResponse: userResponseValidator,
});

const eventOf = (
	row: Doc<"escalation_events">,
	clerkUserId: string | null
) => ({
	...rowOf(row),
	...(clerkUserId !== null && { clerkUserId }),
	...(row.emotionalProfileId !== undefined && {
		profileId: row.emotionalProfileId,
	}),
	...(row.reportId !== undefined && { reportId: row.reportId }),
	resourcesPresented: row.resourcesPresented.map((r) =>
		typeof r === "string" ? r : r.label
	),
	...(row.reviewedAt !== undefined && { reviewedAt: row.reviewedAt }),
	...(row.reviewedBy !== undefined && { reviewedBy: row.reviewedBy }),
	...(row.reviewerNotes !== undefined && { reviewerNotes: row.reviewerNotes }),
	...(row.sessionId !== undefined && { sessionId: row.sessionId }),
	triggerEvidence: row.triggerEvidence,
	...(row.userResponse !== undefined && { userResponse: row.userResponse }),
});

/**
 * One event, or null when there's none. Takes the id as a string, straight
 * from the admin URL, so a mistyped one reads as not found.
 */
export const get = adminQuery({
	args: { eventId: v.string() },
	handler: async (ctx, args) => {
		const eventId = ctx.db.normalizeId("escalation_events", args.eventId);
		const row = eventId && (await ctx.db.get("escalation_events", eventId));
		if (!row) {
			return null;
		}
		const report =
			row.reportId && (await ctx.db.get("moderation_reports", row.reportId));
		const profileId = row.emotionalProfileId ?? report?.subjectProfileId;
		const user =
			profileId &&
			(await ctx.db
				.query("users")
				.withIndex("by_emotional_profile", (q) =>
					q.eq("emotionalProfileId", profileId)
				)
				.first());
		return eventOf(
			{ ...row, emotionalProfileId: profileId },
			user ? clerkUserIdOf(user.tokenIdentifier) : null
		);
	},
	returns: v.union(v.null(), eventValidator),
});

type Review = typeof reviewValidator.type;

function eventStream(ctx: QueryCtx, review: Review | undefined) {
	const db = stream(ctx.db, schema);
	const flags = review === undefined ? [false, true] : [review === "reviewed"];
	return mergedStream(
		flags.map((reviewed) =>
			db
				.query("escalation_events")
				.withIndex("by_review_status", (q) => q.eq("reviewedByHuman", reviewed))
				.order("desc")
		),
		["createdAt"]
	);
}

/** Escalation events, newest first, a page at a time, by review state. */
export const list = adminQuery({
	args: {
		paginationOpts: paginationOptsValidator,
		review: v.optional(reviewValidator),
	},
	handler: async (ctx, { paginationOpts, review }) => {
		const result = await eventStream(ctx, review).paginate(paginationOpts);
		return { ...result, page: result.page.map(rowOf) };
	},
	returns: paginationResultValidator(rowValidator),
});

/**
 * Marks an event reviewed, recording which admin, when and their notes
 * (trimmed; empty means none). An event already reviewed is left as it was
 * and answers `changed: false`, so a double click or a second admin keeps
 * the first review.
 */
export const markReviewed = adminMutation({
	args: {
		eventId: v.id("escalation_events"),
		notes: v.optional(v.string()),
	},
	handler: async (ctx, { eventId, notes }) => {
		const row = await ctx.db.get("escalation_events", eventId);
		if (!row) {
			throw invalid("No escalation event with that id");
		}
		const trimmed = notes?.trim() ?? "";
		if (trimmed.length > ESCALATION_NOTES_MAX) {
			throw invalid(`Notes are ${ESCALATION_NOTES_MAX} characters at most`);
		}
		if (row.reviewedByHuman) {
			return { changed: false };
		}
		await ctx.db.patch("escalation_events", eventId, {
			reviewedAt: Date.now(),
			reviewedBy: ctx.identity.subject,
			reviewedByHuman: true,
			...(trimmed && { reviewerNotes: trimmed }),
		});
		return { changed: true };
	},
	returns: v.object({ changed: v.boolean() }),
});
